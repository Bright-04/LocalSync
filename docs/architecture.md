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

## Identity

Each browser has a P-256 key pair whose private key cannot be exported. When a
connection opens, both sides run `introduce` on it (`identity.ts`):

```
initiator                      responder
hash(key, nonce, name) ──►
                       ◄──     key, nonce, name
key, nonce, name, proof ─►
                       ◄──     proof
```

- Everything is computed over the certificate fingerprints that each side sees.
  A server that inserts itself has to change those, so the results differ.
- The six-digit number comes from both nonces. The first message fixes one of
  them before the other is known, so an attacker gets one blind guess in a
  million, not a search.
- The proof is a hash keyed with the shared secret of the two key pairs. It shows
  that a remembered device is really there, without comparing numbers again.
- Trust belongs to one connection. A new connection has to prove itself again.
- A person's answer counts only for the number that was on the screen.
- The same shared secret gives a room code that only this pair can compute. That
  room exists on demand, so remembered devices need no scan.

A room PIN is checked by the room. It keeps out people who learn the code, not
the server. After ten wrong tries the room refuses everyone new for a minute.

## Share links

A share link is a room with one host and up to seven guests:
`#get-<room code>-<host id>-<secret>`. Everything after `#` stays in the browser,
so the server never learns the secret.

- Both sides mix the secret into the introduction. A guest who only guessed the
  room code cannot finish it, and neither can a server that inserts itself.
- The host sends nothing before the introduction has succeeded, and accepts
  nothing from guests.
- Guests connect only to the host id in the link, never to each other.
- A guest who reloads counts as new. An unfinished batch continues instead of
  being sent a second time.

## Transfers

A selection of files is one batch. A batch channel asks for consent and stays
open until the batch ends. Each file then has its own channel, three at a time.

```
sender                          receiver
batch, entries...   ─────►      asks the person, who may choose and rename
                    ◄─────      choose { ranges }  or  decline

   per chosen file, on its own channel
   offer            ─────►
                    ◄─────      accept { fromBlock }
   block { sha256 } + bytes ►   verify, write to disk
                    ◄─────      ack ... done

finish              ─────►      anything still missing has failed
                    ◄─────      done
```

- At most 8 blocks of 1 MiB per file are unacknowledged. This bounds receiver
  memory, and a sender that ignores it is disconnected.
- A block is acknowledged after it is verified and written, so progress on the
  sender is true progress.
- When any channel drops, the sender offers the whole batch again with the same
  id. The receiver repeats its answer without asking the person, and `fromBlock`
  names the first missing block of each file. After a reload the receiver has
  nothing, so it asks again and says `resumed: false`.
- New names stay on the receiver. The sender only learns which files were chosen.
- Sending to several devices makes one independent batch for each.

Text has its own channel, marked `kind: text`. It skips the question and stays in
memory. Text over 1 MiB is refused. Received code is shown through React
elements, never as HTML.

Up to 10 loose files are saved one by one. Folders and larger selections become
one ZIP, because a page cannot create folders and Chromium drops downloads past
ten. The ZIP is not compressed: it is a list of headers around the stored files,
so building it copies nothing.

Where the browser allows it, the person can choose a folder instead. Files are
then written there directly, folders included, and never replace an existing
file. A file whose name the browser refuses there is downloaded.

Other received files go to the browser's private storage through one worker, then
to the downloads folder. Each tab locks its own storage folder, and the next page load
deletes folders whose tab is gone.

## History

Finished transfers are listed in a database of their own, at most 500, with name,
size, device and time. The content of a text is never stored. The database is
apart from the one with the device keys, so changing one never blocks the other.

## Menu

The whole interface is one screen that never scrolls. Only lists and texts inside
an open panel do. `Console` turns the session into categories and items, and owns
the selection, the open panel and the cards for incoming files. `Cross` draws and
moves the menu, and knows nothing about devices or files.

- The part of the address after `#` decides what is connected: nothing, a room, a
  share link as its host, or one as its guest.
- React decides what is on the screen. Positions change on every frame, so `Cross`
  writes those to the elements directly. `layout.ts` holds the arithmetic, apart
  from the page, so tests can check it at any screen size.
- An open panel is one step in the browser history, so Back closes it first.
- Incoming files show as a card over anything else, including the boot. A card
  never takes the focus.
- The waves come to rest while files move. Drawing them costs processor time that
  the transfer needs.
- With reduced motion, everything appears in its place without moving.
