using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace LocalSync.Host.Endpoints;

/// <summary>
/// Restricts management endpoints to this machine.
/// </summary>
/// <remarks>
/// Peers need only the session endpoints. Everything else can read local files
/// or describe this device, so a LAN caller must never reach it: an attacker
/// could announce a fake peer and then ask this daemon to send it any file.
/// </remarks>
public static class LocalCallers
{
    public static TBuilder RequireLocalCaller<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder =>
        builder.AddEndpointFilter(async (context, next) =>
            IsLocal(context.HttpContext)
                ? await next(context).ConfigureAwait(false)
                : Results.StatusCode(StatusCodes.Status403Forbidden));

    public static bool IsLocal(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        // The control socket and named pipe have no IP address. The operating
        // system has already authenticated those callers.
        if (context.Connection.RemoteIpAddress is not { } remote)
        {
            return true;
        }

        if (!IsLoopback(remote))
        {
            return false;
        }

        // A web page the user visits also connects from loopback. The Host
        // check stops DNS rebinding and the Origin check stops cross-site posts.
        if (!IsLoopbackHost(context.Request.Host.Host))
        {
            return false;
        }

        var origin = context.Request.Headers.Origin.ToString();
        return origin.Length == 0
            || (Uri.TryCreate(origin, UriKind.Absolute, out var uri) && IsLoopbackHost(uri.Host));
    }

    private static bool IsLoopbackHost(string? host) =>
        string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase)
        || (IPAddress.TryParse(host?.Trim('[', ']'), out var address) && IsLoopback(address));

    private static bool IsLoopback(IPAddress address) =>
        IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address);
}
