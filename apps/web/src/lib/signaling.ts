import { type ClientMessage, CloseCode, type ServerMessage } from '@localsync/protocol';

export type RoomStatus =
  | 'connecting'
  | 'open'
  | 'not-found'
  | 'full'
  | 'replaced'
  | 'pin-needed'
  | 'pin-wrong'
  | 'pin-locked';

export interface SignalingHandlers {
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: RoomStatus) => void;
}

const PING_MS = 25_000;
const MAX_BACKOFF_MS = 15_000;

const FINAL: Record<number, RoomStatus> = {
  [CloseCode.RoomNotFound]: 'not-found',
  [CloseCode.RoomFull]: 'full',
  [CloseCode.Replaced]: 'replaced',
  [CloseCode.PinNeeded]: 'pin-needed',
  [CloseCode.PinWrong]: 'pin-wrong',
  [CloseCode.PinLocked]: 'pin-locked',
};

/** Keeps one WebSocket to the room alive, reconnecting until told otherwise. */
export class Signaling {
  readonly #url: string;
  readonly #hello: ClientMessage;
  readonly #handlers: SignalingHandlers;
  #socket: WebSocket | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #ping: ReturnType<typeof setInterval> | undefined;
  #attempts = 0;
  #stopped = false;

  constructor(code: string, hello: ClientMessage, handlers: SignalingHandlers) {
    this.#url = `${location.origin.replace(/^http/, 'ws')}/api/rooms/${code}/socket`;
    this.#hello = hello;
    this.#handlers = handlers;
    this.#connect();
  }

  send(message: ClientMessage): void {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retry);
    clearInterval(this.#ping);
    this.#socket?.close();
  }

  #connect(): void {
    const socket = new WebSocket(this.#url);
    this.#socket = socket;

    socket.onopen = () => {
      socket.send(JSON.stringify(this.#hello));
      clearInterval(this.#ping);
      this.#ping = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping');
      }, PING_MS);
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      if (this.#stopped || event.data === 'pong') return;
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.t === 'welcome') {
        this.#attempts = 0;
        this.#handlers.onStatus('open');
      }
      this.#handlers.onMessage(message);
    };

    socket.onclose = (event) => {
      clearInterval(this.#ping);
      if (this.#stopped) return;

      const final = FINAL[event.code];
      if (final) {
        this.#stopped = true;
        this.#handlers.onStatus(final);
        return;
      }

      this.#handlers.onStatus('connecting');
      const delay = Math.min(500 * 2 ** this.#attempts, MAX_BACKOFF_MS);
      this.#attempts += 1;
      this.#retry = setTimeout(() => this.#connect(), delay * (0.75 + Math.random() / 2));
    };
  }
}
