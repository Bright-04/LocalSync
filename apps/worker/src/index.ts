import { DurableObject } from 'cloudflare:workers';
import {
  CloseCode,
  createCode,
  isPairCode,
  isPin,
  MAX_PEERS,
  type PeerInfo,
  parseClientMessage,
  parseCode,
  type ServerMessage,
} from '@localsync/protocol';

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ROOM_LIMIT: RateLimit;
}

/** How long a code keeps working while nobody is in the room. */
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

/** With the shortest PIN, trying every combination would take over 16 hours. */
const MAX_WRONG_PINS = 10;
const PIN_LOCK_MS = 60 * 1000;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    const { success } = await env.ROOM_LIMIT.limit({ key: ip });
    if (!success) return new Response('Too many requests', { status: 429 });

    // Answers only when the page's server can reach this Worker.
    if (pathname === '/api/health') return new Response('ok');

    if (pathname === '/api/rooms' && request.method === 'POST') {
      const body = await request.text();
      const pin = body === '' ? null : body;
      if (pin !== null && !isPin(pin)) return new Response('Bad PIN', { status: 400 });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = createCode();
        if (await env.ROOMS.getByName(code).open(pin)) {
          return Response.json({ code }, { headers: { 'Cache-Control': 'no-store' } });
        }
      }
      return new Response('No free room code', { status: 503 });
    }

    const code = parseCode(/^\/api\/rooms\/([^/]+)\/socket$/.exec(pathname)?.[1] ?? '');
    if (code) {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected a WebSocket', { status: 426 });
      }
      const room = env.ROOMS.getByName(code);
      if (isPairCode(code)) await room.open(null);
      return room.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

/**
 * One room. Relays connection setup between its members.
 *
 * Uses the hibernation API, so an idle room costs nothing. Members live in
 * socket attachments because fields do not survive hibernation.
 */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** Claims this code. False when the room is already in use. */
  async open(pin: string | null): Promise<boolean> {
    if (await this.ctx.storage.get('open')) return false;
    await this.ctx.storage.put('open', true);
    if (pin) await this.ctx.storage.put('pin', pin);
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
    return true;
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();

    // Browsers hide the HTTP status of a failed upgrade, so refusals are
    // reported as close codes on an accepted socket.
    const refusal = !(await this.ctx.storage.get('open'))
      ? CloseCode.RoomNotFound
      : this.ctx.getWebSockets().length >= MAX_PEERS * 2
        ? CloseCode.RoomFull
        : null;

    if (refusal) {
      server.accept();
      server.close(refusal);
    } else {
      this.ctx.acceptWebSocket(server);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const message = typeof raw === 'string' ? parseClientMessage(raw) : null;
    const self = memberOf(socket);

    if (message?.t === 'hello' && !self) {
      const refusal = await this.#checkPin(message.pin);
      if (refusal) {
        socket.close(refusal);
        return;
      }
      const id = await this.#deriveId(message.secret);
      const members = this.#members();

      const previous = members.find(([, peer]) => peer.id === id);
      if (previous) {
        // Same browser tab reconnecting before its old socket timed out.
        previous[0].serializeAttachment(null);
        previous[0].close(CloseCode.Replaced);
      } else if (members.length >= MAX_PEERS) {
        socket.close(CloseCode.RoomFull);
        return;
      }

      const peer: PeerInfo = { id, name: message.name, instance: message.instance };
      socket.serializeAttachment(peer);
      const others = members.filter(([, other]) => other.id !== id);
      send(socket, { t: 'welcome', id, peers: others.map(([, other]) => other) });
      for (const [other] of others) send(other, { t: 'joined', peer });
      return;
    }

    if (message?.t === 'signal' && self) {
      const target = this.#members().find(([, peer]) => peer.id === message.to);
      if (target) send(target[0], { t: 'signal', from: self.id, data: message.data });
      return;
    }

    socket.close(CloseCode.BadMessage);
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.#leave(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.#leave(socket);
  }

  override async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length === 0) await this.ctx.storage.deleteAll();
  }

  /** Returns the close code to refuse with, or null to let the device in. */
  async #checkPin(given: string | undefined): Promise<number | null> {
    const pin = await this.ctx.storage.get<string>('pin');
    if (!pin) return null;
    if (given === undefined) return CloseCode.PinNeeded;

    const now = Date.now();
    const wrong = await this.ctx.storage.get<{ count: number; since: number }>('wrongPins');
    const recent = wrong && now - wrong.since < PIN_LOCK_MS ? wrong : { count: 0, since: now };
    if (recent.count >= MAX_WRONG_PINS) return CloseCode.PinLocked;
    if (given === pin) return null;
    await this.ctx.storage.put('wrongPins', { ...recent, count: recent.count + 1 });
    return CloseCode.PinWrong;
  }

  async #leave(socket: WebSocket): Promise<void> {
    const self = memberOf(socket);
    socket.serializeAttachment(null);
    if (self) {
      for (const [other] of this.#members()) send(other, { t: 'left', id: self.id });
    }
    if (this.ctx.getWebSockets().every((other) => other === socket)) {
      await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
    }
  }

  #members(): [WebSocket, PeerInfo][] {
    return this.ctx.getWebSockets().flatMap((socket) => {
      const peer = memberOf(socket);
      return peer ? [[socket, peer] as [WebSocket, PeerInfo]] : [];
    });
  }

  /** Salted with the room, so ids cannot link one browser across rooms. */
  async #deriveId(secret: string): Promise<string> {
    const input = new TextEncoder().encode(`${this.ctx.id.toString()}|${secret}`);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
    return Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
}

function memberOf(socket: WebSocket): PeerInfo | null {
  return socket.deserializeAttachment() as PeerInfo | null;
}

function send(socket: WebSocket, message: ServerMessage): void {
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // The socket is closing; its close event does the cleanup.
  }
}
