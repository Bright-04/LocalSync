# LocalSync

**https://localsync.pages.dev**

Send files straight between nearby devices from a web page. Create a room, scan
the QR code with the other device, and send. Nothing to install, no account.

> **Status: early development.** It works in automated Chromium and Firefox
> tests on one computer. It has not yet been tested on phones or Safari.

## How it works

1. A page creates a room with a six-character code.
2. A small Cloudflare Worker introduces the devices to each other.
3. The browsers connect directly over WebRTC, which is always encrypted.
4. The file goes from one device to the other. It never passes through the Worker.

| Capability | Status |
|---|---|
| Rooms with QR code and short code | Works |
| Several files at once, accept or decline | Works |
| Folders, up to 10,000 files at a time | Works, saved as a ZIP |
| Receiver chooses and renames files | Works |
| Sending to several devices at once | Works |
| Text and code, with highlighting, copy and paste | Works |
| SHA-256 check on every 1 MiB block | Works |
| Resume after a dropped connection | Works while both tabs stay open |
| Matching number on both screens, to rule out someone in between | Works |
| Remembered devices, which connect again without a code | Works |
| Accepting files automatically from a verified device | Works, off by default |
| Rooms with a PIN | Works |
| Sharing by link, with optional approval of each download | Works while the page stays open |
| Saving straight into a chosen folder | Works in Chromium browsers |
| Saving received photos and videos to Photos | Tested only with a simulated share sheet |
| History of transfers, kept in the browser | Works, can be turned off |

## Limits

- Connecting needs internet, even though the file stays on the local network.
- Empty folders are not sent, because browsers do not report them.
- Both tabs must stay open. The page keeps the screen awake during a transfer.
- Some guest and office networks block device-to-device traffic. There is no
  relay server, so transfers fail there and the page says so.
- **Until you verify a device, you trust the server that introduced it.** A
  tampered server could insert itself between two devices. Press Verify on both
  and compare the numbers to rule that out. You need to do it once per device.
- Remembered devices live in the browser. Clearing its data forgets them, and
  Safari does so by itself after seven days without a visit.
- Whoever has a share link can use it, so treat it like the files themselves.
  "Ask me before each download" limits that. Closing the page ends the link.
- Up to 7 people can use one share link at the same time.
- Every device you connect to directly can recognise this browser again later.
- Anyone with the room code can join. Files need your consent. Text up to 1 MB
  appears at once; it is only displayed, never run.

## Development

Needs Node.js 24.

```bash
npm ci
npm run dev:worker   # rooms and signaling, http://localhost:8787
npm run dev:web      # the page with hot reload, http://localhost:5173
```

```bash
npm run lint
npm run typecheck
npm test             # transfer protocol
npx playwright install chromium firefox
npm run test:e2e     # real browsers against the real Worker
```

Browsers allow the required features only over HTTPS or on `localhost`. To test
with a phone, deploy.

## Deploy

```bash
npx wrangler login
npm run deploy       # room Worker first, then the page
```

## Layout

```
packages/protocol/   transfer protocol and message formats, no browser needed
apps/web/            React page, WebRTC, storage (Cloudflare Pages)
apps/worker/         Cloudflare Worker and room Durable Object
e2e/                 browser tests
docs/                architecture and decisions
```

The earlier .NET daemon is preserved at the tag `daemon-v0`.

## Licence

Not yet chosen.
