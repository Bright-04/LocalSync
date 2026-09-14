import { describe, expect, it } from 'vitest';
import {
  type Channel,
  encode,
  Inbox,
  type Offer,
  type Payload,
  readOffer,
  receiveFile,
  type Sink,
  sendFile,
  TransferError,
  WINDOW_BLOCKS,
} from '../src/index.ts';

const BLOCK = 128 * 1024;

type Tamper = (
  data: string | Uint8Array<ArrayBuffer>,
  n: number,
) => typeof data | 'drop-connection';

/** Two ends of an in-memory channel that delivers asynchronously and copies data. */
function channelPair(tamper: Tamper = (data) => data): [Channel, Channel] {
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

class MemorySink implements Sink {
  readonly bytes: Uint8Array;
  finished = 0;
  writes = 0;
  constructor(size: number) {
    this.bytes = new Uint8Array(size);
  }
  async write(position: number, data: Uint8Array): Promise<void> {
    this.writes += 1;
    this.bytes.set(data, position);
  }
  async finish(): Promise<void> {
    this.finished += 1;
  }
}

function randomFile(size: number, name = 'photo.jpg'): File {
  const bytes = new Uint8Array(size);
  for (let at = 0; at < size; at += 65536) {
    crypto.getRandomValues(bytes.subarray(at, Math.min(at + 65536, size)));
  }
  return new File([bytes], name);
}

async function attempt(
  file: File,
  sink: MemorySink,
  options: { fromBlock?: number; tamper?: Tamper; onStored?: (n: number) => void } = {},
) {
  const [a, b] = channelPair(options.tamper);
  const progress: number[] = [];
  let offer: Offer | undefined;
  const receiving = (async () => {
    const inbox = new Inbox(b);
    offer = await readOffer(inbox);
    await receiveFile(inbox, offer, sink, {
      fromBlock: options.fromBlock ?? 0,
      ...(options.onStored ? { onStored: options.onStored } : {}),
    });
  })();
  const [sent, received] = await Promise.allSettled([
    sendFile(a, file, { id: 't1', blockSize: BLOCK, onProgress: (n) => progress.push(n) }),
    receiving,
  ]);
  return { sent, received, progress, offer };
}

describe('transfer', () => {
  it.each([0, 1, BLOCK - 1, BLOCK, BLOCK + 1, BLOCK * (WINDOW_BLOCKS * 2) + 17])(
    'delivers %i bytes intact',
    async (size) => {
      const file = randomFile(size);
      const sink = new MemorySink(size);
      const { sent, received, progress } = await attempt(file, sink);

      expect(sent).toEqual({ status: 'fulfilled', value: 'done' });
      expect(received.status).toBe('fulfilled');
      expect(Buffer.from(sink.bytes).equals(Buffer.from(await file.arrayBuffer()))).toBe(true);
      expect(sink.finished).toBe(1);
      expect(progress.at(-1)).toBe(size);
    },
  );

  it.each([1, 5, 12, 23, 31])('resumes after the connection drops at message %i', async (at) => {
    const file = randomFile(BLOCK * 12 + 5);
    const sink = new MemorySink(file.size);
    let stored = 0;
    const onStored = (n: number) => {
      stored = n;
    };

    const first = await attempt(file, sink, {
      onStored,
      tamper: (data, n) => (n === at ? 'drop-connection' : data),
    });
    expect(first.sent).toMatchObject({ status: 'rejected', reason: { code: 'closed' } });

    const second = await attempt(file, sink, { fromBlock: stored, onStored });
    expect(second.sent).toMatchObject({ value: 'done' });
    expect(sink.writes).toBe(13);
    expect(Buffer.from(sink.bytes).equals(Buffer.from(await file.arrayBuffer()))).toBe(true);
  });

  it('confirms again when only the final message was lost', async () => {
    const file = randomFile(BLOCK * 2);
    const sink = new MemorySink(file.size);
    const { sent } = await attempt(file, sink, { fromBlock: 2 });
    expect(sent).toMatchObject({ value: 'done' });
    expect(sink.writes).toBe(0);
  });

  it('never stores a damaged block', async () => {
    const file = randomFile(BLOCK * 3);
    const sink = new MemorySink(file.size);
    const { sent, received } = await attempt(file, sink, {
      tamper: (data, n) => {
        if (typeof data === 'string' || n < 6) return data;
        const copy = data.slice();
        copy[10] = (copy[10] ?? 0) ^ 1;
        return copy;
      },
    });
    expect(received).toMatchObject({ reason: { code: 'corrupt' } });
    expect(sent.status).toBe('rejected');
    expect(sink.finished).toBe(0);
  });

  it('refuses blocks out of order', async () => {
    const file = randomFile(BLOCK * 3);
    const { received } = await attempt(file, new MemorySink(file.size), {
      tamper: (data) => (typeof data === 'string' ? data.replace('"index":1', '"index":2') : data),
    });
    expect(received).toMatchObject({ reason: { code: 'protocol' } });
  });

  it('reports a decline', async () => {
    const [a, b] = channelPair();
    const inbox = new Inbox(b);
    const sending = sendFile(a, randomFile(10), { id: 't1' });
    await readOffer(inbox);
    b.send(encode({ type: 'decline' }));
    expect(await sending).toBe('declined');
  });

  it('cancels both sides', async () => {
    const [a, b] = channelPair();
    const abort = new AbortController();
    const file = randomFile(BLOCK * 40);
    const receiving = (async () => {
      const inbox = new Inbox(b);
      const offer = await readOffer(inbox);
      await receiveFile(inbox, offer, new MemorySink(file.size), { fromBlock: 0 });
    })();
    const sending = sendFile(a, file, {
      id: 't1',
      blockSize: BLOCK,
      signal: abort.signal,
      onProgress: (n) => n > BLOCK * 3 && abort.abort(),
    });
    const [sent, received] = await Promise.allSettled([sending, receiving]);
    expect(sent).toMatchObject({ reason: { code: 'cancelled' } });
    expect(received).toMatchObject({ reason: { code: 'cancelled' } });
  });

  it('waits for a slow receiver instead of flooding it', async () => {
    const [a, b] = channelPair();
    let headers = 0;
    const inbox = new Inbox(b);
    const deliver = b.onmessage;
    b.onmessage = (data) => {
      if (typeof data === 'string' && data.includes('"block"')) headers += 1;
      deliver?.(data);
    };
    const abort = new AbortController();
    const sending = sendFile(a, randomFile(BLOCK * 30), {
      id: 't1',
      blockSize: BLOCK,
      signal: abort.signal,
    }).catch(() => undefined);
    await readOffer(inbox);
    inbox.maxBytes = Number.POSITIVE_INFINITY;
    b.send(encode({ type: 'accept', fromBlock: 0 }));
    await expect.poll(() => headers, { timeout: 4000 }).toBe(WINDOW_BLOCKS);
    // Nothing is acknowledged, so waiting longer must not release more.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(headers).toBe(WINDOW_BLOCKS);
    abort.abort();
    await sending;
  });

  it('drops a sender that ignores flow control', async () => {
    const [a, b] = channelPair();
    const inbox = new Inbox(b);
    for (let i = 0; i < 3; i += 1) a.send(new Uint8Array(40 * 1024));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await inbox.next();
    await expect(inbox.next()).rejects.toMatchObject({ code: 'protocol' });
  });
});
