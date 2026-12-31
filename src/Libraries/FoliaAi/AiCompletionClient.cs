using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FoliaAi;

/// <summary>
/// AI 助手 / AI 导演的 LLM 请求层：OpenAI 兼容 / Anthropic / Gemini 三种协议。
/// 密钥只存在于请求头，绝不进入返回值、错误与日志。
/// </summary>
public sealed class AiCompletionClient
{
    private readonly HttpClient _http;
    private readonly FoliaSettingsStore _settings;

    public AiCompletionClient(HttpClient http, FoliaSettingsStore settings)
    {
        _http = http;
        _settings = settings;
    }

    public bool IsConfigured
    {
        get
        {
            var s = _settings.Current;
            return s.AiEnabled && !string.IsNullOrWhiteSpace(s.AiApiKey);
        }
    }

    public string LastError { get; private set; } = string.Empty;

    public async Task<string?> CompleteAsync(string system, string prompt, int maxTokens = 2048, CancellationToken ct = default)
    {
        var s = _settings.Current;
        if (!s.AiEnabled || string.IsNullOrWhiteSpace(s.AiApiKey))
        {
            LastError = "未配置 AI 密钥";
            return null;
        }
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(90));
            var content = s.AiProvider.ToLowerInvariant() switch
            {
                "anthropic" => await SendAnthropicAsync(s, system, prompt, maxTokens, cts.Token),
                "gemini" => await SendGeminiAsync(s, system, prompt, maxTokens, cts.Token),
                _ => await SendOpenAiCompatibleAsync(s, system, prompt, maxTokens, cts.Token),
            };
            LastError = string.Empty;
            return content;
        }
        catch (Exception ex)
        {
            // 不回显任何响应体，防止网关把 Authorization 回显进错误提示。
            LastError = $"AI 请求失败（{ex.GetType().Name}）";
            return null;
        }
    }

    private async Task<string?> SendOpenAiCompatibleAsync(FoliaSettings s, string system, string prompt, int maxTokens, CancellationToken ct)
    {
        var baseUrl = s.AiBaseUrl.Length > 0 ? s.AiBaseUrl : "https://api.openai.com/v1";
        var url = baseUrl.TrimEnd('/') + "/chat/completions";
        var body = new JsonObject
        {
            ["model"] = s.AiModel.Length > 0 ? s.AiModel : "gpt-4o-mini",
            ["max_tokens"] = maxTokens,
            ["temperature"] = 0.7,
            ["messages"] = new JsonArray
            {
                new JsonObject { ["role"] = "system", ["content"] = system },
                new JsonObject { ["role"] = "user", ["content"] = prompt },
            },
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", s.AiApiKey);
        using var resp = await _http.SendAsync(req, ct);
        if (!resp.IsSuccessStatusCode)
        {
            LastError = $"AI 服务返回 HTTP {(int)resp.StatusCode}";
            return null;
        }
        var doc = JsonNode.Parse(await resp.Content.ReadAsStringAsync(ct)) as JsonObject;
        return doc?["choices"]?[0]?["message"]?["content"]?.GetValue<string>();
    }

    private async Task<string?> SendAnthropicAsync(FoliaSettings s, string system, string prompt, int maxTokens, CancellationToken ct)
    {
        var baseUrl = s.AiBaseUrl.Length > 0 ? s.AiBaseUrl : "https://api.anthropic.com";
        var url = baseUrl.TrimEnd('/') + (baseUrl.TrimEnd('/').EndsWith("/v1", StringComparison.OrdinalIgnoreCase) ? "/messages" : "/v1/messages");
        var body = new JsonObject
        {
            ["model"] = s.AiModel.Length > 0 ? s.AiModel : "claude-3-5-haiku-latest",
            ["max_tokens"] = maxTokens,
            ["system"] = system,
            ["messages"] = new JsonArray { new JsonObject { ["role"] = "user", ["content"] = prompt } },
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        req.Headers.TryAddWithoutValidation("x-api-key", s.AiApiKey);
        req.Headers.TryAddWithoutValidation("anthropic-version", "2023-06-01");
        using var resp = await _http.SendAsync(req, ct);
        if (!resp.IsSuccessStatusCode)
        {
            LastError = $"AI 服务返回 HTTP {(int)resp.StatusCode}";
            return null;
        }
        var doc = JsonNode.Parse(await resp.Content.ReadAsStringAsync(ct)) as JsonObject;
        var blocks = doc?["content"] as JsonArray;
        if (blocks is null) return null;
        var sb = new StringBuilder();
        foreach (var block in blocks)
        {
            var text = block?["text"]?.GetValue<string>();
            if (!string.IsNullOrEmpty(text)) sb.Append(text);
        }
        return sb.ToString();
    }

    private async Task<string?> SendGeminiAsync(FoliaSettings s, string system, string prompt, int maxTokens, CancellationToken ct)
    {
        var baseUrl = s.AiBaseUrl.Length > 0 ? s.AiBaseUrl : "https://generativelanguage.googleapis.com";
        var model = s.AiModel.Length > 0 ? s.AiModel : "gemini-2.0-flash";
        var url = $"{baseUrl.TrimEnd('/')}/v1beta/models/{Uri.EscapeDataString(model)}:generateContent";
        var body = new JsonObject
        {
            ["systemInstruction"] = new JsonObject { ["parts"] = new JsonArray { new JsonObject { ["text"] = system } } },
            ["contents"] = new JsonArray
            {
                new JsonObject { ["role"] = "user", ["parts"] = new JsonArray { new JsonObject { ["text"] = prompt } } },
            },
            ["generationConfig"] = new JsonObject { ["maxOutputTokens"] = maxTokens, ["temperature"] = 0.7 },
        };
        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", s.AiApiKey);
        using var resp = await _http.SendAsync(req, ct);
        if (!resp.IsSuccessStatusCode)
        {
            LastError = $"AI 服务返回 HTTP {(int)resp.StatusCode}";
            return null;
        }
        var doc = JsonNode.Parse(await resp.Content.ReadAsStringAsync(ct)) as JsonObject;
        var parts = doc?["candidates"]?[0]?["content"]?["parts"] as JsonArray;
        if (parts is null) return null;
        var sb = new StringBuilder();
        foreach (var part in parts)
        {
            var text = part?["text"]?.GetValue<string>();
            if (!string.IsNullOrEmpty(text)) sb.Append(text);
        }
        return sb.ToString();
    }
}
