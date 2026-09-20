import { type Channel, Inbox, type Payload, TransferError } from '@localsync/protocol';
import { type Identity, type Introduction, introduce } from '@localsync/protocol/identity';

/**
 * STUN only reveals a device's own public address, which helps on networks
 * that block local name lookup. There is no TURN relay, so file data never
 * passes through a server.
 */
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

const CONNECT_TIMEOUT_MS = 15_000;
const DISCONNECT_GRACE_MS = 6_000;
const BUFFER_HIGH = 4 * 1024 * 1024;
const BUFFER_LOW = 1024 * 1024;
const FILE_CHANNEL = 'file';
const LINK_CHANNEL = 'link';
/** Sent on the link channel after the introduction. */
const TURNED_AWAY = 'turned-away';

export type LinkSignal =
  | { link: string; kind: 'offer' | 'answer'; sdp: string }
  | { link: string; kind: 'candidate'; candidate: RTCIceCandidateInit }
  | { link: string; kind: 'dead' };

export interface LinkHandlers {
  send: (signal: LinkSignal) => void;
  onConnected: () => void;
  /** Called at most once. The link is closed and must be replaced. */
  onDead: (reason: 'timeout' | 'lost') => void;
  onFileChannel: (channel: Channel) => void;
  /** The other device proved which key it holds. Missing on pages that cannot. */
  onIntroduced: (introduction: Introduction) => void;
  /** `proof`: it does not know the shared secret. `person`: someone there said no. */
  onRefused: (by: 'proof' | 'person') => void;
}

export interface Self {
  identity: Promise<Identity>;
  name: string;
  /** From a share link. */
  sharedSecret?: string;
}

/**
 * One WebRTC connection attempt to one peer.
 *
 * A link is never repaired. When it dies, the initiator makes a new one with a
 * new id, and signals that carry an old id are ignored.
 */
export class PeerLink {
  connected = false;
  readonly #pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  readonly #handlers: LinkHandlers;
  #candidates: RTCIceCandidateInit[] | null = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closed = false;
  /** Set once the other device is known. */
  #greeted: Channel | null = null;

  constructor(
    readonly id: string,
    initiator: boolean,
    self: Self,
    handlers: LinkHandlers,
  ) {
    this.#handlers = handlers;
    const pc = this.#pc;
    this.#timer = setTimeout(() => this.#die('timeout'), CONNECT_TIMEOUT_MS);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) handlers.send({ link: id, kind: 'candidate', candidate: candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => this.#onState();
    pc.ondatachannel = ({ channel }) => {
      if (channel.label === FILE_CHANNEL) handlers.onFileChannel(rtcChannel(channel));
      else if (channel.label === LINK_CHANNEL) this.#introduce(channel, false, self);
    };

    if (initiator) {
      // Creating any channel puts the data section in the offer. Later file
      // channels then need no further negotiation.
      const channel = pc.createDataChannel(LINK_CHANNEL);
      channel.addEventListener('open', () => this.#introduce(channel, true, self), { once: true });
      void this.#guard(async () => {
        await pc.setLocalDescription();
        this.#sendDescription('offer');
      });
    }
  }

  async handle(signal: LinkSignal): Promise<void> {
    await this.#guard(async () => {
      if (signal.kind === 'candidate') {
        if (this.#candidates) this.#candidates.push(signal.candidate);
        else await this.#pc.addIceCandidate(signal.candidate);
      } else if (signal.kind === 'offer' || signal.kind === 'answer') {
        await this.#pc.setRemoteDescription({ type: signal.kind, sdp: signal.sdp });
        const queued = this.#candidates ?? [];
        this.#candidates = null;
        if (signal.kind === 'offer') {
          await this.#pc.setLocalDescription();
          this.#sendDescription('answer');
        }
        for (const candidate of queued) await this.#pc.addIceCandidate(candidate);
      } else if (signal.kind === 'dead') {
        this.#die('lost');
      }
    });
  }

  async openFileChannel(): Promise<Channel> {
    if (this.#closed || !this.connected) throw lost();
    const dc = this.#pc.createDataChannel(FILE_CHANNEL);
    if (dc.readyState !== 'open') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(lost()), CONNECT_TIMEOUT_MS);
        const settle = (action: () => void) => () => {
          clearTimeout(timer);
          action();
        };
        dc.addEventListener('open', settle(resolve), { once: true });
        dc.addEventListener(
          'close',
          settle(() => reject(lost())),
          { once: true },
        );
      });
    }
    return rtcChannel(dc);
  }

  /** Tells the other person that the answer is no. */
  turnAway(): void {
    try {
      this.#greeted?.send(TURNED_AWAY);
    } catch {
      // Already gone.
    }
  }

  close(): void {
    this.#closed = true;
    this.connected = false;
    clearTimeout(this.#timer);
    this.#pc.close();
  }

  #onState(): void {
    if (this.#closed) return;
    const state = this.#pc.connectionState;
    if (state === 'connected') {
      clearTimeout(this.#timer);
      if (!this.connected) {
        this.connected = true;
        this.#handlers.onConnected();
      }
    } else if (state === 'disconnected') {
      // Often recovers by itself, for example when a phone changes channel.
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#die('lost'), DISCONNECT_GRACE_MS);
    } else if (state === 'failed' || state === 'closed') {
      this.#die(this.connected ? 'lost' : 'timeout');
    }
  }

  #introduce(dc: RTCDataChannel, initiator: boolean, self: Self): void {
    // Created before the first await, so no message can arrive unheard.
    const inbox = new Inbox(rtcChannel(dc));
    void (async () => {
      const introduction = await introduce(inbox, await self.identity, {
        initiator,
        name: self.name,
        localFingerprint: fingerprintOf(this.#pc.localDescription),
        remoteFingerprint: fingerprintOf(this.#pc.remoteDescription),
        ...(self.sharedSecret ? { sharedSecret: self.sharedSecret } : {}),
      });
      if (this.#closed) return;
      this.#greeted = inbox.channel;
      this.#handlers.onIntroduced(introduction);
      if ((await inbox.next()) === TURNED_AWAY) this.#handlers.onRefused('person');
    })().catch((error) => {
      // After the greeting, the only possible failure is a lost connection.
      if (this.#closed || this.#greeted) return;
      console.warn('Could not identify the other device', error);
      if (error instanceof TransferError && error.code === 'protocol') {
        this.#handlers.onRefused('proof');
      }
    });
  }

  #sendDescription(kind: 'offer' | 'answer'): void {
    const sdp = this.#pc.localDescription?.sdp;
    if (sdp && !this.#closed) this.#handlers.send({ link: this.id, kind, sdp });
  }

  #die(reason: 'timeout' | 'lost'): void {
    if (this.#closed) return;
    this.close();
    this.#handlers.onDead(reason);
  }

  async #guard(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (this.#closed) return;
      console.warn('Connection setup failed', error);
      this.#die('lost');
    }
  }
}

/** The certificate that the browser itself checks during the handshake. */
function fingerprintOf(description: RTCSessionDescription | null): string {
  const lines = description?.sdp.match(/^a=fingerprint:.+$/gm) ?? [];
  const [fingerprint, ...others] = new Set(lines.map((line) => line.trim().toLowerCase()));
  // More than one would leave open which certificate is really in use.
  if (!fingerprint || others.length > 0) throw new Error('Unclear certificate fingerprint.');
  return fingerprint;
}

function rtcChannel(dc: RTCDataChannel): Channel {
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = BUFFER_LOW;

  const channel: Channel = {
    onmessage: null,
    onclose: null,
    send(data) {
      if (dc.readyState !== 'open') throw lost();
      // Two calls because the DOM overloads do not accept a union.
      if (typeof data === 'string') dc.send(data);
      else dc.send(data);
    },
    drained() {
      if (dc.readyState !== 'open') return Promise.reject(lost());
      if (dc.bufferedAmount <= BUFFER_HIGH) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const done = () => {
          dc.removeEventListener('bufferedamountlow', done);
          dc.removeEventListener('close', done);
          if (dc.readyState === 'open') resolve();
          else reject(lost());
        };
        dc.addEventListener('bufferedamountlow', done);
        dc.addEventListener('close', done);
      });
    },
    close: () => dc.close(),
  };
  dc.onmessage = (event: MessageEvent<Payload>) => channel.onmessage?.(event.data);
  dc.onclose = () => channel.onclose?.();
  return channel;
}

function lost(): TransferError {
  return new TransferError('closed', 'The connection was lost.');
}
