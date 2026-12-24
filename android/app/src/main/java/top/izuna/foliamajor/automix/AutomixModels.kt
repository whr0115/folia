package top.izuna.foliamajor.automix

import android.content.Context
import android.util.Log
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Automix 两个分析模型的「按需下载」与状态。
 *
 * lite-extreme：权重不再内置进 APK（省下约 92MB），改为首次用到时从镜像下载到应用私有
 * 目录（`files/models/`），之后一直复用那份。ONNX Runtime 要的是一个**真实文件路径**，
 * 所以必须落盘，不能直接从网络流式读。
 *
 * 下载只走 HTTPS，按清单里的字节数与 sha256 校验，先写 `.part` 再改名：
 * 中途被杀、空间不足、镜像换了文件都不会留下一个「看着在、其实是坏的」模型。
 * 全部镜像都失败才抛错，由调用方决定怎么交代；下次用到时会重新尝试。
 */
object AutomixModels {

    private const val TAG = "AutomixModels"

    /** 连接/首字节上限；传输本身不设总时限（大文件在慢网下要走几分钟）。 */
    private const val CONNECT_TIMEOUT_MS = 20_000
    private const val READ_TIMEOUT_MS = 30_000

    /** 进度回调的节流粒度：每 512KB 报一次，避免几十 MB 的下载把桥打满。 */
    private const val PROGRESS_STEP = 512 * 1024L

    /** JS 侧看到的模型名，也是私有目录里的文件名前缀。 */
    const val BEAT_THIS = "beat_this"

    /**
     * SCNet：四轨分离（13MB，MIT 权重）。
     *
     * 原 htdemucs（108MB，research-only）已整条链路删掉：体积差 8 倍，四个指标还不比它低。
     */
    const val SCNET = "scnet"

    /**
     * 清单：名字 → （文件名，字节数，sha256，按优先级排列的镜像）。
     *
     * 字节数与上游 shared/modelManifest.json 一致；对不上就说明拿到的东西不对，
     * 与其让 ONNX Runtime 报一个难懂的 "invalid model"，不如在这里明确失败。
     *
     * 镜像按实测可达性排：
     *   · beat_this 在 hf-mirror / huggingface 上（国内优先 hf-mirror）；
     *   · scnet 是自家导出的 int8 成品，目前只在 yue784/folia-models 仓库上，
     *     另外两个放后面备着，将来传上去也不用改代码。
     */
    private data class Entry(
        val file: String,
        val bytes: Long,
        val sha256: String,
        val urls: List<String>,
    )

    private val ENTRIES = mapOf(
        BEAT_THIS to Entry(
            file = "beat_this.onnx",
            bytes = 83077778L,
            sha256 = "c5c1466e08abdb03fdeb50668a06f244b787d564c212490482231a9cfbe9ccbd",
            urls = listOf(
                "https://hf-mirror.com/HUAI4236/folia-models/resolve/main/beat_this.onnx",
                "https://huggingface.co/HUAI4236/folia-models/resolve/main/beat_this.onnx",
            ),
        ),
        SCNET to Entry(
            file = "scnet.int8.onnx",
            bytes = 12900277L,
            sha256 = "98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845",
            urls = listOf(
                "https://raw.githubusercontent.com/yue784/folia-models/main/scnet.int8.onnx",
                "https://hf-mirror.com/HUAI4236/folia-models/resolve/main/scnet.int8.onnx",
                "https://huggingface.co/HUAI4236/folia-models/resolve/main/scnet.int8.onnx",
            ),
        ),
    )

    /** 这个构建支持哪些模型（可下载）。 */
    fun supportedNames(): List<String> = ENTRIES.keys.toList()

    /** 模型在私有目录里的落点。 */
    fun fileFor(context: Context, name: String): File {
        val entry = ENTRIES[name] ?: error("unknown model: $name")
        return File(modelsDir(context), entry.file)
    }

    private fun modelsDir(context: Context): File {
        val dir = File(context.filesDir, "models")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    /** 预期的字节数，供 UI 显示与进度换算。 */
    fun bytesOf(name: String): Long = ENTRIES[name]?.bytes ?: 0L

    /**
     * 这个模型的权重是否已经落到私有目录且大小正确。
     *
     * 只比大小：下载时已经按 sha256 校验过，改名是原子的；大小不对的半截文件会被
     * [ensureLocal] 删掉重下，所以这里返回 false 是安全的。
     */
    fun isReady(context: Context, name: String): Boolean {
        val entry = ENTRIES[name] ?: return false
        val file = File(modelsDir(context), entry.file)
        return file.isFile && file.length() == entry.bytes
    }

    /**
     * 确保模型在私有目录里存在且完整，返回那个文件。
     *
     * 不在本地时按镜像顺序下载；阻塞调用（可能几十秒到几分钟），必须在后台线程上跑。
     * 同一时刻只允许一个下载（对象级锁），避免两个调用点把同一份权重各下一遍。
     *
     * @param onProgress 已接收字节数 / 总字节数，只在真的下载时回调（按 512KB 节流）。
     */
    @Synchronized
    fun ensureLocal(
        context: Context,
        name: String,
        onProgress: ((received: Long, total: Long) -> Unit)? = null,
    ): File {
        val entry = ENTRIES[name] ?: error("unknown model: $name")
        val target = File(modelsDir(context), entry.file)

        if (target.isFile && target.length() == entry.bytes) return target

        // 大小不对说明上次下到一半被打断（进程被杀、空间不足），删掉重来。
        if (target.exists()) {
            Log.w(TAG, "${entry.file} 大小不符（${target.length()} != ${entry.bytes}），重新下载")
            target.delete()
        }

        val part = File(target.absolutePath + ".part")
        var lastError: Throwable? = null
        for (url in entry.urls) {
            part.delete()
            try {
                Log.i(TAG, "下载 ${entry.file}（${entry.bytes / 1024 / 1024}MB）: $url")
                download(url, part, entry, onProgress)
                /*
                 * 先写 .part 再改名：这样中途被杀不会留下一个「大小恰好对」的残件。
                 * 校验全部在改名之前做完，改完名就是一份完整可用的权重。
                 */
                if (!part.renameTo(target)) {
                    part.delete()
                    throw IOException("无法把 ${entry.file} 放到 ${target.absolutePath}")
                }
                Log.i(TAG, "${entry.file} 就绪（${entry.bytes} 字节，来自 $url）")
                return target
            } catch (error: Throwable) {
                part.delete()
                lastError = error
                Log.w(TAG, "从 $url 获取 ${entry.file} 失败: ${error.message}")
            }
        }
        throw IOException(
            "${entry.file} 下载失败（已尝试 ${entry.urls.size} 个镜像）: ${lastError?.message}",
            lastError,
        )
    }

    /** 下载单个 URL 到 .part，校验字节数与 sha256。失败时抛 IOException。 */
    private fun download(
        url: String,
        part: File,
        entry: Entry,
        onProgress: ((received: Long, total: Long) -> Unit)?,
    ) {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "Folia-Android")
            // 不要 gzip：权重本来就压不动，走透明压缩反而可能让 content-length 对不上。
            setRequestProperty("Accept-Encoding", "identity")
        }
        try {
            val code = connection.responseCode
            if (code !in 200..299) throw IOException("HTTP $code")

            val digest = MessageDigest.getInstance("SHA-256")
            var received = 0L
            var reported = 0L
            val buffer = ByteArray(1 shl 16)
            connection.inputStream.use { input ->
                part.outputStream().buffered(1 shl 20).use { output ->
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        received += read
                        if (received > entry.bytes) {
                            throw IOException("响应比预期大（应为 ${entry.bytes} 字节）")
                        }
                        if (onProgress != null && (received - reported >= PROGRESS_STEP || received == entry.bytes)) {
                            reported = received
                            onProgress(received, entry.bytes)
                        }
                    }
                }
            }
            if (received != entry.bytes) {
                throw IOException("下载不完整：$received != ${entry.bytes}")
            }
            val actual = digest.digest().joinToString("") { "%02x".format(it) }
            if (!actual.equals(entry.sha256, ignoreCase = true)) {
                throw IOException("sha256 不匹配：$actual")
            }
        } finally {
            connection.disconnect()
        }
    }

    /** 把已经装好的模型删掉，腾出空间。下次用到会重新下载。 */
    fun remove(context: Context, name: String): Boolean {
        val entry = ENTRIES[name] ?: return false
        val file = File(modelsDir(context), entry.file)
        return !file.exists() || file.delete()
    }

    /** 调试/校验用：算文件的 SHA256。 */
    fun sha256Of(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered(1 shl 20).use { input ->
            val buffer = ByteArray(1 shl 20)
            while (true) {
                val read = input.read(buffer)
                if (read <= 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /** 期望的 SHA256，供校验用。 */
    fun expectedSha256(name: String): String? = ENTRIES[name]?.sha256
}
