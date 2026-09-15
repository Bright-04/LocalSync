# Architecture

```
browser A ── WebSocket ──► Pages ► Worker ► Room (Durable Object) ◄── ... ── browser B
    └───────────────── WebRTC data channels, file data only ─────────────────────┘
```

The page is on Cloudflare Pages, which gives it the free `localsync.pages.dev`
address. Pages cannot define Durable Objects, so rooms are in a separate Worker
with no public address. A small Pages function passes `/api` requests to it.

## Rules

1. `packages/protocol` knows nothing about WebRTC, React or Cloudflare. It works
   on a `Channel` interface, so tests can drop and damage messages at will.
2. The Worker never sees file names, sizes or contents. It relays opaque
   connection messages.
3. Anything from another device is untrusted. `decode` and `parseClientMessage`
   validate it before use.

## Rooms

A room is one Durable Object named by its code. It uses WebSocket hibernation,
so idle rooms cost nothing, and it deletes itself 10 minutes after it empties.
Requests are limited per IP address. Cloudflare's counter is approximate: with a
limit of 60 a minute, a live test got a few hundred through before refusals
began. Finding one of about 890 million codes is still impractical from one
address, but the code is an invitation, not strong protection.

The room derives each member's id from a secret held by that tab. Members see
only the id, so one cannot pose as another.

## Connections

The member with the smaller id always starts the connection, so two offers can
never collide. A connection is never repaired: when it dies, a new one with a
new id replaces it, and late messages for the old one are ignored.

## Transfers

Each file has its own data channel.

```
sender                      receiver
offer           ──────►     asks the person
                ◄──────     accept { fromBlock }  or  decline
block { sha256 } + bytes ►  verify, write to disk
                ◄──────     ack
                  ...
                ◄──────     done
```

- At most 8 blocks of 1 MiB are unacknowledged. This bounds receiver memory, and
  a sender that ignores it is disconnected.
- A block is acknowledged after it is verified and written, so progress on the
  sender is true progress.
- To resume, the sender offers the same id on a new channel, and `fromBlock`
  names the first missing block. The person is not asked twice.

Text uses the same path, marked `kind: text`. It skips the question and stays in
memory. Text over 1 MiB is treated as a file. Received code is shown through
React elements, never as HTML.

Received files go to the browser's private storage through a worker, then to the
downloads folder. Each tab locks its own storage folder, and the next page load
deletes folders whose tab is gone.
