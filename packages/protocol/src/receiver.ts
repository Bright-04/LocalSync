import { Inbox } from './channel.ts';
import { TransferError } from './errors.ts';
import {
  type BatchHead,
  blockCount,
  decode,
  encode,
  type Offer,
  sha256Hex,
  WINDOW_BLOCKS,
} from './messages.ts';
import { reportFailure } from './sender.ts';

/** Where verified blocks go. */
export interface Sink {
  write(position: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Called once every block is stored. Must tolerate being called again. */
  finish(): Promise<void>;
}

export interface ReceiveOptions {
  /** First block still missing. Zero for a new transfer. */
  fromBlock: number;
  signal?: AbortSignal;
  /** The number of blocks verified and stored so far. Keep it to resume. */
  onStored?: (blocks: number) => void;
}

/** Reads the first message of a channel, which says what the channel is for. */
export async function readOpening(inbox: Inbox): Promise<Offer | BatchHead> {
  const message = await inbox.control();
  if (message.type !== 'offer' && message.type !== 'batch') {
    throw new TransferError('protocol', 'Protocol error: expected an offer.');
  }
  return message;
}

/** Accepts an offer and stores its blocks. A block is acknowledged only once written. */
export async function receiveFile(
  inbox: Inbox,
  offer: Offer,
  sink: Sink,
  options: ReceiveOptions,
): Promise<void> {
  const { channel } = inbox;
  const { size, blockSize } = offer;
  const total = blockCount(size, blockSize);

  // The window, plus room for the block headers that travel with it.
  inbox.maxBytes = (WINDOW_BLOCKS + 1) * blockSize + 64 * 1024;

  try {
    channel.send(encode({ type: 'accept', fromBlock: options.fromBlock }));

    for (let index = options.fromBlock; index < total; index += 1) {
      const header = await inbox.control();
      if (header.type !== 'block' || header.index !== index) {
        throw new TransferError('protocol', `Protocol error: expected block ${index}.`);
      }

      const start = index * blockSize;
      const block = new Uint8Array(Math.min(blockSize, size - start));
      for (let filled = 0; filled < block.length; ) {
        const frame = await inbox.next();
        if (typeof frame === 'string') {
          Inbox.throwIfCancelled(decode(frame));
          throw new TransferError('protocol', 'Protocol error: block ended early.');
        }
        if (frame.byteLength === 0 || filled + frame.byteLength > block.length) {
          throw new TransferError('protocol', 'Protocol error: wrong block length.');
        }
        block.set(new Uint8Array(frame), filled);
        filled += frame.byteLength;
      }

      if ((await sha256Hex(block)) !== header.sha256) {
        throw new TransferError('corrupt', `Block ${index} arrived damaged.`);
      }

      await sink.write(start, block);
      options.onStored?.(index + 1);
      channel.send(encode({ type: 'ack', index }));
    }

    await sink.finish();
    channel.send(encode({ type: 'done' }));
    // The sender closes the channel once it has read `done`.
  } catch (error) {
    const failure = reportFailure(inbox, error, options.signal);
    channel.close();
    throw failure;
  }
}
