<div align="center">

<img src="docs/images/logo.svg" width="88" alt="">

# LocalSync

**Direct file sharing between nearby devices, in the browser.**

Files, folders, text and code move straight from one device to another.<br>
No app to install, no account to create, nothing uploaded.

[![Open LocalSync](https://img.shields.io/badge/Open_the_app-localsync.pages.dev-006ce0?style=for-the-badge)](https://localsync.pages.dev)

[![CI](https://github.com/Bright-04/LocalSync/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/Bright-04/LocalSync/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-00802f)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61dafb)
![WebRTC](https://img.shields.io/badge/WebRTC-333333?logo=webrtc&logoColor=white)
![Cloudflare](https://img.shields.io/badge/Cloudflare-f38020?logo=cloudflare&logoColor=white)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" width="860" alt="A laptop sending a folder of 24 photos to a phone, with progress shown on both screens">
</picture>

</div>

## Overview

Moving a file between a phone and a laptop usually means a cable, a chat message to yourself, or a cloud drive. LocalSync replaces that with a web page. Two browsers meet through a QR code and open an encrypted WebRTC connection, and the files travel directly between them.

A small Cloudflare service introduces the devices and then steps aside. It never sees a file name, a size or a single byte of content.

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/demo-dark.gif">
  <img src="docs/images/demo-light.gif" width="860" alt="Animated demo: a laptop creates a room, a phone joins by QR code, accepts a folder and receives it">
</picture>
</div>

## Features

| | |
|---|---|
| **Direct transfers** | Browser to browser over WebRTC, encrypted from end to end |
| **Files and folders** | Up to 10,000 files in one transfer, with the folder structure kept |
| **Text and code** | Syntax highlighting, one-click copy, clipboard paste |
| **Consent first** | The receiver accepts, declines, picks single files or renames them |
| **Integrity** | SHA-256 verification of every 1 MiB block |
| **Resume** | A dropped connection continues from the first missing block |
| **Verified devices** | One number comparison, then reconnection without a code |
| **Share links** | A private link or QR code for up to 7 people at a time |
| **Group rooms** | Up to 8 devices, with an optional PIN |
| **Private history** | Stored only in the browser, without file contents |

## Interface

One design for phone and desktop, in light and dark.

<table>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png"><img src="docs/images/home-light.png" width="200" alt="Start page with a saved device"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/verify-dark.png"><img src="docs/images/verify-light.png" width="200" alt="Six-digit number for comparing two devices"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/incoming-dark.png"><img src="docs/images/incoming-light.png" width="200" alt="Incoming folder waiting for an answer"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/link-dark.png"><img src="docs/images/link-light.png" width="200" alt="Share link shown as a QR code"></picture></td>
  </tr>
  <tr>
    <td align="center"><b>Start</b><br>Known devices, one tap away</td>
    <td align="center"><b>Verify</b><br>Same number, same connection</td>
    <td align="center"><b>Receive</b><br>Nothing arrives uninvited</td>
    <td align="center"><b>Share</b><br>A link that ends with the page</td>
  </tr>
</table>

## How it works

```mermaid
sequenceDiagram
    participant A as Laptop
    participant R as Room (Cloudflare)
    participant B as Phone
    A->>R: Create a room
    B->>R: Join by QR code or short code
    R-->>A: Introduce
    R-->>B: Introduce
    A->>B: Files, directly over WebRTC
    Note over A,B: The room never sees file names, sizes or contents
```

- **Rooms** are Cloudflare Durable Objects. They hibernate while idle and delete themselves 10 minutes after the last device leaves.
- **Transfers** run on a protocol of their own: consent, per-file channels, flow control and acknowledgement only after a block is verified and written.
- **Storage** goes through a background worker into the browser's private file system, so large files do not have to fit in memory.

The full design is in [Architecture](docs/architecture.md), and the reasoning behind it in the [decision records](docs/adr).

## Security

| Concern | Protection |
|---|---|
| Reading files in transit | WebRTC encryption between the two browsers |
| A tampered introduction server | A six-digit number bound to both connection certificates, compared once per device |
| Impersonating a known device | A key pair per browser whose private key cannot be exported |
| Guessing a room code | Request limits, an optional PIN, and consent before any file |
| Guessing a share link | A secret in the link that never reaches the server |
| Harmful text or code | Displayed as plain content, never executed |

## Built with

| Layer | Technology |
|---|---|
| Interface | React 19, TypeScript, Tailwind CSS 4, Vite |
| Transfer | WebRTC data channels, Web Crypto, origin private file system |
| Backend | Cloudflare Pages, Workers and Durable Objects |
| Quality | Vitest, Playwright, Biome, GitHub Actions |

The protocol is an independent package, tested against lost and damaged messages. The complete app is tested in real Chromium and Firefox browsers on every change, and each release to production has to pass both.

## Compatibility

| | Chrome and Edge | Firefox | Safari |
|---|:---:|:---:|:---:|
| Send and receive | Tested | Tested | Not yet verified |
| Save into a chosen folder | Yes | Downloads | Downloads |

LocalSync needs internet access to introduce devices, and a network that allows direct connections between them. Transfers last as long as both pages are open.

## Roadmap

- [x] Direct transfers with verification and resume
- [x] Folders, text and code
- [x] Verified devices and private rooms
- [x] Share links and history
- [x] New interface in light and dark
- [ ] Installable app with Android share menu support
- [ ] More languages
- [ ] Verified support for Safari and mobile browsers

## Development

Requires Node.js 24.

```bash
npm ci
npm run dev:worker   # rooms, http://localhost:8787
npm run dev:web      # interface, http://localhost:5173
```

| Command | Purpose |
|---|---|
| `npm run lint` | Style and static checks |
| `npm run typecheck` | Type checks |
| `npm test` | Protocol tests |
| `npm run test:e2e` | Browser tests in Chromium and Firefox |
| `npm run build` | Production build |

```
packages/protocol/   transfer protocol and message formats
apps/web/            interface, WebRTC and storage
apps/worker/         rooms and device introduction
e2e/                 browser tests
docs/                architecture, decisions and images
```

## License

Released under the [MIT License](LICENSE). Includes [Open Sans](https://github.com/googlefonts/opensans) (OFL-1.1) and [Lucide](https://lucide.dev) icons (ISC).
