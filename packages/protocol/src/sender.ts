import { type Channel, Inbox } from './channel.ts';
import { TransferError } from './errors.ts';
import {
  BLOCK_SIZE,
  blockCount,
  bytesInBlocks,
  encode,
  FRAME_SIZE,
  PROTOCOL_VERSION,
  sha256Hex,
  WINDOW_BLOCKS,
} from './messages.ts';

/** The parts of a browser `File` the sender needs. */
export interface FileSource {
  readonly size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export interface SendOptions {
  id: string;
  /** Position in the batch. Leave out for text. */
  index?: number;
  /** Marks the content as text to show rather than a file to save. */
  text?: { language: string };
  blockSize?: number;
  signal?: AbortSignal;
  /** Bytes the receiver has verified and stored, not merely bytes sent. */
  onProgress?: (bytes: number) => void;
}

/**
 * Offers a file on a fresh channel and sends it.
 *
 * Calling this again with the same `id` on a new channel resumes: the receiver
 * answers with the first block it does not have.
 */
export async function sendFile(
  channel: Channel,
  file: FileSource,
  options: SendOptions,
): Promise<'done' | 'declined'> {
  const { signal, onProgress } = options;
  const blockSize = options.blockSize ?? BLOCK_SIZE;
  const total = blockCount(file.size, blockSize);
  const inbox = new Inbox(channel, signal);

  try {
    channel.send(
      encode({
        type: 'offer',
        version: PROTOCOL_VERSION,
        id: options.id,
        index: options.index ?? 0,
        size: file.size,
        blockSize,
        kind: options.text ? 'text' : 'file',
        language: options.text?.language ?? '',
      }),
    );

    const reply = await inbox.control();
    if (reply.type === 'decline') return 'declined';
    if (reply.type !== 'accept' || reply.fromBlock > total) throw unexpected();

    let stored = reply.fromBlock;
    let sent = stored;
    onProgress?.(bytesInBlocks(stored, file.size, blockSize));

    for (;;) {
      // Read replies when some are waiting, when the window is full, or when
      // everything is sent and only the final confirmation is missing.
      while (inbox.hasMessage || sent - stored >= WINDOW_BLOCKS || sent === total) {
        const message = await inbox.control();
        if (message.type === 'done' && stored === total) return 'done';
        if (message.type !== 'ack' || message.index !== stored || stored >= sent) {
          throw unexpected();
        }
        stored += 1;
        onProgress?.(bytesInBlocks(stored, file.size, blockSize));
      }

      const start = sent * blockSize;
      const data = new Uint8Array(await file.slice(start, start + blockSize).arrayBuffer());
      if (data.length !== bytesInBlocks(sent + 1, file.size, blockSize) - start) {
        throw new Error('The file changed while it was being sent.');
      }
      channel.send(encode({ type: 'block', index: sent, sha256: await sha256Hex(data) }));
      for (let at = 0; at < data.length; at += FRAME_SIZE) {
        await channel.drained();
        channel.send(data.subarray(at, at + FRAME_SIZE));
      }
      sent += 1;
    }
  } catch (error) {
    throw reportFailure(inbox, error, signal);
  } finally {
    channel.close();
  }
}

/** Tells the other side why we stopped, and normalises the error. */
export function reportFailure(inbox: Inbox, error: unknown, signal?: AbortSignal): Error {
  // An abort closes the channel, so whatever failed next is only a symptom.
  if (signal?.aborted) return new TransferError('cancelled', 'Cancelled.');

  const failure = inbox.explain(error instanceof Error ? error : new Error(String(error)));
  if (!(failure instanceof TransferError && failure.code === 'closed')) {
    try {
      inbox.channel.send(encode({ type: 'cancel', reason: failure.message.slice(0, 200) }));
    } catch {
      // The channel is gone; there is nobody to tell.
    }
  }
  return failure;
}

function unexpected(): TransferError {
  return new TransferError('protocol', 'Protocol error: unexpected reply.');
}
