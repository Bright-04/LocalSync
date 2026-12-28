<div align="center">

<img src="docs/images/logo.svg" width="88" alt="">

# LocalSync

**Send files, folders, text and code straight between nearby devices, from a web page.**

Scan a QR code and send. No app, no account, no upload.

[![Open LocalSync](https://img.shields.io/badge/Open-localsync.pages.dev-006ce0?style=for-the-badge)](https://localsync.pages.dev)

[![CI](https://github.com/Bright-04/LocalSync/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/Bright-04/LocalSync/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-00802f)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61dafb)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-0f172a?logo=tailwindcss&logoColor=38bdf8)
![WebRTC](https://img.shields.io/badge/WebRTC-333333?logo=webrtc&logoColor=white)
![Cloudflare](https://img.shields.io/badge/Cloudflare-f38020?logo=cloudflare&logoColor=white)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" width="860" alt="A laptop sending a folder of 24 photos to a phone, with progress shown on both screens">
</picture>

</div>

## Features

- **Direct transfers.** Files travel from browser to browser over an encrypted connection. They never pass through a server.
- **More than files.** Send whole folders, text, or code with highlighting. Paste and drag and drop work too.
- **You decide what arrives.** Accept, decline, pick single files or rename them first.
- **Checked and resumable.** Every 1 MiB block is verified with SHA-256, and a dropped connection continues where it stopped.
- **Verified devices.** Compare one number on both screens, once. After that the devices connect without a code.
- **Share by link.** Give files to up to 7 people at a time, for as long as your page stays open.
- **Several devices at once.** A room holds up to 8, with an optional PIN.
- **Light and dark.** Follows the device's setting.

## A closer look

<table>
  <tr>
    <th>Start</th>
    <th>Verify</th>
    <th>Receive</th>
    <th>Share by link</th>
  </tr>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png"><img src="docs/images/home-light.png" width="200" alt="Start page with a saved device and a button to create a room"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/verify-dark.png"><img src="docs/images/verify-light.png" width="200" alt="A six-digit number to compare on both devices"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/incoming-dark.png"><img src="docs/images/incoming-light.png" width="200" alt="An incoming folder with buttons to accept, decline, choose or rename"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/link-dark.png"><img src="docs/images/link-light.png" width="200" alt="A share link shown as a QR code"></picture></td>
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

The page runs on Cloudflare Pages. Each room is one Durable Object that only introduces the devices, and it deletes itself 10 minutes after everyone leaves. [Architecture](docs/architecture.md) has the details, and [the decision records](docs/adr) explain why it is built this way.

## Browser support

| | Chrome, Edge | Firefox | Safari |
|---|---|---|---|
| Send and receive | Tested | Tested | Not tested yet |
| Save straight into a chosen folder | Yes | Uses downloads | Uses downloads |

Phones are not covered by the automated tests yet.

## Good to know

**Security**

- Until you verify a device, you trust the server that introduced it. A tampered server could place itself between two devices, and comparing the number rules that out.
- Anyone with the room code can join. Files need your consent. Text up to 1 MB appears at once, and is only displayed, never run.
- Treat a share link like the files themselves. *Ask me before each download* limits who gets them.
- A device you connect to can recognise this browser again later.

**Limits**

- Connecting needs internet, even when the files stay on the local network.
- Both pages must stay open during a transfer.
- Some guest and office networks block direct connections. There is no relay, so transfers fail there and the page says so.
- One transfer holds up to 10,000 files. Empty folders are skipped, because browsers do not report them.
- Saved devices and history live in the browser. Clearing its data removes them, and Safari does so by itself after seven days without a visit.

## Development

Needs Node.js 24.

```bash
npm ci
npm run dev:worker   # rooms, http://localhost:8787
npm run dev:web      # the page with hot reload, http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run lint` | Check style and common mistakes |
| `npm run typecheck` | Check types |
| `npm test` | Test the transfer protocol |
| `npm run test:e2e` | Test in real browsers against the real Worker. Run `npx playwright install chromium firefox` once first |
| `npm run deploy` | Deploy the rooms, then the page. Needs `npx wrangler login` |

GitHub Actions runs all of these checks on every pull request. A push to `master` also deploys, once the repository has the secrets `CLOUDFLARE_API_TOKEN` (permission to edit Workers and Pages) and `CLOUDFLARE_ACCOUNT_ID`.

Browsers allow the required features only over HTTPS or on `localhost`, so deploy to try it on a phone.

```
packages/protocol/   transfer protocol and message formats, no browser needed
apps/web/            React page, WebRTC and storage (Cloudflare Pages)
apps/worker/         room introductions (Cloudflare Worker and Durable Object)
e2e/                 browser tests
docs/                architecture, decisions and images
```

The earlier .NET daemon is preserved at the tag `daemon-v0`.

## Licence

[MIT](LICENSE). The page also ships [Open Sans](https://github.com/googlefonts/opensans) (OFL-1.1) and [Lucide](https://lucide.dev) icons (ISC).
