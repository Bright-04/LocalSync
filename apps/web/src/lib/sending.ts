import {
  type Channel,
  encode,
  Inbox,
  offerBatch,
  reportFailure,
  sendFile,
  TransferError,
} from '@localsync/protocol';
import { cancelled, type Item } from './items.ts';
import type { PeerLink } from './peerLink.ts';
import type { Picked } from './picking.ts';

/** Waits, for as long as it takes, until the peer can be reached. */
export type LinkTo = (peerId: string, signal: AbortSignal) => Promise<PeerLink>;

const RETRY_DELAY_MS = 500;
/** A page from before batches closes our channel at once, every time. */
const MAX_REFUSALS = 10;

export async function sendText(item: Item, linkTo: LinkTo): Promise<void> {
  const { id, text } = item.view;
  const content = new Blob([text?.content ?? '']);
  await untilSettled(item, linkTo, async (channel) => {
    const state = await sendFile(channel, content, {
      id,
      text: { language: text?.language ?? '' },
      signal: item.abort.signal,
    });
    item.update({ state });
  });
}

export async function sendBatch(
  item: Item,
  picked: readonly Picked[],
  linkTo: LinkTo,
  slots: Slots,
): Promise<void> {
  const entries = item.files.map(({ path, size }) => ({ path, size }));

  await untilSettled(item, linkTo, async (channel, link) => {
    const { signal } = item.abort;
    const inbox = new Inbox(channel, signal);
    try {
      const choice = await offerBatch(inbox, item.id, entries);
      if (!choice) {
        item.update({ state: 'declined' });
        return;
      }
      item.choose(choice.indices, !choice.resumed);

      // The next message is either the answer to `finish` or bad news.
      const news = inbox.control();
      const stop = new AbortController();
      const sending = sendChosen(item, picked, link, slots, stop);
      try {
        await Promise.race([
          sending,
          news.then(() => {
            throw new TransferError('protocol', 'Protocol error: unexpected reply.');
          }),
        ]);
      } finally {
        stop.abort();
        await sending.catch(() => undefined);
      }

      channel.send(encode({ type: 'finish' }));
      if ((await news).type !== 'done') {
        throw new TransferError('protocol', 'Protocol error: unexpected reply.');
      }
      const failed = item.files.filter(({ state }) => state === 'failed').length;
      if (failed === 0) item.update({ state: 'done' });
      else item.fail(new Error(`${failed} of ${choice.indices.length} files could not be read.`));
    } catch (error) {
      throw reportFailure(inbox, error, signal);
    } finally {
      channel.close();
    }
  });
}

/** Sends the waiting files, several at a time. Always stops completely before it settles. */
async function sendChosen(
  item: Item,
  picked: readonly Picked[],
  link: PeerLink,
  slots: Slots,
  stop: AbortController,
): Promise<void> {
  const queue = item.files.flatMap(({ state }, index) => (state === 'waiting' ? [index] : []));
  let next = 0;
  let failure: unknown;

  const work = async () => {
    try {
      for (let index = queue[next++]; index !== undefined; index = queue[next++]) {
        const release = await slots.acquire(stop.signal);
        try {
          await sendOne(item, index, picked[index]?.file, link, stop.signal);
        } finally {
          release();
        }
      }
    } catch (error) {
      failure ??= error;
      stop.abort();
    }
  };
  await Promise.all(Array.from({ length: slots.count }, work));
  if (failure) throw failure;
}

async function sendOne(
  item: Item,
  index: number,
  file: File | undefined,
  link: PeerLink,
  signal: AbortSignal,
): Promise<void> {
  if (!file) throw new RangeError(`No file ${index}`);
  item.updateFile(index, { state: 'active' });
  try {
    const result = await sendFile(await link.openFileChannel(), file, {
      id: item.id,
      index,
      signal,
      onProgress: (bytes) => item.updateFile(index, { bytes }),
    });
    if (result === 'declined') {
      throw new TransferError('protocol', 'Protocol error: a chosen file was refused.');
    }
    item.updateFile(index, { state: 'done' });
  } catch (error) {
    if (error instanceof TransferError) {
      item.updateFile(index, { state: 'waiting' });
      throw error;
    }
    // Usually deleted or changed since it was picked. The others can still go.
    item.updateFile(index, { state: 'failed', bytes: 0 });
  }
}

/** Repeats an attempt on a new channel until it ends for a reason other than a lost connection. */
async function untilSettled(
  item: Item,
  linkTo: LinkTo,
  attempt: (channel: Channel, link: PeerLink) => Promise<void>,
): Promise<void> {
  const { signal } = item.abort;
  let refusals = 0;

  for (;;) {
    let link: PeerLink | undefined;
    try {
      link = await linkTo(item.view.peerId, signal);
      await attempt(await link.openFileChannel(), link);
      return;
    } catch (error) {
      if (signal.aborted) {
        item.update({ state: 'cancelled' });
        return;
      }
      if (error instanceof TransferError && error.code === 'cancelled') {
        item.update({ state: 'cancelled', error: error.message });
        return;
      }
      if (!(error instanceof TransferError && error.code === 'closed')) {
        item.fail(error);
        return;
      }
      if (item.state === 'active') {
        refusals = 0;
        item.update({ state: 'interrupted' });
      } else if (link?.connected) {
        refusals += 1;
      }
      if (refusals >= MAX_REFUSALS) {
        item.fail(new Error('The other page may be out of date. Reload both pages.'));
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

/** Limits how many files are sent at once, over all batches. */
export class Slots {
  readonly count: number;
  #free: number;
  readonly #queue: (() => void)[] = [];

  constructor(count: number) {
    this.count = count;
    this.#free = count;
  }

  async acquire(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) throw cancelled();
    if (this.#free > 0) this.#free -= 1;
    else {
      await new Promise<void>((resolve, reject) => {
        const take = () => {
          signal.removeEventListener('abort', giveUp);
          resolve();
        };
        const giveUp = () => {
          this.#queue.splice(this.#queue.indexOf(take), 1);
          reject(cancelled());
        };
        this.#queue.push(take);
        signal.addEventListener('abort', giveUp, { once: true });
      });
    }

    return () => {
      const next = this.#queue.shift();
      if (next) next();
      else this.#free += 1;
    };
  }
}
