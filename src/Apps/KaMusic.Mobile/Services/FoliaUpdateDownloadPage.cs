using Avalonia.Controls.Notifications;
using KugouAvaloniaPlayer.Services;

namespace KaMusic.Mobile.Services;

/// <summary>
/// Folia 专用下载页。优先 HTTPS；若证书未签发、代理异常或返回错误状态，则回退 HTTP。
/// </summary>
public static class FoliaUpdateDownloadPage
{
    public const string HttpsUrl = "https://folia.111240.xyz/";
    public const string HttpUrl = "http://folia.111240.xyz/";
    private static readonly TimeSpan ProbeTimeout = TimeSpan.FromSeconds(5);

    public static async Task<string> ResolveReachableUrlAsync(HttpClient client, CancellationToken ct = default)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(ProbeTimeout);
            using var request = new HttpRequestMessage(HttpMethod.Head, HttpsUrl);
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cts.Token);
            if ((int)response.StatusCode is >= 200 and < 400)
                return HttpsUrl;
        }
        catch
        {
            // 证书还没签下来或网络异常时直接回退 HTTP。
        }
        return HttpUrl;
    }

    public static async Task<bool> OpenAsync(
        HttpClient client, IMobilePlatformServices platform, IKugouToastManager? toasts = null,
        CancellationToken ct = default)
    {
        var url = await ResolveReachableUrlAsync(client, ct);
        if (await platform.OpenUrlAsync(url))
            return true;

        toasts?.CreateToast().WithTitle($"无法打开浏览器，请手动访问 {url}")
            .OfType(NotificationType.Warning).Dismiss().After(TimeSpan.FromSeconds(4)).Queue();
        return false;
    }
}
