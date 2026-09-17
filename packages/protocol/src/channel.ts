import { TransferError } from './errors.ts';
import { type ControlMessage, decode, encode } from './messages.ts';

export type Payload = string | ArrayBuffer;

/** A reliable, ordered message pipe. In the browser this is an RTCDataChannel. */
export interface Channel {
  /** Throws a `closed` TransferError when the channel is not open. */
  send(data: string | Uint8Array<ArrayBuffer>): void;
  /** Resolves when the outgoing buffer has room. Rejects if the channel closes. */
  drained(): Promise<void>;
  close(): void;
  onmessage: ((data: Payload) => void) | null;
  onclose: (() => void) | null;
}

/**
 * Turns channel callbacks into awaitable reads.
 *
 * Create it in the same tick the channel appears, or early messages are lost.
 */
export class Inbox {
  readonly #queue: Payload[] = [];
  /** Raise this once the block size is known; it bounds what a peer can queue. */
  maxBytes = 64 * 1024;
  #queuedBytes = 0;
  #failure: Error | null = null;
  #wakes: (() => void)[] = [];
  #detach: (() => void)[] = [];

  constructor(
    readonly channel: Channel,
    signal?: AbortSignal,
  ) {
    channel.onmessage = (data) => {
      if (this.#failure) return;
      this.#queuedBytes += sizeOf(data);
      if (this.#queuedBytes > this.maxBytes) {
        this.#fail(new TransferError('protocol', 'The other device ignored flow control.'));
        channel.close();
        return;
      }
      this.#queue.push(data);
      this.#notify();
    };
    channel.onclose = () => {
      this.#fail(new TransferError('closed', 'The connection was lost.'));
      // One signal can serve thousands of channels and must not keep them alive.
      for (const detach of this.#detach) detach();
      this.#detach = [];
    };

    if (signal) this.cancelOn(signal);
  }

  /** Tells the other side and closes the channel when the signal aborts. */
  cancelOn(signal: AbortSignal): void {
    const abort = () => {
      this.#queue.length = 0;
      this.#fail(new TransferError('cancelled', 'Cancelled.'));
      try {
        this.channel.send(encode({ type: 'cancel', reason: '' }));
      } catch {
        // Already closed, so the other side knows.
      }
      this.channel.close();
    };
    if (signal.aborted) abort();
    else {
      signal.addEventListener('abort', abort, { once: true });
      this.#detach.push(() => signal.removeEventListener('abort', abort));
    }
  }

  get hasMessage(): boolean {
    return this.#queue.length > 0;
  }

  async next(): Promise<Payload> {
    for (;;) {
      const item = this.#queue.shift();
      if (item !== undefined) {
        this.#queuedBytes -= sizeOf(item);
        return item;
      }
      if (this.#failure) throw this.#failure;
      await this.arrival();
    }
  }

  /** Resolves when `next` would settle at once. Reads nothing. */
  async arrival(): Promise<void> {
    if (this.#queue.length > 0 || this.#failure) return;
    await new Promise<void>((resolve) => {
      this.#wakes.push(resolve);
    });
  }

  async control(): Promise<ControlMessage> {
    const data = await this.next();
    if (typeof data !== 'string') {
      throw new TransferError('protocol', 'Protocol error: expected a control message.');
    }
    const message = decode(data);
    Inbox.throwIfCancelled(message);
    return message;
  }

  /**
   * Finds the real cause of a failure. The other side closes right after it
   * cancels, so a failed send can hide a cancel that is still in the queue.
   */
  explain(error: Error): Error {
    if (error instanceof TransferError && error.code === 'closed') {
      for (const item of this.#queue) {
        if (typeof item !== 'string') continue;
        try {
          Inbox.throwIfCancelled(decode(item));
        } catch (cause) {
          return cause as Error;
        }
      }
    }
    return error;
  }

  static throwIfCancelled(message: ControlMessage): void {
    if (message.type === 'cancel') {
      throw new TransferError('cancelled', message.reason || 'Cancelled by the other device.');
    }
  }

  #fail(error: Error): void {
    this.#failure ??= error;
    this.#notify();
  }

  #notify(): void {
    const wakes = this.#wakes;
    this.#wakes = [];
    for (const wake of wakes) wake();
  }
}

function sizeOf(data: Payload): number {
  return typeof data === 'string' ? data.length : data.byteLength;
}
