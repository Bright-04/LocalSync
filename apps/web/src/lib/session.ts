import {
  type Channel,
  encode,
  Inbox,
  MAX_TEXT_BYTES,
  type Offer,
  type PeerInfo,
  readOffer,
  receiveFile,
  safeFileName,
  sendFile,
  TransferError,
} from '@localsync/protocol';
import { extensionOf } from './languages.ts';
import { type LinkSignal, PeerLink } from './peerLink.ts';
import { type RoomStatus, Signaling } from './signaling.ts';
import { createMemorySink, createSink, type FileSink } from './storage.ts';

export type PeerState = 'connecting' | 'connected' | 'blocked';

export interface PeerView {
  id: string;
  name: string;
  state: PeerState;
}

export type TransferState =
  /** Sending: the other person has not answered. Receiving: this person has not. */
  | 'offered'
  | 'active'
  /** The connection dropped. Continues by itself when the device returns. */
  | 'interrupted'
  | 'done'
  | 'declined'
  | 'cancelled'
  | 'failed';

export interface TransferView {
  id: string;
  peerId: string;
  peerName: string;
  direction: 'send' | 'receive';
  name: string;
  size: number;
  bytes: number;
  bytesPerSecond: number;
  state: TransferState;
  error?: string;
  /** Set on a finished incoming file. */
  url?: string;
  /** Set for text. Incoming text has no content until it is complete. */
  text?: { language: string; content: string | null };
}

export interface Snapshot {
  room: RoomStatus;
  peers: PeerView[];
  transfers: TransferView[];
}

interface PeerEntry {
  info: PeerInfo;
  present: boolean;
  state: PeerState;
  link: PeerLink | null;
  attempts: number;
  retry?: ReturnType<typeof setTimeout>;
}

interface Transfer {
  view: TransferView;
  abort: AbortController;
  rate: { at: number; bytes: number };
}

interface Outgoing extends Transfer {
  file: File;
}

interface Incoming extends Transfer {
  offer: Offer;
  answer: (accept: boolean) => void;
  answered: Promise<boolean>;
  accepted: boolean;
  storedBlocks: number;
  sink: FileSink | null;
  channel: Channel | null;
  running: Promise<void>;
}

const MAX_PARALLEL_SENDS = 3;
const MAX_PENDING_OFFERS = 200;
/** Text arrives without asking, so a peer must not be able to send it forever. */
const MAX_KEPT_TEXTS = 200;
const RESUME_DELAY_MS = 500;
const PUBLISH_MS = 60;

export const isFinished = (state: TransferState): boolean =>
  state === 'done' || state === 'declined' || state === 'cancelled' || state === 'failed';

/** Everything that happens inside one room. The UI reads snapshots and calls methods. */
export class Session {
  readonly #signaling: Signaling;
  readonly #peers = new Map<string, PeerEntry>();
  readonly #outgoing = new Map<string, Outgoing>();
  readonly #incoming = new Map<string, Incoming>();
  readonly #order: Transfer[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #waiting = new Set<() => void>();
  readonly #slots = new Slots(MAX_PARALLEL_SENDS);
  #me = '';
  #room: RoomStatus = 'connecting';
  #snapshot: Snapshot = { room: 'connecting', peers: [], transfers: [] };
  #publishTimer: ReturnType<typeof setTimeout> | undefined;
  #left = false;
  #wakeLock: Promise<WakeLockSentinel | null> | null = null;

  constructor(code: string, name: string) {
    this.#signaling = new Signaling(
      code,
      { t: 'hello', secret: tabSecret(), name, instance: crypto.randomUUID() },
      {
        onStatus: (status) => {
          this.#room = status;
          this.#changed();
        },
        onMessage: (message) => {
          switch (message.t) {
            case 'welcome': {
              this.#me = message.id;
              const present = new Set(message.peers.map((peer) => peer.id));
              for (const id of [...this.#peers.keys()]) if (!present.has(id)) this.#peerLeft(id);
              for (const peer of message.peers) this.#peerJoined(peer);
              break;
            }
            case 'joined':
              this.#peerJoined(message.peer);
              break;
            case 'left':
              this.#peerLeft(message.id);
              break;
            case 'signal':
              this.#onSignal(message.from, message.data as LinkSignal);
              break;
          }
        },
      },
    );
    document.addEventListener('visibilitychange', this.#refreshWakeLock);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): Snapshot => this.#snapshot;

  leave(): void {
    this.#left = true;
    document.removeEventListener('visibilitychange', this.#refreshWakeLock);
    clearTimeout(this.#publishTimer);
    this.#signaling.stop();
    for (const transfer of this.#order) transfer.abort.abort();
    for (const peer of this.#peers.values()) {
      clearTimeout(peer.retry);
      peer.link?.close();
    }
    for (const { view, sink } of this.#incoming.values()) {
      if (view.url) URL.revokeObjectURL(view.url);
      void sink?.discard();
    }
    void this.#wakeLock?.then((lock) => lock?.release());
  }

  sendFiles(peerId: string, files: Iterable<File>): void {
    const peer = this.#peers.get(peerId);
    if (!peer) return;
    for (const file of files) {
      const outgoing: Outgoing = {
        file,
        ...newTransfer({
          id: crypto.randomUUID(),
          peerId,
          peerName: peer.info.name,
          direction: 'send',
          name: safeFileName(file.name),
          size: file.size,
        }),
      };
      this.#outgoing.set(outgoing.view.id, outgoing);
      this.#order.unshift(outgoing);
      void this.#send(outgoing);
    }
    this.#changed();
  }

  /** Returns false when the text is too long and should be sent as a file. */
  sendText(peerId: string, content: string, language: string): boolean {
    const peer = this.#peers.get(peerId);
    const file = new File([content], `text.${extensionOf(language)}`);
    if (!peer || file.size > MAX_TEXT_BYTES) return false;

    const outgoing: Outgoing = {
      file,
      ...newTransfer({
        id: crypto.randomUUID(),
        peerId,
        peerName: peer.info.name,
        direction: 'send',
        name: file.name,
        size: file.size,
        text: { language, content },
      }),
    };
    this.#outgoing.set(outgoing.view.id, outgoing);
    this.#order.unshift(outgoing);
    void this.#send(outgoing);
    this.#changed();
    return true;
  }

  answer(id: string, accept: boolean): void {
    this.#incoming.get(id)?.answer(accept);
  }

  cancel(id: string): void {
    const transfer = this.#outgoing.get(id) ?? this.#incoming.get(id);
    if (!transfer || isFinished(transfer.view.state)) return;
    this.#incoming.get(id)?.answer(false);
    this.#update(transfer, { state: 'cancelled' });
    transfer.abort.abort();
    void this.#incoming.get(id)?.sink?.discard();
  }

  /** Removes a finished transfer from the list and frees its storage. */
  dismiss(id: string): void {
    const transfer = this.#outgoing.get(id) ?? this.#incoming.get(id);
    if (!transfer || !isFinished(transfer.view.state)) return;
    if (transfer.view.url) URL.revokeObjectURL(transfer.view.url);
    void this.#incoming.get(id)?.sink?.discard();
    this.#outgoing.delete(id);
    this.#incoming.delete(id);
    this.#order.splice(this.#order.indexOf(transfer), 1);
    this.#changed();
  }

  // --- Peers ---------------------------------------------------------------

  #peerJoined(info: PeerInfo): void {
    const known = this.#peers.get(info.id);
    if (known && known.info.instance === info.instance) {
      known.present = true;
      // The room connection blinked but the direct one may still be fine.
      if (!known.link) this.#connect(known);
      this.#changed();
      return;
    }

    clearTimeout(known?.retry);
    known?.link?.close();
    const entry: PeerEntry = {
      info,
      present: true,
      state: 'connecting',
      link: null,
      attempts: 0,
    };
    this.#peers.set(info.id, entry);
    this.#connect(entry);
    this.#changed();
  }

  #peerLeft(id: string): void {
    const peer = this.#peers.get(id);
    if (!peer) return;
    peer.present = false;
    if (!peer.link?.connected) this.#forget(peer);
    this.#changed();
  }

  #forget(peer: PeerEntry): void {
    clearTimeout(peer.retry);
    peer.link?.close();
    if (this.#peers.get(peer.info.id) === peer) this.#peers.delete(peer.info.id);
  }

  /** Exactly one side starts each connection, so offers can never collide. */
  #connect(peer: PeerEntry): void {
    if (this.#left || !peer.present || this.#me >= peer.info.id) return;
    clearTimeout(peer.retry);
    peer.link?.close();
    peer.link = this.#newLink(peer, crypto.randomUUID(), true);
  }

  #newLink(peer: PeerEntry, id: string, initiator: boolean): PeerLink {
    const send = (data: LinkSignal) =>
      this.#signaling.send({ t: 'signal', to: peer.info.id, data });

    const link = new PeerLink(id, initiator, {
      send,
      onConnected: () => {
        peer.state = 'connected';
        peer.attempts = 0;
        this.#changed();
      },
      onDead: (reason) => {
        if (peer.link !== link) return;
        peer.link = null;
        peer.state = reason === 'timeout' ? 'blocked' : 'connecting';
        send({ link: id, kind: 'dead' });
        if (peer.present) {
          const delay = Math.min(500 * 2 ** peer.attempts, 15_000);
          peer.attempts += 1;
          peer.retry = setTimeout(() => this.#connect(peer), delay);
        } else {
          this.#forget(peer);
        }
        this.#changed();
      },
      onFileChannel: (channel) => this.#receive(peer.info, channel),
    });
    return link;
  }

  #onSignal(from: string, signal: LinkSignal): void {
    const peer = this.#peers.get(from);
    if (!peer || typeof signal?.link !== 'string') return;
    if (signal.kind === 'offer') {
      if (this.#me < from) return;
      peer.link?.close();
      peer.link = this.#newLink(peer, signal.link, false);
    }
    if (peer.link?.id === signal.link) void peer.link.handle(signal);
  }

  /** Waits, for as long as it takes, until a peer can be reached. */
  async #linkTo(peerId: string, signal: AbortSignal): Promise<PeerLink> {
    for (;;) {
      if (signal.aborted) throw new TransferError('cancelled', 'Cancelled.');
      const link = this.#peers.get(peerId)?.link;
      if (link?.connected) return link;
      await new Promise<void>((resolve) => {
        const wake = () => {
          this.#waiting.delete(wake);
          signal.removeEventListener('abort', wake);
          resolve();
        };
        this.#waiting.add(wake);
        signal.addEventListener('abort', wake);
      });
    }
  }

  // --- Sending -------------------------------------------------------------

  async #send(transfer: Outgoing): Promise<void> {
    const { view, file, abort } = transfer;
    const { id, peerId } = view;

    for (;;) {
      let release: (() => void) | undefined;
      try {
        const link = await this.#linkTo(peerId, abort.signal);
        const channel = await link.openFileChannel();
        const result = await sendFile(channel, file, {
          id,
          ...(view.text ? { text: { language: view.text.language } } : {}),
          signal: abort.signal,
          onAccepted: async () => {
            release = await this.#slots.acquire();
            this.#update(transfer, { state: 'active' });
          },
          onProgress: (bytes) => this.#progress(transfer, bytes),
        });
        this.#update(transfer, { state: result });
        return;
      } catch (error) {
        if (abort.signal.aborted) {
          this.#update(transfer, { state: 'cancelled' });
          return;
        }
        if (error instanceof TransferError && error.code === 'cancelled') {
          this.#update(transfer, { state: 'cancelled', error: error.message });
          return;
        }
        if (!(error instanceof TransferError && error.code === 'closed')) {
          this.#fail(transfer, error);
          return;
        }
        if (transfer.view.state === 'active') this.#update(transfer, { state: 'interrupted' });
      } finally {
        release?.();
      }
      await new Promise((resolve) => setTimeout(resolve, RESUME_DELAY_MS));
    }
  }

  // --- Receiving -----------------------------------------------------------

  #receive(peer: PeerInfo, channel: Channel): void {
    // Created before the first await, so no message can arrive unheard.
    const inbox = new Inbox(channel);
    void (async () => {
      const offer = await readOffer(inbox);
      const transfer = this.#incomingFor(peer, offer);
      if (!transfer) {
        channel.send(encode({ type: 'decline' }));
        return;
      }
      // One attempt at a time, or two could write the same file.
      transfer.channel?.close();
      transfer.channel = channel;
      transfer.running = transfer.running.then(() => this.#runIncoming(transfer, inbox));
    })().catch(() => channel.close());
  }

  /** Finds the transfer an offer resumes, or starts a new one. */
  #incomingFor(peer: PeerInfo, offer: Offer): Incoming | null {
    const known = this.#incoming.get(offer.id);
    if (known) {
      const same =
        known.view.peerId === peer.id &&
        known.offer.size === offer.size &&
        known.offer.blockSize === offer.blockSize &&
        (known.view.state === 'done' || !isFinished(known.view.state));
      return same ? known : null;
    }

    const pending = [...this.#incoming.values()].filter((t) => t.view.state === 'offered').length;
    if (pending >= MAX_PENDING_OFFERS) return null;

    const isText = offer.kind === 'text';
    const texts = [...this.#incoming.values()].filter((t) => t.view.text).length;
    if (isText && texts >= MAX_KEPT_TEXTS) return null;

    let answer: (accept: boolean) => void = () => {};
    const answered = new Promise<boolean>((resolve) => {
      answer = resolve;
    });
    const transfer: Incoming = {
      ...newTransfer({
        id: offer.id,
        peerId: peer.id,
        peerName: peer.name,
        direction: 'receive',
        name: offer.name,
        size: offer.size,
        ...(isText ? { text: { language: offer.language, content: null } } : {}),
      }),
      offer,
      answer,
      answered,
      accepted: isText,
      storedBlocks: 0,
      sink: null,
      channel: null,
      running: Promise.resolve(),
    };
    this.#incoming.set(offer.id, transfer);
    this.#order.unshift(transfer);
    this.#changed();
    return transfer;
  }

  async #runIncoming(transfer: Incoming, inbox: Inbox): Promise<void> {
    const { abort } = transfer;
    const { channel } = inbox;
    inbox.cancelOn(abort.signal);
    try {
      if (!transfer.accepted) {
        const answer = await Promise.race([transfer.answered, inbox.arrival()]);
        if (answer === undefined) {
          // Before an answer, the only valid news is a cancel or a lost connection.
          await inbox.control();
          throw new TransferError('protocol', 'Protocol error: data before an answer.');
        }
        if (!answer) {
          channel.send(encode({ type: 'decline' }));
          this.#update(transfer, { state: 'declined' });
          return;
        }
        transfer.accepted = true;
      }

      const finished = transfer.view.state === 'done';
      if (!finished) this.#update(transfer, { state: 'active' });
      transfer.sink ??= transfer.view.text
        ? createMemorySink(transfer.view.size)
        : await createSink(transfer.view.id, transfer.view.size);

      await receiveFile(inbox, transfer.offer, transfer.sink, {
        fromBlock: transfer.storedBlocks,
        signal: abort.signal,
        onStored: (blocks) => {
          transfer.storedBlocks = blocks;
          this.#progress(transfer, Math.min(blocks * transfer.offer.blockSize, transfer.view.size));
        },
      });

      if (!finished && transfer.view.text) {
        const bytes = await (await transfer.sink.result()).arrayBuffer();
        // `Blob.text` would drop a leading byte order mark.
        const content = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
        this.#update(transfer, { state: 'done', text: { ...transfer.view.text, content } });
      } else if (!finished) {
        // A neutral type, so a received page can never run on this origin.
        const blob = (await transfer.sink.result()).slice(0, undefined, 'application/octet-stream');
        const url = URL.createObjectURL(blob);
        this.#update(transfer, { state: 'done', url });
        save(url, transfer.view.name);
      }
    } catch (error) {
      if (isFinished(transfer.view.state)) return;
      if (error instanceof TransferError && error.code === 'closed') {
        if (transfer.accepted) this.#update(transfer, { state: 'interrupted' });
        return;
      }
      if (error instanceof TransferError && error.code === 'cancelled') {
        this.#update(transfer, { state: 'cancelled', error: error.message });
        void transfer.sink?.discard();
        return;
      }
      try {
        channel.send(encode({ type: 'cancel', reason: messageOf(error) }));
      } catch {
        // Already closed.
      }
      channel.close();
      this.#fail(transfer, error);
      void transfer.sink?.discard();
    }
  }

  // --- State ---------------------------------------------------------------

  #progress(transfer: Transfer, bytes: number): void {
    const now = performance.now();
    const { rate, view } = transfer;
    const elapsed = now - rate.at;
    let { bytesPerSecond } = view;
    if (elapsed > 400) {
      const current = Math.max(0, ((bytes - rate.bytes) * 1000) / elapsed);
      // The first sample after a pause says nothing about speed.
      if (elapsed < 3000) {
        bytesPerSecond = bytesPerSecond ? bytesPerSecond * 0.6 + current * 0.4 : current;
      }
      transfer.rate = { at: now, bytes };
    }
    this.#update(transfer, { bytes, bytesPerSecond });
  }

  #fail(transfer: Transfer, error: unknown): void {
    this.#update(transfer, { state: 'failed', error: messageOf(error) });
  }

  #update(transfer: Transfer, change: Partial<TransferView>): void {
    transfer.view = { ...transfer.view, ...change };
    this.#changed();
  }

  #changed(): void {
    for (const wake of [...this.#waiting]) wake();
    if (this.#left) return;
    this.#publishTimer ??= setTimeout(() => {
      this.#publishTimer = undefined;
      this.#snapshot = {
        room: this.#room,
        peers: [...this.#peers.values()].map(({ info, state }) => ({
          id: info.id,
          name: info.name,
          state,
        })),
        transfers: this.#order.map((transfer) => transfer.view),
      };
      this.#refreshWakeLock();
      for (const listener of this.#listeners) listener();
    }, PUBLISH_MS);
  }

  /** A phone that locks its screen drops the connection, so hold it awake. */
  #refreshWakeLock = (): void => {
    if (!('wakeLock' in navigator)) return;
    const busy = this.#order.some(({ view }) => view.state === 'active');
    if (busy && document.visibilityState === 'visible') {
      this.#wakeLock ??= navigator.wakeLock.request('screen').then(
        (lock) => {
          lock.addEventListener('release', () => {
            this.#wakeLock = null;
          });
          return lock;
        },
        () => null,
      );
    } else if (!busy && this.#wakeLock) {
      void this.#wakeLock.then((lock) => lock?.release());
      this.#wakeLock = null;
    }
  };
}

class Slots {
  #free: number;
  readonly #queue: (() => void)[] = [];

  constructor(count: number) {
    this.#free = count;
  }

  async acquire(): Promise<() => void> {
    if (this.#free > 0) this.#free -= 1;
    else await new Promise<void>((resolve) => this.#queue.push(resolve));

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.#queue.shift();
      if (next) next();
      else this.#free += 1;
    };
  }
}

function newTransfer(
  view: Pick<TransferView, 'id' | 'peerId' | 'peerName' | 'direction' | 'name' | 'size' | 'text'>,
): Transfer {
  return {
    view: { ...view, bytes: 0, bytesPerSecond: 0, state: 'offered' },
    abort: new AbortController(),
    rate: { at: performance.now(), bytes: 0 },
  };
}

export function save(url: string, name: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Lets this tab keep its place in a room across a reload. */
function tabSecret(): string {
  const key = 'localsync-secret';
  let secret = sessionStorage.getItem(key);
  if (!secret) {
    secret = crypto.randomUUID();
    sessionStorage.setItem(key, secret);
  }
  return secret;
}
