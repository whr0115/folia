using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FoliaAi;

/// <summary>
/// 云服务客户端：地址 ① 固定 https://api.folia-ce.cn，地址 ② 用户可填可空。
/// 协议与 folia 现有 sync-server 完全一致：/api/ai-cache/*、/health、/api/fonts。
/// 缓存永不阻塞功能：任何失败都静默退回「照常生成」。
/// </summary>
public sealed class FoliaCloudClient
{
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(12);
    private readonly HttpClient _http;
    private readonly FoliaSettingsStore _settings;

    public FoliaCloudClient(HttpClient http, FoliaSettingsStore settings)
    {
        _http = http;
        _settings = settings;
    }

    public IReadOnlyList<string> BaseUrls => FoliaSettings.ResolveCloudBaseUrls(_settings.Current);

    /// <summary>按 ① → ② 顺序拉取，先命中先用；返回 payload 节点（不认识的形状当未命中）。</summary>
    public async Task<JsonNode?> TryGetCacheAsync(string kind, string key, CancellationToken ct = default)
    {
        if (!_settings.Current.CloudCacheEnabled) return null;
        var path = $"api/ai-cache/{Uri.EscapeDataString(kind)}/{Uri.EscapeDataString(key)}";
        foreach (var baseUrl in BaseUrls)
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(RequestTimeout);
                using var resp = await _http.GetAsync($"{baseUrl}/{path}", cts.Token);
                if (!resp.IsSuccessStatusCode) continue;
                var doc = JsonNode.Parse(await resp.Content.ReadAsStringAsync(cts.Token)) as JsonObject;
                if (doc?["hit"]?.GetValue<bool>() != true) continue;
                var payload = doc["entry"]?["payload"];
                if (payload is JsonObject or JsonArray) return payload;
            }
            catch
            {
                // 缓存只是加速器，任何错误都继续问下一台 / 照常生成。
            }
        }
        return null;
    }

    /// <summary>推送两台都写，单台失败不影响另一台。</summary>
    public async Task PutCacheAsync(string kind, string key, JsonNode payload, string songTitle, string platform, CancellationToken ct = default)
    {
        if (!_settings.Current.CloudCacheEnabled) return;
        var body = new JsonObject
        {
            ["payload"] = payload.DeepClone(),
            ["songTitle"] = songTitle ?? string.Empty,
            ["platform"] = platform ?? "kugou",
        };
        var json = body.ToJsonString();
        var path = $"api/ai-cache/{Uri.EscapeDataString(kind)}/{Uri.EscapeDataString(key)}";
        foreach (var baseUrl in BaseUrls)
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(RequestTimeout);
                using var resp = await _http.PutAsync($"{baseUrl}/{path}",
                    new StringContent(json, Encoding.UTF8, "application/json"), cts.Token);
                _ = await resp.Content.ReadAsStringAsync(cts.Token);
            }
            catch
            {
                // 同上：推送失败不影响本地生成。
            }
        }
    }

    public async Task<JsonArray> ResolveAsync(string kind, string songTitle, CancellationToken ct = default)
    {
        var body = new JsonObject { ["kind"] = kind, ["songTitle"] = songTitle ?? string.Empty };
        var json = body.ToJsonString();
        foreach (var baseUrl in BaseUrls)
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(RequestTimeout);
                using var resp = await _http.PostAsync($"{baseUrl}/api/ai-cache/resolve",
                    new StringContent(json, Encoding.UTF8, "application/json"), cts.Token);
                if (!resp.IsSuccessStatusCode) continue;
                var doc = JsonNode.Parse(await resp.Content.ReadAsStringAsync(cts.Token)) as JsonObject;
                if (doc?["candidates"] is JsonArray arr) return arr;
            }
            catch { }
        }
        return new JsonArray();
    }

    public async Task<JsonObject?> GetSongsAsync(int limit = 50, int offset = 0, string? q = null, CancellationToken ct = default)
    {
        var query = $"?limit={Math.Clamp(limit, 1, 200)}&offset={Math.Max(0, offset)}";
        if (!string.IsNullOrWhiteSpace(q)) query += $"&q={Uri.EscapeDataString(q.Trim())}";
        foreach (var baseUrl in BaseUrls)
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(RequestTimeout);
                using var resp = await _http.GetAsync($"{baseUrl}/api/ai-cache/songs{query}", cts.Token);
                if (!resp.IsSuccessStatusCode) continue;
                return JsonNode.Parse(await resp.Content.ReadAsStringAsync(cts.Token)) as JsonObject;
            }
            catch { }
        }
        return null;
    }

    public async Task<string> PingAsync(string baseUrl, CancellationToken ct = default)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(RequestTimeout);
            var url = FoliaSettings.NormalizeBaseUrl(baseUrl);
            if (url.Length == 0) return "地址为空";
            using var resp = await _http.GetAsync($"{url}/health", cts.Token);
            if (!resp.IsSuccessStatusCode) return $"HTTP {(int)resp.StatusCode}";
            var doc = JsonNode.Parse(await resp.Content.ReadAsStringAsync(cts.Token)) as JsonObject;
            return doc?["ok"]?.GetValue<bool>() == true
                ? $"连接正常（schema v{doc["schemaVersion"]?.GetValue<int>() ?? 0}）"
                : "响应异常";
        }
        catch (Exception ex)
        {
            return $"连接失败：{ex.GetType().Name}";
        }
    }
}
