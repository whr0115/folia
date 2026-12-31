using System.Net;
using KaMusic.Mobile.Services;
using Xunit;

namespace KaMusic.Mobile.Tests;

public sealed class FoliaUpdateDownloadPageTests
{
    [Fact]
    public async Task KeepsHttpsWhenReachable()
    {
        var handler = new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK));
        using var client = new HttpClient(handler);

        Assert.Equal(FoliaUpdateDownloadPage.HttpsUrl,
            await FoliaUpdateDownloadPage.ResolveReachableUrlAsync(client, TestContext.Current.CancellationToken));
        Assert.Equal([FoliaUpdateDownloadPage.HttpsUrl], handler.Requests);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadGateway)]
    [InlineData(HttpStatusCode.NotFound)]
    public async Task FallsBackToHttpWhenHttpsUnavailable(HttpStatusCode status)
    {
        var handler = new StubHandler(_ => new HttpResponseMessage(status));
        using var client = new HttpClient(handler);

        Assert.Equal(FoliaUpdateDownloadPage.HttpUrl,
            await FoliaUpdateDownloadPage.ResolveReachableUrlAsync(client, TestContext.Current.CancellationToken));
        Assert.Equal([FoliaUpdateDownloadPage.HttpsUrl], handler.Requests);
    }

    [Fact]
    public async Task FallsBackToHttpWhenHttpsThrows()
    {
        var handler = new StubHandler(_ => throw new HttpRequestException("certificate not ready"));
        using var client = new HttpClient(handler);

        Assert.Equal(FoliaUpdateDownloadPage.HttpUrl,
            await FoliaUpdateDownloadPage.ResolveReachableUrlAsync(client, TestContext.Current.CancellationToken));
    }

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request.RequestUri!.AbsoluteUri);
            return Task.FromResult(respond(request));
        }
    }
}
