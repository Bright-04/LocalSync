import { describe, expect, it } from 'vitest';
import {
  type BatchEntry,
  type Choice,
  encode,
  Inbox,
  MAX_BATCH_FILES,
  offerBatch,
  readBatch,
  readOpening,
  sendChoice,
} from '../src/index.ts';
import { channelPair } from './channelPair.ts';

const files = (count: number): BatchEntry[] =>
  Array.from({ length: count }, (_, i) => ({ path: `folder ${i % 7}/file "${i}" é.txt`, size: i }));

async function ask(entries: BatchEntry[], answer: Choice | null) {
  const [a, b] = channelPair();
  const inbox = new Inbox(b);
  const asking = offerBatch(new Inbox(a), 'b1', entries);
  const head = await readOpening(inbox);
  if (head.type !== 'batch') throw new Error('expected a batch');
  const seen = await readBatch(inbox, head);
  if (answer) sendChoice(b, answer);
  else b.send(encode({ type: 'decline' }));
  return { seen, choice: await asking };
}

describe('batch', () => {
  it('lists every file, in order, in the largest allowed batch', async () => {
    const entries = files(MAX_BATCH_FILES).map((f) => ({
      ...f,
      path: f.path.replaceAll('"', "'"),
    }));
    const all = { indices: entries.map((_, i) => i), resumed: false };
    const { seen, choice } = await ask(entries, all);
    expect(seen).toEqual(entries);
    expect(choice).toEqual(all);
  });

  it('returns a scattered choice exactly', async () => {
    const indices = files(MAX_BATCH_FILES).flatMap((_, i) => (i % 2 ? [i] : []));
    const { choice } = await ask(files(MAX_BATCH_FILES), { indices, resumed: true });
    expect(choice).toEqual({ indices, resumed: true });
  });

  it('reports a decline', async () => {
    expect((await ask(files(3), null)).choice).toBeNull();
  });

  it.each([
    { ranges: [[0, 5]] },
    {
      ranges: [
        [1, 1],
        [0, 0],
      ],
    },
    { ranges: [] },
  ])('refuses the impossible choice %j', async ({ ranges }) => {
    const [a, b] = channelPair();
    const asking = offerBatch(new Inbox(a), 'b1', files(3));
    b.send(JSON.stringify({ type: 'choose', resumed: false, ranges, last: true }));
    await expect(asking).rejects.toMatchObject({ code: 'protocol' });
  });

  it('refuses more files than announced', async () => {
    const [a, b] = channelPair();
    const inbox = new Inbox(b);
    a.send(encode({ type: 'entries', entries: files(3) }));
    const head = { type: 'batch', version: 2, id: 'b1', files: 2 } as const;
    await expect(readBatch(inbox, head)).rejects.toMatchObject({ code: 'protocol' });
  });
});
