using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using LocalSync.Core.Interfaces;
using LocalSync.Core.Models;
using LocalSync.Core.Security;
using LocalSync.Infrastructure.Logging;
using LocalSync.Protocol;
using LocalSync.Protocol.Transfer;
using Microsoft.Extensions.Logging;

namespace LocalSync.Infrastructure.Networking;

/// <summary>
/// Sends a file to a peer over the native HTTP transfer endpoints.
/// </summary>
/// <remarks>
/// Phase 1 is a single sequential stream over plain HTTP. TLS with pinned
/// identities arrives in Phase 2a and block-addressed parallel resume in 2b;
/// the seams that make those possible are the session negotiation and the
/// offset-addressed chunk upload already used here.
/// </remarks>
public sealed class HttpTransferTransport : IOutboundTransferService
{
    /// <summary>Matches the browser uploader so both sides frame identically.</summary>
    public const int ChunkSize = 1024 * 1024;

    private readonly HttpClient _httpClient;
    private readonly IPeerRegistry _registry;
    private readonly ITransferManager _transfers;
    private readonly ILogger<HttpTransferTransport> _logger;

    public HttpTransferTransport(
        HttpClient httpClient,
        IPeerRegistry registry,
        ITransferManager transfers,
        ILogger<HttpTransferTransport> logger)
    {
        ArgumentNullException.ThrowIfNull(httpClient);
        ArgumentNullException.ThrowIfNull(registry);
        ArgumentNullException.ThrowIfNull(transfers);
        ArgumentNullException.ThrowIfNull(logger);

        _httpClient = httpClient;
        _registry = registry;
        _transfers = transfers;
        _logger = logger;
    }

    public async Task<SendResult> SendFileAsync(DeviceId target, string filePath, CancellationToken ct = default)
    {
        var peer = _registry.Find(target);
        if (peer is null)
        {
            return new SendResult(SendOutcome.PeerUnknown, $"No peer with id {target}");
        }

        var file = new FileInfo(filePath);
        if (!file.Exists)
        {
            return new SendResult(SendOutcome.Failed, $"File not found: {filePath}");
        }

        try
        {
            var request = new CreateSessionRequest
            {
                FileName = file.Name,
                TotalSize = file.Length,
                TargetDeviceId = target.ToString(),
                LastModified = file.LastWriteTimeUtc,
                Sha256 = await ComputeSha256Async(filePath, ct).ConfigureAwait(false),
            };

            var stream = new FileStream(
                filePath, FileMode.Open, FileAccess.Read, FileShare.Read, ChunkSize, useAsync: true);
            await using var scope = stream.ConfigureAwait(false);

            return await SendTrackedAsync(peer, request, stream, ct).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return new SendResult(SendOutcome.Failed, ex.Message);
        }
    }

    public async Task<SendResult> SendStreamAsync(
        DeviceId target, string fileName, long length, Stream content, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(content);

        var peer = _registry.Find(target);
        if (peer is null)
        {
            return new SendResult(SendOutcome.PeerUnknown, $"No peer with id {target}");
        }

        var request = new CreateSessionRequest
        {
            FileName = fileName,
            TotalSize = length,
            TargetDeviceId = target.ToString(),
        };

        return await SendTrackedAsync(peer, request, content, ct).ConfigureAwait(false);
    }

    /// <summary>Sends while mirroring progress into the local transfer list.</summary>
    private async Task<SendResult> SendTrackedAsync(
        Peer peer, CreateSessionRequest request, Stream content, CancellationToken ct)
    {
        var tracked = await _transfers.CreateSessionAsync(
            new CreateSessionOptions(
                request.FileName,
                request.TotalSize,
                TransferDirection.Send,
                peer.Id.ToString(),
                request.Sha256),
            ct).ConfigureAwait(false);

        SendResult result;
        try
        {
            result = await SendCoreAsync(peer, request, content, tracked.Id, ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            await _transfers.TransitionAsync(tracked.Id, TransferState.Cancelled, CancellationToken.None)
                .ConfigureAwait(false);
            throw;
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or OperationCanceledException)
        {
            // OperationCanceledException without our token is an HttpClient timeout.
            result = new SendResult(SendOutcome.Failed, ex.Message);
        }

        if (!result.Succeeded)
        {
            await _transfers.FailAsync(tracked.Id, result.Detail ?? "Send failed.", CancellationToken.None)
                .ConfigureAwait(false);
        }
        else if (!tracked.IsTerminal)
        {
            await _transfers.RecordProgressAsync(tracked.Id, tracked.TotalSize, ct).ConfigureAwait(false);
        }

        return result;
    }

    private async Task<SendResult> SendCoreAsync(
        Peer peer, CreateSessionRequest request, Stream content, Guid trackedId, CancellationToken ct)
    {
        var baseUrl = $"http://{peer.Address}:{peer.Port}";

        using var sessionResponse = await _httpClient.PostAsJsonAsync(
                $"{baseUrl}/api/localsync/v1/session",
                request,
                LocalSyncJsonContext.Default.CreateSessionRequest,
                ct)
            .ConfigureAwait(false);

        if (sessionResponse.StatusCode == HttpStatusCode.NoContent)
        {
            return new SendResult(SendOutcome.AlreadyPresent, "Peer already has this content");
        }

        if (sessionResponse.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.Conflict)
        {
            return new SendResult(SendOutcome.PeerRejected, $"Peer responded {(int)sessionResponse.StatusCode}");
        }

        if (!sessionResponse.IsSuccessStatusCode)
        {
            return new SendResult(SendOutcome.Failed, $"Session creation failed: {(int)sessionResponse.StatusCode}");
        }

        // Deserialised through the source-generated context, not <dynamic>.
        // JsonSerializer materialises dynamic as a boxed JsonElement, so member
        // access against it throws at runtime and cannot be AOT compiled.
        var session = await sessionResponse.Content
            .ReadFromJsonAsync(LocalSyncJsonContext.Default.CreateSessionResponse, ct)
            .ConfigureAwait(false);

        if (session is null || string.IsNullOrWhiteSpace(session.Id))
        {
            return new SendResult(SendOutcome.Failed, "Peer returned an unusable session");
        }

        var sent = await UploadChunksAsync(
            baseUrl, session.Id, content, request.TotalSize, trackedId, ct).ConfigureAwait(false);

        if (sent != request.TotalSize)
        {
            return new SendResult(SendOutcome.Failed, $"Source ended after {sent} of {request.TotalSize} bytes");
        }

        _logger.FileSent(request.FileName, sent, peer.Alias);

        return new SendResult(SendOutcome.Completed, BytesSent: sent);
    }

    private async Task<long> UploadChunksAsync(
        string baseUrl,
        string sessionId,
        Stream source,
        long totalLength,
        Guid trackedId,
        CancellationToken ct)
    {
        var buffer = new byte[ChunkSize];
        long offset = 0;

        while (offset < totalLength)
        {
            // Fill the chunk: a network source returns short reads, and one
            // request per short read would be far slower.
            var wanted = (int)Math.Min(ChunkSize, totalLength - offset);
            var read = await source
                .ReadAtLeastAsync(buffer.AsMemory(0, wanted), wanted, throwOnEndOfStream: false, ct)
                .ConfigureAwait(false);
            if (read == 0)
            {
                break;
            }

            using var chunk = new ByteArrayContent(buffer, 0, read);
            using var response = await _httpClient
                .PutAsync(
                    $"{baseUrl}/api/localsync/v1/session/{sessionId}/chunk?offset={offset}",
                    chunk,
                    ct)
                .ConfigureAwait(false);

            response.EnsureSuccessStatusCode();
            offset += read;
            await _transfers.RecordProgressAsync(trackedId, offset, ct).ConfigureAwait(false);
        }

        return offset;
    }

    private static async Task<string> ComputeSha256Async(string filePath, CancellationToken ct)
    {
        var stream = new FileStream(
            filePath,
            FileMode.Open,
            FileAccess.Read,
            FileShare.Read,
            ChunkSize,
            useAsync: true);
        await using var scope = stream.ConfigureAwait(false);

        var hash = await SHA256.HashDataAsync(stream, ct).ConfigureAwait(false);
        return Convert.ToHexStringLower(hash);
    }
}
