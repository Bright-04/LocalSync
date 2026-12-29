import { MAX_TEXT_BYTES, type PeerInfo, safePath } from '@localsync/protocol';
import type { Introduction } from '@localsync/protocol/identity';
import { record } from './history.ts';
import { cancelled, Item, type ItemView } from './items.ts';
import { type LinkSignal, PeerLink, type Self } from './peerLink.ts';
import type { Picked } from './picking.ts';
import { type Chosen, Receiver } from './receiving.ts';
import { Slots, sendBatch, sendText } from './sending.ts';
import { type RoomStatus, Signaling } from './signaling.ts';
import { type TrustedDevice, trustStore } from './trust.ts';

export type PeerState =
  | 'connecting'
  | 'connected'
  | 'blocked'
  /** A person saw two different numbers. Never connected again in this room. */
  | 'rejected';

export interface PeerView {
  id: string;
  /** Changes when the other page is reloaded. */
  instance: string;
  name: string;
  state: PeerState;
  /** The number to compare. Missing until the other device has proved its key. */
  code?: string;
  /** Set when a person has verified this device before. */
  trusted?: { key: string; autoAccept: boolean };
  /** Why a share link gives nothing. */
  refused?: 'proof' | 'person';
}

/** Makes a room one-way: the host gives files to guests who have the link. */
export interface ShareRole {
  secret: string;
  /** Null for the host. Guests never connect to each other. */
  hostId: string | null;
}

export interface Snapshot {
  /** This device's id in the room. Empty until the room answers. */
  me: string;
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
  /** Belongs to the current link only. */
  introduction: Introduction | null;
  trusted: TrustedDevice | null;
  refused?: 'proof' | 'person';
}

const MAX_PARALLEL_SENDS = 3;
const PUBLISH_MS = 60;
/** A file offer can arrive just before the other device has proved its key. */
const INTRODUCTION_WAIT_MS = 5000;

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
  /** Kept apart from the peers, so that leaving and returning changes nothing. */
  readonly #rejected = new Set<string>();
  readonly #self: Self;
  readonly #role: ShareRole | null;
  readonly #recorded = new WeakSet<Item>();
  #me = '';
  #room: RoomStatus = 'connecting';
  #snapshot: Snapshot = { me: '', room: 'connecting', peers: [], items: [] };
  #publishTimer: ReturnType<typeof setTimeout> | undefined;
  #left = false;
  #wakeLock: Promise<WakeLockSentinel | null> | null = null;

  constructor(code: string, name: string, pin: string | null, role: ShareRole | null = null) {
    this.#role = role;
    this.#self = {
      name,
      identity: trustStore().then((store) => store.identity()),
      ...(role ? { sharedSecret: role.secret } : {}),
    };
    this.#signaling = new Signaling(
      code,
      {
        t: 'hello',
        secret: tabSecret(),
        name,
        instance: crypto.randomUUID(),
        ...(pin ? { pin } : {}),
      },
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
              this.#changed();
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

  /** Offers the files to each peer, who answers separately. Returns the new items. */
  sendFiles(peerIds: readonly string[], picked: readonly Picked[]): string[] {
    const entries = picked.map(({ path, file }) => ({ path: safePath(path), size: file.size }));
    return this.#reachable(peerIds).map((peer) => {
      const item = new Item(outgoing(peer), entries, () => this.#changed());
      this.#add(item);
      void sendBatch(item, picked, this.#linkTo, this.#slots);
      return item.id;
    });
  }

  /** Returns null when the text is too long and should be sent as a file. */
  sendText(peerIds: readonly string[], content: string, language: string): string[] | null {
    const { size } = new Blob([content]);
    if (size > MAX_TEXT_BYTES) return null;
    return this.#reachable(peerIds).map((peer) => {
      const item = new Item({ ...outgoing(peer), text: { language, content } }, size, () =>
        this.#changed(),
      );
      this.#add(item);
      void sendText(item, this.#linkTo);
      return item.id;
    });
  }

  /**
   * Records what a person saw when comparing the numbers on both screens.
   *
   * `code` is the number they saw. If the connection was replaced while they
   * were looking, the answer says nothing about the new one.
   */
  async setMatch(peerId: string, code: string, matches: boolean): Promise<void> {
    const peer = this.#peers.get(peerId);
    if (peer?.introduction?.code !== code) return;
    if (!matches) {
      peer.state = 'rejected';
      this.#rejected.add(peerId);
      clearTimeout(peer.retry);
      peer.link?.close();
      this.#dropLink(peer);
      for (const { id, view } of [...this.#items]) if (view.peerId === peerId) this.cancel(id);
      this.#changed();
      return;
    }
    const { key, name, pairCode } = peer.introduction;
    await this.#saveTrust(peer, { key, name, room: pairCode, autoAccept: false });
  }

  async setAutoAccept(peerId: string, autoAccept: boolean): Promise<void> {
    const peer = this.#peers.get(peerId);
    if (peer?.trusted) await this.#saveTrust(peer, { ...peer.trusted, autoAccept });
  }

  async forgetDevice(peerId: string): Promise<void> {
    const peer = this.#peers.get(peerId);
    if (!peer?.trusted) return;
    await (await trustStore()).forget(peer.trusted.key);
    peer.trusted = null;
    this.#changed();
  }

  async #saveTrust(peer: PeerEntry, device: TrustedDevice): Promise<void> {
    await (await trustStore()).save(device);
    // The link may have been replaced meanwhile, perhaps by another device.
    if (peer.introduction?.key === device.key) peer.trusted = device;
    this.#changed();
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

  /** Tells a guest that this person does not want to share with them. */
  turnAway(peerId: string): void {
    this.#peers.get(peerId)?.link?.turnAway();
  }

  photos(id: string): Promise<File[]> {
    return this.#receiver.photos(id);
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
    if (this.#role?.hostId && this.#role.hostId !== info.id) return;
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
      state: this.#rejected.has(info.id) ? 'rejected' : 'connecting',
      link: null,
      attempts: 0,
      introduction: null,
      trusted: null,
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
    if (this.#left || !peer.present || peer.state === 'rejected') return;
    if (this.#me >= peer.info.id) return;
    clearTimeout(peer.retry);
    peer.link?.close();
    peer.link = this.#newLink(peer, crypto.randomUUID(), true);
  }

  #newLink(peer: PeerEntry, id: string, initiator: boolean): PeerLink {
    const send = (data: LinkSignal) =>
      this.#signaling.send({ t: 'signal', to: peer.info.id, data });
    this.#dropLink(peer);

    const link = new PeerLink(id, initiator, this.#self, {
      send,
      onConnected: () => {
        peer.state = 'connected';
        peer.attempts = 0;
        this.#changed();
      },
      onDead: (reason) => {
        if (peer.link !== link) return;
        this.#dropLink(peer);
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
      onFileChannel: (channel) =>
        this.#receiver.receive(peer.info, channel, {
          admit: () => this.#mayReceive(peer, link),
          autoAccept: () => this.#mayAutoAccept(peer, link),
        }),
      onIntroduced: (introduction) => void this.#onIntroduced(peer, link, introduction),
      onRefused: (by) => {
        if (peer.link !== link || !this.#role) return;
        peer.refused = by;
        this.#changed();
      },
    });
    return link;
  }

  /** What was proved about a peer holds only for the link that proved it. */
  #dropLink(peer: PeerEntry): void {
    peer.link = null;
    peer.introduction = null;
    peer.trusted = null;
  }

  async #onIntroduced(peer: PeerEntry, link: PeerLink, introduction: Introduction): Promise<void> {
    const store = await trustStore();
    const known = await store.device(introduction.key);
    if (peer.link !== link) return;
    peer.introduction = introduction;
    // This name came over the checked connection, not from the server.
    peer.info = { ...peer.info, name: introduction.name };
    peer.trusted = known ?? null;
    this.#changed();
    if (known && known.name !== introduction.name) {
      await this.#saveTrust(peer, { ...known, name: introduction.name });
    }
  }

  async #mayReceive(peer: PeerEntry, link: PeerLink): Promise<boolean> {
    if (!this.#role) return true;
    // A host only gives. A guest takes only from a host that knows the secret.
    return this.#role.hostId !== null && (await this.#introduced(peer, link)) !== null;
  }

  async #introduced(peer: PeerEntry, link: PeerLink): Promise<Introduction | null> {
    const deadline = Date.now() + INTRODUCTION_WAIT_MS;
    while (peer.link === link && !peer.introduction && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return peer.link === link ? peer.introduction : null;
  }

  async #mayAutoAccept(peer: PeerEntry, link: PeerLink): Promise<boolean> {
    const introduction = await this.#introduced(peer, link);
    if (!introduction) return false;
    // Read again, because another tab may have changed it.
    const device = await (await trustStore()).device(introduction.key);
    return device?.autoAccept === true && peer.link === link;
  }

  #onSignal(from: string, signal: LinkSignal): void {
    const peer = this.#peers.get(from);
    if (!peer || peer.state === 'rejected' || typeof signal?.link !== 'string') return;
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
      const peer = this.#peers.get(peerId);
      // A guest who reloads with a wrong link must not get the rest.
      const known = !this.#role || peer?.introduction;
      if (peer?.link?.connected && known) return peer.link;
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
    for (const item of this.#items) {
      if (!item.finished || this.#recorded.has(item)) continue;
      this.#recorded.add(item);
      record(item.snapshot());
    }
    this.#publishTimer ??= setTimeout(() => {
      this.#publishTimer = undefined;
      this.#snapshot = {
        me: this.#me,
        room: this.#room,
        peers: [...this.#peers.values()].map(({ info, state, introduction, trusted, refused }) => ({
          id: info.id,
          instance: info.instance,
          name: info.name,
          state,
          ...(introduction ? { code: introduction.code } : {}),
          ...(trusted ? { trusted: { key: trusted.key, autoAccept: trusted.autoAccept } } : {}),
          ...(refused ? { refused } : {}),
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
