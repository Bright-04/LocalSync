import { DurableObject } from 'cloudflare:workers';
import {
  CloseCode,
  createCode,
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

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    const { success } = await env.ROOM_LIMIT.limit({ key: ip });
    if (!success) return new Response('Too many requests', { status: 429 });

    // Answers only when the page's server can reach this Worker.
    if (pathname === '/api/health') return new Response('ok');

    if (pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = createCode();
        if (await env.ROOMS.getByName(code).open()) {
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
      return env.ROOMS.getByName(code).fetch(request);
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
  async open(): Promise<boolean> {
    if (await this.ctx.storage.get('open')) return false;
    await this.ctx.storage.put('open', true);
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
