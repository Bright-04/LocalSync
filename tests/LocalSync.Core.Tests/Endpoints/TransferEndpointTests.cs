using System.Net;
using System.Net.Http.Json;
using LocalSync.Core.Interfaces;
using LocalSync.Core.Models;
using LocalSync.Core.Security;
using LocalSync.Core.Services;
using LocalSync.Host.Endpoints;
using LocalSync.Host.Services;
using LocalSync.Infrastructure.Networking;
using LocalSync.Protocol;
using LocalSync.Protocol.Transfer;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LocalSync.Core.Tests.Endpoints;

/// <summary>Runs two real daemons' HTTP surfaces against each other.</summary>
public sealed class TransferEndpointTests : IAsyncLifetime
{
    private const string Api = "/api/localsync/v1";

    private readonly string _root = Path.Combine(Path.GetTempPath(), "localsync-tests-" + Guid.NewGuid().ToString("N"));
    private Node _sender = null!;
    private Node _receiver = null!;

    public async Task InitializeAsync()
    {
        _sender = await Node.StartAsync("sender", _root);
        _receiver = await Node.StartAsync("receiver", _root);
        _sender.Get<IPeerRegistry>().Observe(_receiver.AsPeer());
    }

    public async Task DisposeAsync()
    {
        await _sender.DisposeAsync();
        await _receiver.DisposeAsync();
        Directory.Delete(_root, recursive: true);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(5)]
    [InlineData((2 * 1024 * 1024) + 7)]
    public async Task Send_DeliversTheFileByPath(int size)
    {
        var content = RandomBytes(size);
        var path = Path.Combine(_root, "source.bin");
        await File.WriteAllBytesAsync(path, content);

        using var response = await _sender.Http.PostAsJsonAsync(
            $"{Api}/send", new SendFileRequest { PeerId = _receiver.Id.ToString(), Path = path });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(content, await File.ReadAllBytesAsync(_receiver.Received("source.bin")));
        AssertCompleted(_sender, TransferDirection.Send);
        AssertCompleted(_receiver, TransferDirection.Receive);
    }

    [Theory]
    [InlineData(0)]
    [InlineData((9 * 1024 * 1024) + 3)]
    public async Task BrowserUpload_ReachesThePeerAndNotTheLocalReceiveFolder(int size)
    {
        var content = RandomBytes(size);

        using var body = new ByteArrayContent(content);
        using var response = await _sender.Http.PostAsync(
            $"{Api}/peers/{_receiver.Id}/files?name=my%20photo.bin", body);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(content, await File.ReadAllBytesAsync(_receiver.Received("my photo.bin")));
        Assert.False(File.Exists(_sender.Received("my photo.bin")));
        AssertCompleted(_sender, TransferDirection.Send);
    }

    [Fact]
    public async Task Send_ToAnUnreachablePeer_ReportsFailure()
    {
        await _receiver.App.StopAsync();

        using var body = new ByteArrayContent([1, 2, 3]);
        using var response = await _sender.Http.PostAsync(
            $"{Api}/peers/{_receiver.Id}/files?name=a.bin", body);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.Equal(TransferState.Failed, Assert.Single(_sender.Get<ITransferManager>().GetSessions()).State);
    }

    [Fact]
    public async Task Chunk_ThatWouldLeaveAGap_IsRefusedAndTheTransferCanStillFinish()
    {
        using var created = await _receiver.Http.PostAsJsonAsync(
            $"{Api}/session", new CreateSessionRequest { FileName = "gap.bin", TotalSize = 4 });
        var session = await created.Content.ReadFromJsonAsync<CreateSessionResponse>();

        Assert.Equal(HttpStatusCode.Conflict, await PutChunkAsync(session!.Id, 2, [3, 4]));
        Assert.False(File.Exists(_receiver.Received("gap.bin")));

        Assert.Equal(HttpStatusCode.OK, await PutChunkAsync(session.Id, 0, [1, 2]));
        Assert.Equal(HttpStatusCode.OK, await PutChunkAsync(session.Id, 2, [3, 4]));
        Assert.Equal([1, 2, 3, 4], await File.ReadAllBytesAsync(_receiver.Received("gap.bin")));
    }

    [Theory]
    [InlineData("Host", "evil.example")]
    [InlineData("Origin", "http://evil.example")]
    [InlineData("Origin", "null")]
    public async Task ManagementEndpoints_RefuseForeignWebPages(string header, string value)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{Api}/peers");
        request.Headers.TryAddWithoutValidation(header, value);

        using var response = await _sender.Http.SendAsync(request);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Theory]
    [InlineData("192.168.1.20", false)]
    [InlineData("::ffff:192.168.1.20", false)]
    [InlineData("127.0.0.1", true)]
    [InlineData("::ffff:127.0.0.1", true)]
    [InlineData("::1", true)]
    [InlineData(null, true)]
    public void IsLocal_DependsOnTheRemoteAddress(string? remote, bool expected)
    {
        var context = new DefaultHttpContext();
        context.Request.Host = new HostString("localhost", 53318);
        context.Connection.RemoteIpAddress = remote is null ? null : IPAddress.Parse(remote);

        Assert.Equal(expected, LocalCallers.IsLocal(context));
    }

    private async Task<HttpStatusCode> PutChunkAsync(string sessionId, long offset, byte[] bytes)
    {
        using var body = new ByteArrayContent(bytes);
        using var response = await _receiver.Http.PutAsync($"{Api}/session/{sessionId}/chunk?offset={offset}", body);
        return response.StatusCode;
    }

    private static void AssertCompleted(Node node, TransferDirection direction)
    {
        var session = Assert.Single(node.Get<ITransferManager>().GetSessions());
        Assert.Equal(direction, session.Direction);
        Assert.Equal(TransferState.Completed, session.State);
    }

    private static byte[] RandomBytes(int size)
    {
        var bytes = new byte[size];
        new Random(42).NextBytes(bytes);
        return bytes;
    }

    private sealed class Node(DeviceId id, string alias, WebApplication app, IAppPaths paths) : IAsyncDisposable
    {
        public DeviceId Id => id;

        public WebApplication App => app;

        public HttpClient Http { get; } = new() { BaseAddress = new Uri(app.Urls.First()) };

        public T Get<T>()
            where T : notnull => app.Services.GetRequiredService<T>();

        public string Received(string name) => Path.Combine(paths.ReceiveDirectory, name);

        public Peer AsPeer() => new()
        {
            Id = id,
            Alias = alias,
            Address = Http.BaseAddress!.Host,
            Port = Http.BaseAddress.Port,
            FirstSeen = DateTimeOffset.UnixEpoch,
            LastSeen = DateTimeOffset.UnixEpoch,
        };

        public static async Task<Node> StartAsync(string alias, string root)
        {
            var id = DeviceId.CreateRandom();
            var paths = new TestPaths(Path.Combine(root, alias));
            paths.EnsureCreated();

            var builder = WebApplication.CreateSlimBuilder();
            builder.Logging.ClearProviders();
            builder.WebHost.ConfigureKestrel(kestrel =>
            {
                kestrel.Listen(IPAddress.Loopback, 0);
                kestrel.Limits.MaxRequestBodySize = TransferEndpoints.MaxChunkBytes * 2L;
            });
            builder.Services.ConfigureHttpJsonOptions(o =>
                o.SerializerOptions.TypeInfoResolverChain.Insert(0, LocalSyncJsonContext.Default));

            builder.Services.AddSingleton(TimeProvider.System);
            builder.Services.AddSingleton<IAppPaths>(paths);
            builder.Services.AddSingleton(new DaemonIdentity(id, alias, "0.0.0"));
            builder.Services.AddSingleton<ReceivedFilePublisher>();
            builder.Services.AddSingleton<ServerSentEventPublisher>();
            builder.Services.AddSingleton<ITransferEventSink>(sp => sp.GetRequiredService<ServerSentEventPublisher>());
            builder.Services.AddSingleton<IPeerRegistry>(new PeerRegistry(TimeProvider.System));
            builder.Services.AddSingleton<ITransferManager, TransferManager>();
            builder.Services.AddHttpClient<IOutboundTransferService, HttpTransferTransport>();

            var app = builder.Build();
            app.MapPeerEndpoints();
            app.MapTransferEndpoints();
            app.MapEventEndpoints();
            await app.StartAsync();

            return new Node(id, alias, app, paths);
        }

        public async ValueTask DisposeAsync()
        {
            Http.Dispose();
            await app.DisposeAsync();
        }
    }

    private sealed class TestPaths(string root) : IAppPaths
    {
        public string ConfigDirectory => Path.Combine(root, "config");

        public string StateDirectory => Path.Combine(root, "state");

        public string ReceiveDirectory => Path.Combine(root, "received");

        public string StagingDirectory => Path.Combine(ReceiveDirectory, ".incomplete");

        public void EnsureCreated()
        {
            foreach (var path in new[] { ConfigDirectory, StateDirectory, StagingDirectory })
            {
                Directory.CreateDirectory(path);
            }
        }
    }
}
