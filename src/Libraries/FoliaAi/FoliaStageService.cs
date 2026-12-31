using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FoliaAi;

public sealed record StageRequest(string SongTitle, string Artist, string LyricText, string Platform = "kugou");

public sealed record StageDecision(string Theme, string Reason, bool FromCache);

/// <summary>
/// Folia AI 导演：一次 LLM 调用决定这首歌用哪套 GPU 歌词舞台，并复用 /api/ai-cache 云缓存。
/// 主题集合对齐 KaMusic 的 OpenGL 舞台（Koma / Tempera / Lumiere / Sonnet），保证流畅。
/// </summary>
public sealed class FoliaStageService
{
    private const string CacheKind = "stage";
    private const string CacheSchema = "v1";
    private static readonly string[] AllowedThemes = ["Koma", "Tempera", "Lumiere", "Sonnet", "Standard"];

    private readonly FoliaSettingsStore _settings;
    private readonly AiCompletionClient _ai;
    private readonly FoliaCloudClient _cloud;

    public FoliaStageService(FoliaSettingsStore settings, AiCompletionClient ai, FoliaCloudClient cloud)
    {
        _settings = settings;
        _ai = ai;
        _cloud = cloud;
    }

    public string LastError => _ai.LastError;

    public async Task<StageDecision?> GenerateAsync(StageRequest request, CancellationToken ct = default)
    {
        if (!_settings.Current.DirectorEnabled) return null;
        var key = ComputeCacheKey(request);

        // 1) 云缓存优先：命中直接返回，零模型调用。
        var cached = await _cloud.TryGetCacheAsync(CacheKind, key, ct);
        var fromCache = TryParsePayload(cached);
        if (fromCache is not null) return fromCache with { FromCache = true };

        // 2) 未配置 AI 时静默跳过，不弹错打扰。
        if (!_ai.IsConfigured) return null;

        var text = await _ai.CompleteAsync(BuildSystemPrompt(), BuildUserPrompt(request), maxTokens: 512, ct);
        if (string.IsNullOrWhiteSpace(text)) return null;

        var decision = TryParseDecision(text);
        if (decision is null) return null;

        // 3) 回写云缓存（两台都写，失败不影响结果）。
        var payload = new JsonObject
        {
            ["version"] = 1,
            ["theme"] = decision.Theme,
            ["decision"] = new JsonObject { ["mode"] = decision.Theme, ["reason"] = decision.Reason },
        };
        await _cloud.PutCacheAsync(CacheKind, key, payload, request.SongTitle, request.Platform, ct);
        return decision with { FromCache = false };
    }

    public static string ComputeCacheKey(StageRequest request)
    {
        var lyricSource = string.IsNullOrWhiteSpace(request.LyricText)
            ? $"{request.SongTitle}\n{request.Artist}"
            : request.LyricText;
        var raw = $"{CacheSchema}\n{CacheKind}\n\n{lyricSource}";
        // MD5 仅用于与现有云缓存协议一致的键名，不用于任何安全用途。
#pragma warning disable CA5351
        return Convert.ToHexString(MD5.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();
#pragma warning restore CA5351
    }

    private static string BuildSystemPrompt() => """
你是一位音乐播放器的歌词视觉导演。根据歌曲信息与歌词，从下列 OpenGL 歌词舞台中选择最契合的一套：
- Koma（帧画）：分镜帧画、节奏切分，适合叙事与律动强的歌
- Tempera（凝彩）：印刷色块与拼贴，适合复古、电子、实验风格
- Lumiere（绘光）：光场与辉光崩解，适合抒情、氛围、华丽编曲
- Sonnet（十四行诗）：电影感镜头与转场，适合慢歌、古典、叙事长歌
- Standard（经典）：克制的逐字同步，适合纯音乐、无歌词或难以判断的情形

只输出一个合法 JSON 对象，不要 Markdown 代码块，不要解释：
{"theme":"Koma|Tempera|Lumiere|Sonnet|Standard","reason":"一句不超过 30 字的中文理由"}
""";

    private static string BuildUserPrompt(StageRequest request)
    {
        var snippet = (request.LyricText ?? string.Empty).Replace("\r", " ").Replace("\n", " / ");
        if (snippet.Length > 1200) snippet = snippet[..1200];
        return $"歌名：{request.SongTitle}\n歌手：{request.Artist}\n歌词节选：{snippet}";
    }

    private static StageDecision? TryParsePayload(JsonNode? payload)
    {
        if (payload is not JsonObject obj) return null;
        var theme = obj["theme"]?.GetValue<string>() ?? obj["decision"]?["mode"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(theme)) return null;
        theme = NormalizeTheme(theme);
        if (theme is null) return null;
        var reason = obj["decision"]?["reason"]?.GetValue<string>() ?? obj["reason"]?.GetValue<string>() ?? "云端缓存";
        return new StageDecision(theme, reason, false);
    }

    private static StageDecision? TryParseDecision(string text)
    {
        var start = text.IndexOf('{');
        var end = text.LastIndexOf('}');
        if (start < 0 || end <= start) return null;
        try
        {
            var obj = JsonNode.Parse(text[start..(end + 1)]) as JsonObject;
            var theme = obj?["theme"]?.GetValue<string>();
            var normalized = NormalizeTheme(theme);
            if (normalized is null) return null;
            var reason = obj?["reason"]?.GetValue<string>() ?? "AI 导演推荐";
            if (reason.Length > 80) reason = reason[..80];
            return new StageDecision(normalized, reason, false);
        }
        catch
        {
            return null;
        }
    }

    private static string? NormalizeTheme(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        foreach (var allowed in AllowedThemes)
        {
            if (string.Equals(allowed, value.Trim(), StringComparison.OrdinalIgnoreCase))
                return allowed;
        }
        return null;
    }
}
