# LocalSync

LAN-first peer-to-peer file transfer. Devices find each other on the local
network and send files directly, with no cloud, no account, and no relay.

> **Status: early development.** The repository is being restructured from a
> prototype into a working product. The table below is the honest state of play —
> nothing is listed as shipped until a test asserts it.

## Feature status

| Capability | Status |
|---|---|
| Peer discovery on the LAN (UDP multicast) | 🚧 In progress — implemented, not yet proven across real networks |
| One-shot file send / receive | 🚧 In progress — plain HTTP, no encryption |
| Web dashboard | 🚧 In progress |
| Daemon + CLI + REST API | 🚧 In progress |
| Resumable transfers | 📋 Planned |
| Pinned public-key device pairing (QR + short code) | 📋 Planned |
| Parallel multi-stream transfer | 📋 Planned |
| Zero-install browser receive | 📋 Planned |
| LocalSend v2.2 interoperability | 📋 Planned — devices are listed, transfers do not work |
| Mobile (Android / iOS) | 📋 Planned |
| Continuous folder sync | 📋 Planned — deferred past v1 |

Nothing above is shipped yet. Do not use this for data you care about.

## Running the daemon

```bash
localsync daemon          # loopback only: can send, cannot receive from the LAN
localsync daemon --lan    # also accept files from other devices
```

> **`--lan` has no access control yet.** Pairing and TLS do not exist, so while
> it is on, anyone on the same network can place files in your receive folder,
> and transfers travel unencrypted. Use it only on a network you trust.

Management endpoints, such as listing peers and sending files, accept local
callers only, with or without `--lan`.

## Design goals

These describe where the project is going, not what works today.


- **Lightweight** — a single self-contained binary per platform, no runtime install.
- **MITM-proof** — device identity will be a pinned public key, confirmed out-of-band
  by QR scan or a short code. Discovery announcements are treated as routing
  hints, never as trust inputs.
- **Broadly cross-platform** — Windows, macOS, Linux, Android, iOS.
- **Interoperable** — will speak the LocalSend v2.2 protocol alongside its own.

See [`docs/architecture.md`](docs/architecture.md) for the project layout and
dependency rules, and [`docs/adr/`](docs/adr/) for the reasoning behind the
significant decisions.

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| .NET SDK | 10.0.100 or later in that feature band | Pinned by `global.json`. Install the official package from [dotnet.microsoft.com](https://dotnet.microsoft.com/download/dotnet/10.0) rather than a package manager. |
| Node.js | 24 | Pinned by `.nvmrc`. Needed for the backend build too, which embeds the web UI. |

## Building

```bash
# Backend
dotnet restore
dotnet build
dotnet test

# Web UI
cd web/localsync-ui
npm ci
npm run build
```

## Developing the web UI

The dev server proxies API and event-stream traffic to a locally running
daemon, so hot reload works without rebuilding the backend:

```bash
cd web/localsync-ui
npm run dev      # http://localhost:5173
npm run lint     # Biome: format + lint in one pass
npm run format   # apply formatting
```

## Repository layout

```
src/LocalSync.Core/            domain models and interfaces, BCL only
src/LocalSync.Protocol/        wire contracts and JSON serialisation
src/LocalSync.Infrastructure/  discovery, transport, storage
src/LocalSync.Host/            HTTP API, event stream, background services
src/LocalSync.WebUi/           embeds and serves the built dashboard
src/LocalSync.Cli/             the `localsync` executable: daemon and commands
tests/                         test projects
web/localsync-ui/              React + Vite dashboard
docs/                          architecture, ADRs, protocol specs
```

`LocalSync.Core` deliberately references nothing outside the base class
library, so the same assembly can be consumed by the mobile head. That rule is
enforced by a test, not by convention.

## Continuous integration

[`.github/workflows/pr.yml`](.github/workflows/pr.yml) runs on every pull
request: restore, format check, build and test on Linux and Windows (formatting
on Linux only), an AOT analyzer pass over the libraries, the web lint/typecheck/build, and a documentation lint that fails if
this file drifts from reality.

## Licence

Not yet chosen.
