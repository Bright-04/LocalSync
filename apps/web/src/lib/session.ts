import { MAX_TEXT_BYTES, type PeerInfo, safePath } from '@localsync/protocol';
import { cancelled, Item, type ItemView } from './items.ts';
import { type LinkSignal, PeerLink } from './peerLink.ts';
import type { Picked } from './picking.ts';
import { type Chosen, Receiver } from './receiving.ts';
import { Slots, sendBatch, sendText } from './sending.ts';
import { type RoomStatus, Signaling } from './signaling.ts';

export type PeerState = 'connecting' | 'connected' | 'blocked';

export interface PeerView {
  id: string;
  name: string;
  state: PeerState;
}

export interface Snapshot {
  room: RoomStatus;
  peers: PeerView[];
  items: ItemView[];
}

interface PeerEntry {
  info: PeerInfo;
  present: boolean;
  state: PeerState;
  link: PeerLink | null;
  attempts: number;
  retry?: ReturnType<typeof setTimeout>;
}

const MAX_PARALLEL_SENDS = 3;
const PUBLISH_MS = 60;

/** Everything that happens inside one room. The UI reads snapshots and calls methods. */
export class Session {
  readonly #signaling: Signaling;
  readonly #peers = new Map<string, PeerEntry>();
  /** Newest first. */
  readonly #items: Item[] = [];
  readonly #receiver = new Receiver(
    (item) => this.#add(item),
    () => this.#changed(),
  );
  readonly #listeners = new Set<() => void>();
  readonly #waiting = new Set<() => void>();
  readonly #slots = new Slots(MAX_PARALLEL_SENDS);
  #me = '';
  #room: RoomStatus = 'connecting';
  #snapshot: Snapshot = { room: 'connecting', peers: [], items: [] };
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
    for (const item of this.#items) item.abort.abort();
    for (const peer of this.#peers.values()) {
      clearTimeout(peer.retry);
      peer.link?.close();
    }
    this.#receiver.removeAll();
    void this.#wakeLock?.then((lock) => lock?.release());
  }

  /** Offers the files to each peer, who answers separately. */
  sendFiles(peerIds: readonly string[], picked: readonly Picked[]): void {
    const entries = picked.map(({ path, file }) => ({ path: safePath(path), size: file.size }));
    for (const peer of this.#reachable(peerIds)) {
      const item = new Item(outgoing(peer), entries, () => this.#changed());
      this.#add(item);
      void sendBatch(item, picked, this.#linkTo, this.#slots);
    }
  }

  /** Returns false when the text is too long and should be sent as a file. */
  sendText(peerIds: readonly string[], content: string, language: string): boolean {
    const { size } = new Blob([content]);
    if (size > MAX_TEXT_BYTES) return false;
    for (const peer of this.#reachable(peerIds)) {
      const item = new Item({ ...outgoing(peer), text: { language, content } }, size, () =>
        this.#changed(),
      );
      this.#add(item);
      void sendText(item, this.#linkTo);
    }
    return true;
  }

  answer(id: string, chosen: Chosen): void {
    this.#receiver.answer(id, chosen);
  }

  cancel(id: string): void {
    const item = this.#items.find((candidate) => candidate.id === id);
    if (!item || item.finished) return;
    item.update({ state: 'cancelled' });
    item.abort.abort();
    this.#receiver.stop(id);
  }

  /** Takes a finished item off the list and frees its storage. */
  remove(id: string): void {
    const index = this.#items.findIndex((item) => item.id === id);
    if (!this.#items[index]?.finished) return;
    this.#items.splice(index, 1);
    this.#receiver.remove(id);
    this.#changed();
  }

  saveFile(id: string, index: number): void {
    void this.#receiver.saveFile(id, index);
  }

  saveZip(id: string): void {
    void this.#receiver.saveZip(id);
  }

  #add(item: Item): void {
    this.#items.unshift(item);
    this.#changed();
  }

  #reachable(peerIds: readonly string[]): PeerInfo[] {
    return peerIds.flatMap((id) => this.#peers.get(id)?.info ?? []);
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
      onFileChannel: (channel) => this.#receiver.receive(peer.info, channel),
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
  #linkTo = async (peerId: string, signal: AbortSignal): Promise<PeerLink> => {
    for (;;) {
      if (signal.aborted) throw cancelled();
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
  };

  // --- State ---------------------------------------------------------------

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
        items: this.#items.map((item) => item.snapshot()),
      };
      this.#refreshWakeLock();
      for (const listener of this.#listeners) listener();
    }, PUBLISH_MS);
  }

  /** A phone that locks its screen drops the connection, so hold it awake. */
  #refreshWakeLock = (): void => {
    if (!('wakeLock' in navigator)) return;
    const busy = this.#items.some(({ state }) => state === 'active');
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

function outgoing(peer: PeerInfo) {
  return {
    id: crypto.randomUUID(),
    peerId: peer.id,
    peerName: peer.name,
    direction: 'send' as const,
  };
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
