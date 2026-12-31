using System.Text.Json;
using System.Text.Json.Nodes;

namespace FoliaAi;

/// <summary>
/// Folia 客户端设置：AI 助手 / AI 导演、云服务地址。
/// 云服务地址 ① 固定为 api.folia-ce.cn，不允许修改；地址 ② 用户可填，也可留空。
/// </summary>
public sealed class FoliaSettings
{
    public const string DefaultCloudBaseUrl = "https://api.folia-ce.cn";

    public bool AiEnabled { get; set; } = true;
    // 默认关闭自动切舞台：KaMusic 的 Standard 舞台在手机上最流畅，
    // 重型 OpenGL 舞台（Koma/Tempera/Lumiere/Sonnet）由用户按需在设置中开启。
    public bool DirectorEnabled { get; set; } = false;
    public string AiProvider { get; set; } = "openai";
    public string AiBaseUrl { get; set; } = "https://api.openai.com/v1";
    public string AiApiKey { get; set; } = string.Empty;
    public string AiModel { get; set; } = "gpt-4o-mini";
    public bool CloudCacheEnabled { get; set; } = true;
    public string CloudBaseUrl2 { get; set; } = string.Empty;

    public FoliaSettings Clone() => new()
    {
        AiEnabled = AiEnabled,
        DirectorEnabled = DirectorEnabled,
        AiProvider = AiProvider,
        AiBaseUrl = AiBaseUrl,
        AiApiKey = AiApiKey,
        AiModel = AiModel,
        CloudCacheEnabled = CloudCacheEnabled,
        CloudBaseUrl2 = CloudBaseUrl2,
    };

    public static string NormalizeBaseUrl(string? value)
    {
        var trimmed = (value ?? string.Empty).Trim().TrimEnd('/');
        if (trimmed.Length == 0) return string.Empty;
        return trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
               trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            ? trimmed
            : "https://" + trimmed;
    }

    /// <summary>云服务地址列表：① 固定，② 可空；拉取按顺序、推送对每个都写。</summary>
    public static IReadOnlyList<string> ResolveCloudBaseUrls(FoliaSettings settings)
    {
        var result = new List<string> { DefaultCloudBaseUrl };
        var second = NormalizeBaseUrl(settings.CloudBaseUrl2);
        if (second.Length > 0 && !result.Contains(second, StringComparer.OrdinalIgnoreCase))
            result.Add(second);
        return result;
    }
}

public sealed class FoliaSettingsStore
{
    private readonly string _path;
    private readonly Lock _gate = new();
    private FoliaSettings _current;

    public FoliaSettingsStore(string path)
    {
        _path = path;
        _current = Load();
    }

    public FoliaSettings Current
    {
        get { lock (_gate) return _current.Clone(); }
    }

    public void Update(Action<FoliaSettings> mutate)
    {
        lock (_gate)
        {
            var next = _current.Clone();
            mutate(next);
            next.AiProvider = string.IsNullOrWhiteSpace(next.AiProvider) ? "openai" : next.AiProvider.Trim();
            next.AiBaseUrl = FoliaSettings.NormalizeBaseUrl(next.AiBaseUrl);
            next.AiModel = (next.AiModel ?? string.Empty).Trim();
            next.AiApiKey = (next.AiApiKey ?? string.Empty).Trim();
            next.CloudBaseUrl2 = FoliaSettings.NormalizeBaseUrl(next.CloudBaseUrl2);
            _current = next;
            Save(next);
        }
    }

    private FoliaSettings Load()
    {
        var settings = new FoliaSettings();
        try
        {
            if (!File.Exists(_path)) return settings;
            var node = JsonNode.Parse(File.ReadAllText(_path)) as JsonObject;
            if (node is null) return settings;
            settings.AiEnabled = node["aiEnabled"]?.GetValue<bool>() ?? settings.AiEnabled;
            settings.DirectorEnabled = node["directorEnabled"]?.GetValue<bool>() ?? settings.DirectorEnabled;
            settings.AiProvider = node["aiProvider"]?.GetValue<string>() ?? settings.AiProvider;
            settings.AiBaseUrl = node["aiBaseUrl"]?.GetValue<string>() ?? settings.AiBaseUrl;
            settings.AiApiKey = node["aiApiKey"]?.GetValue<string>() ?? settings.AiApiKey;
            settings.AiModel = node["aiModel"]?.GetValue<string>() ?? settings.AiModel;
            settings.CloudCacheEnabled = node["cloudCacheEnabled"]?.GetValue<bool>() ?? settings.CloudCacheEnabled;
            settings.CloudBaseUrl2 = FoliaSettings.NormalizeBaseUrl(node["cloudBaseUrl2"]?.GetValue<string>());
        }
        catch
        {
            // 损坏的配置不阻塞启动。
        }
        return settings;
    }

    private void Save(FoliaSettings settings)
    {
        try
        {
            var dir = Path.GetDirectoryName(_path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var obj = new JsonObject
            {
                ["aiEnabled"] = settings.AiEnabled,
                ["directorEnabled"] = settings.DirectorEnabled,
                ["aiProvider"] = settings.AiProvider,
                ["aiBaseUrl"] = settings.AiBaseUrl,
                ["aiApiKey"] = settings.AiApiKey,
                ["aiModel"] = settings.AiModel,
                ["cloudCacheEnabled"] = settings.CloudCacheEnabled,
                // 地址 ① 永不落盘为可配值；只保存用户可填的第二台。
                ["cloudBaseUrl2"] = settings.CloudBaseUrl2,
            };
            File.WriteAllText(_path, obj.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        }
        catch
        {
            // 会话内仍然生效。
        }
    }
}
