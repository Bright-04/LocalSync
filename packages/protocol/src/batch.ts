import type { Channel, Inbox } from './channel.ts';
import { TransferError } from './errors.ts';
import {
  type BatchEntry,
  type BatchHead,
  encode,
  MAX_BATCH_FILES,
  MAX_CONTROL_LENGTH,
  PROTOCOL_VERSION,
  type Range,
} from './messages.ts';

/** Leaves room for one more entry and the text around the list. */
const LIST_LENGTH = MAX_CONTROL_LENGTH - 4096;
const RANGES_PER_MESSAGE = 500;

export interface Choice {
  /** Ascending positions in the offered list. Never empty. */
  indices: number[];
  /** False when the receiver has nothing yet, for example after a page reload. */
  resumed: boolean;
}

/**
 * Asks the other person which files they want. Null means none.
 *
 * Asking again with the same id on a new channel is safe: a receiver that has
 * already answered repeats its answer without asking the person.
 */
export async function offerBatch(
  inbox: Inbox,
  id: string,
  entries: readonly BatchEntry[],
): Promise<Choice | null> {
  const { channel } = inbox;
  channel.send(encode({ type: 'batch', version: PROTOCOL_VERSION, id, files: entries.length }));

  let list: BatchEntry[] = [];
  let length = 0;
  const flush = async () => {
    if (list.length === 0) return;
    await channel.drained();
    channel.send(encode({ type: 'entries', entries: list }));
    list = [];
    length = 0;
  };
  for (const { path, size } of entries) {
    const entry = { path, size };
    list.push(entry);
    length += JSON.stringify(entry).length + 1;
    if (length > LIST_LENGTH) await flush();
  }
  await flush();

  inbox.maxBytes = 1024 * 1024;
  const indices: number[] = [];
  for (;;) {
    const reply = await inbox.control();
    if (reply.type === 'decline' && indices.length === 0) return null;
    if (reply.type !== 'choose') throw protocolError('unexpected reply');
    for (const [from, to] of reply.ranges) {
      if (from <= (indices.at(-1) ?? -1) || to >= entries.length) {
        throw protocolError('impossible choice');
      }
      for (let index = from; index <= to; index += 1) indices.push(index);
    }
    if (!reply.last) continue;
    if (indices.length === 0) throw protocolError('empty choice');
    return { indices, resumed: reply.resumed };
  }
}

/** Reads the file list that follows a `batch` message. */
export async function readBatch(inbox: Inbox, head: BatchHead): Promise<BatchEntry[]> {
  const normal = inbox.maxBytes;
  inbox.maxBytes = MAX_BATCH_FILES * 2048;
  const entries: BatchEntry[] = [];
  while (entries.length < head.files) {
    const message = await inbox.control();
    if (message.type !== 'entries') throw protocolError('expected a file list');
    entries.push(...message.entries);
  }
  if (entries.length > head.files) throw protocolError('too many files');
  inbox.maxBytes = normal;
  return entries;
}

/** Answers a batch. `indices` must be ascending. */
export function sendChoice(channel: Channel, { indices, resumed }: Choice): void {
  const ranges: Range[] = [];
  for (const index of indices) {
    const previous = ranges.at(-1);
    if (previous && previous[1] === index - 1) previous[1] = index;
    else ranges.push([index, index]);
  }
  for (let at = 0; at < ranges.length; at += RANGES_PER_MESSAGE) {
    channel.send(
      encode({
        type: 'choose',
        resumed,
        ranges: ranges.slice(at, at + RANGES_PER_MESSAGE),
        last: at + RANGES_PER_MESSAGE >= ranges.length,
      }),
    );
  }
}

function protocolError(detail: string): TransferError {
  return new TransferError('protocol', `Protocol error: ${detail}.`);
}
