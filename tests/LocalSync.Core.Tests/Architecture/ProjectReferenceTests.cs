using System.Reflection;
using LocalSync.Core.Models;
using LocalSync.Host;
using LocalSync.Infrastructure.Discovery;
using LocalSync.Protocol;

namespace LocalSync.Core.Tests.Architecture;

/// <summary>
/// Enforces the dependency rules in docs/architecture.md.
/// </summary>
/// <remarks>
/// Reads compiled assembly references, so a rule is broken once code uses a
/// forbidden type. An unused reference in a project file is not detected.
/// </remarks>
public class ProjectReferenceTests
{
    private static readonly Assembly Core = typeof(Peer).Assembly;
    private static readonly Assembly Protocol = typeof(LocalSyncJsonContext).Assembly;
    private static readonly Assembly Infrastructure = typeof(MulticastResponder).Assembly;
    private static readonly Assembly Host = typeof(LocalSyncHost).Assembly;

    [Fact]
    public void Core_ReferencesOnlyTheBaseClassLibrary()
    {
        var outsideBcl = ReferencesOf(Core).Where(name =>
            !name.StartsWith("System.", StringComparison.Ordinal)
            && name is not ("System" or "mscorlib" or "netstandard"));

        Assert.Empty(outsideBcl);
    }

    [Fact]
    public void Protocol_DoesNotReferenceAspNetCore() =>
        Assert.Empty(ReferencesStartingWith(Protocol, "Microsoft.AspNetCore"));

    [Fact]
    public void Infrastructure_DoesNotReferenceAspNetCore() =>
        Assert.Empty(ReferencesStartingWith(Infrastructure, "Microsoft.AspNetCore"));

    [Fact]
    public void Host_DoesNotReferenceWebUi() =>
        Assert.Empty(ReferencesStartingWith(Host, "LocalSync.WebUi"));

    [Fact]
    public void Host_ReferencesAspNetCore_SoTheseChecksCanFail() =>
        Assert.NotEmpty(ReferencesStartingWith(Host, "Microsoft.AspNetCore"));

    private static IEnumerable<string> ReferencesOf(Assembly assembly) =>
        assembly.GetReferencedAssemblies().Select(reference => reference.Name ?? string.Empty);

    private static IEnumerable<string> ReferencesStartingWith(Assembly assembly, string prefix) =>
        ReferencesOf(assembly).Where(name => name.StartsWith(prefix, StringComparison.Ordinal));
}
