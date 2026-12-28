import { type Channel, type Payload, TransferError } from '../src/index.ts';

export type Tamper = (
  data: string | Uint8Array<ArrayBuffer>,
  n: number,
) => typeof data | 'drop-connection';

/** Two ends of an in-memory channel that delivers asynchronously and copies data. */
export function channelPair(tamper: Tamper = (data) => data): [Channel, Channel] {
  const closed = new Set<Channel>();
  const make = (peer: () => Channel, change: Tamper, count = 0): Channel => ({
    onmessage: null,
    onclose: null,
    send(data) {
      if (closed.has(this)) throw new TransferError('closed', 'The connection was lost.');
      const out = change(data, count++);
      if (out === 'drop-connection') {
        this.close();
        return;
      }
      const copy: Payload = typeof out === 'string' ? out : out.slice().buffer;
      setTimeout(() => peer().onmessage?.(copy), 0);
    },
    async drained() {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (closed.has(this)) throw new TransferError('closed', 'The connection was lost.');
    },
    close() {
      if (closed.has(this)) return;
      closed.add(this);
      // As in a browser, the other end learns this after earlier messages.
      setTimeout(() => {
        closed.add(peer());
        this.onclose?.();
        peer().onclose?.();
      }, 0);
    },
  });
  const a: Channel = make(() => b, tamper);
  const b: Channel = make(
    () => a,
    (data) => data,
  );
  return [a, b];
}
