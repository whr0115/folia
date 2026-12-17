// 必须是第一行的副作用 import：低版本 WebView 的 API 补齐要赶在任何模块求值之前。
import './utils/webViewCompat';
import { bootLog, bootStep } from './utils/bootLog';
import { Buffer } from 'buffer';
import { ensureBackgroundRenderGateInstalled } from './utils/backgroundRenderGate';
import { installGlobalVisualizerFrameRateLimiter } from './utils/frameRateLimiter';
import { installRenderPixelRatioLimit } from './utils/renderPixelRatio';
import { installConsoleLogCapture } from './utils/consoleLogBuffer';
import { installDebugModule } from './services/debug/debugModule';
import { installMemorySampleFeed } from './services/debug/memorySamples';
import { installNativeAndroidBridge } from './services/nativeAndroidBridge';
import { installAndroidModsBridge } from './mods/android/androidModsBridge';
import { installPerfDiagnosticsSwitch } from './utils/frameTimingDiagnostics';
import { setMediaDiagnosticsEnabledReader } from './utils/mediaDiagnostics';
import { usePerfDiagnosticsStore } from './stores/usePerfDiagnosticsStore';
import { installDeviceProfilePreference, installPhoneOrientationPreference } from './services/androidPhoneLayout';
import { installHdrProjectionPreference } from './services/hdrProjection';
import { isPerfCheckSurface } from './utils/appSurface';
// import { installCoverSizeAudit } from './services/debug/coverSizeSamples';
// @ts-ignore
globalThis.Buffer = Buffer;
bootStep('module', '脚本已解析并开始执行');
// First, so the debug overlay's console tab has the startup lines too - they are where a failure
// to reach a library or restore a session shows up.
installConsoleLogCapture();
bootLog('shims', '日志捕获已安装');
// Right after it, so the startup lines reach the runtime log file too and not only the in-memory
// buffer. Both no-op off Electron. See services/debug/debugModule.ts.
// Not in the performance check's window: the log pipe is the first-party windows' (the main process
// refuses it there), and the check writes its result through its own channel (electron/perfCheck.cjs).
if (!isPerfCheckSurface) {
    installDebugModule();
    installMemorySampleFeed();
}
// Cover size audit, left wired but switched off: it answered whether the provider CDNs honour the
// size in a cover URL - they do - and that is not a question worth re-asking every session. The
// collector and its panel are still in the tree, and `?probe=coverSizeAudit` still reaches them.
// To bring the tab back, uncomment this line and the four sites in DevDebugOverlay.tsx. It was dev
// only even then: a packaged build has nothing to do with the answer, so it should not pay the
// observer or the rows it retains.
// if (import.meta.env.DEV) installCoverSizeAudit();
/*
 * 后台渲染总闸。必须装在下面那个帧率限制器**之前**：限制器会把「当时的」原生 rAF 存起来
 * 当底层用，装在它后面就只能拦到没被限制的那部分循环。
 *
 * 装了不等于暂停 —— 只是把 rAF 过一道闸，真正翻转开关的是 useBackgroundRenderPause
 * （挂在主界面上）。壁纸叠层是另一个入口（wallpaper.html），不经过这里，所以它在桌面
 * 上照常渲染。
 */
ensureBackgroundRenderGateInstalled();
installGlobalVisualizerFrameRateLimiter();
installRenderPixelRatioLimit();
bootLog('shims', '帧率与分辨率限制器已安装');
/*
 * 帧耗时 / 长任务采样。用户报「卡顿」时靠它区分「我们的渲染开销」与「设备性能不足」，
 * 在调试面板的 Perf 页看。必须装在帧率限制器之后：它优先用限制器保存的原生 rAF，
 * 否则会把用户自己设的帧率上限当成掉帧。
 *
 * **默认不采样**，由开发者选项里的「性能采样」开关控制（见 usePerfDiagnosticsStore）：
 * 这条 rAF 循环是常驻开销，只有真在查问题的时候才该付。开关可以随时翻，
 * 这里订阅它做启停。
 *
 * 采样模块自己不 import store（utils → stores 是反的依赖方向），所以读值与订阅在这里
 * 接给它；媒体诊断那份计数用的是同一个开关，只要读值（每个音频事件问一次现值，
 * 不需要订阅）。
 */
const perfDiagnosticsPort = {
    isEnabled: () => usePerfDiagnosticsStore.getState().perfDiagnosticsEnabled,
    subscribe: (listener: (enabled: boolean) => void) => {
        usePerfDiagnosticsStore.subscribe((state) => listener(state.perfDiagnosticsEnabled));
    },
};
installPerfDiagnosticsSwitch(perfDiagnosticsPort);
setMediaDiagnosticsEnabledReader(perfDiagnosticsPort.isEnabled);
// 本地登录的地基：把内置的接口代码挂到页面与原生之间。它是异步的（要 import 那份 JS），
// 但装好之前页面发来的请求会被排队，装好后统一补发，所以不用 await。
void installNativeAndroidBridge();
// 方向属性（竖屏 / 横屏）要在首帧之前落到 <html> 上：横屏那套缩放与「强制横屏」都读它，
// 晚一步就会先按原始尺寸铺完再变，开屏那一下看得见跳变。
// （原来的「手机适配」总开关是废弃代码，已删；这里只剩方向。）
installPhoneOrientationPreference();
// 设备类型（手机 / 平板）：选了手机的话横屏整屏缩一档，同样要在首帧之前落到 <html> 上，
// 否则第一帧按原始尺寸铺完再缩，开屏那一下看得见跳变。
installDeviceProfilePreference();
// HDR 投影：上次开着的话，镜像要在首帧之前落到 <html> 上（理由同上），剩下的横屏与
// 亮度由它自己那 5 秒倒计时带过去 —— 那时 React 还没挂载，界面上没人看着。
installHdrProjectionPreference();
// 安卓模组桥：必须在任何模组 client 被 import 之前挂好 window.electron.mods。
// 这个函数在非安卓 / 无原生插件时是 no-op，桌面端不受影响。
installAndroidModsBridge();

bootStep('bootstrap', '动态加载启动模块');
// 动态 import 的 rejection 必须接住：模块求值期抛错（例如某个 store 启动时读不到字段）
// 会让整条启动链断在这里、8 秒兜底都来不及注册，开屏就永远停在「动态加载启动模块」。
// 把堆栈写进启动日志屏，下次一眼能定位到具体文件，而不是只看到一句「疑似卡住」。
void import('./bootstrap').catch((error: unknown) => {
    const detail = error instanceof Error ? (error.stack || error.message) : String(error);
    bootLog('bootstrap', '启动模块加载失败：' + detail, true);
    const fail = (window as unknown as { __foliaBootFail?: (d: string) => void }).__foliaBootFail;
    if (fail) fail(detail);
});
// window.__foliaDev and the ?skipStartup / ?mockSong launch flags (src/dev/devLaunchFlags.ts).
if (import.meta.env.DEV) void import('./dev/devTools');
