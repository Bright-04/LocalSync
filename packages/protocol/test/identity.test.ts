import { describe, expect, it } from 'vitest';
import { createIdentity, type Identity, introduce } from '../src/identity.ts';
import { Inbox, isPairCode, parseCode } from '../src/index.ts';
import { channelPair, type Tamper } from './channelPair.ts';

const alice = await createIdentity();
const bob = await createIdentity();
const mallory = await createIdentity();

interface Side {
  identity: Identity;
  local: string;
  remote: string;
  sharedSecret?: string;
}

/** Runs both sides. `tamper` changes what the initiator sends. */
async function meet(initiator: Side, responder: Side, tamper?: Tamper) {
  const [a, b] = channelPair(tamper);
  const side = async (
    channel: typeof a,
    { identity, local, remote, sharedSecret }: Side,
    first: boolean,
  ) => {
    try {
      return await introduce(new Inbox(channel), identity, {
        initiator: first,
        localFingerprint: local,
        remoteFingerprint: remote,
        name: first ? 'Laptop' : 'Phone',
        ...(sharedSecret ? { sharedSecret } : {}),
      });
    } finally {
      channel.close();
    }
  };
  return Promise.allSettled([side(a, initiator, true), side(b, responder, false)]);
}

const honest = () =>
  meet(
    { identity: alice, local: 'fp-a', remote: 'fp-b' },
    { identity: bob, local: 'fp-b', remote: 'fp-a' },
  );

function value<T>(result: PromiseSettledResult<T>): T {
  if (result.status === 'rejected') throw result.reason;
  return result.value;
}

describe('introduce', () => {
  it('needs the same shared secret on both sides, and both learn when it differs', async () => {
    const link = (atAlice?: string, atBob?: string) =>
      meet(
        {
          identity: alice,
          local: 'fp-a',
          remote: 'fp-b',
          ...(atAlice && { sharedSecret: atAlice }),
        },
        { identity: bob, local: 'fp-b', remote: 'fp-a', ...(atBob && { sharedSecret: atBob }) },
      );
    expect((await link('s1', 's1')).map(({ status }) => status)).toEqual([
      'fulfilled',
      'fulfilled',
    ]);
    for (const [a, b] of [['s1', 's2'], ['s1'], [undefined, 's2']]) {
      for (const result of await link(a, b)) {
        // Not `closed`, which would only make a page try again.
        expect(result).toMatchObject({ status: 'rejected', reason: { code: 'protocol' } });
      }
    }
  });

  it('gives both sides the same code, and the other name and key', async () => {
    const [atAlice, atBob] = (await honest()).map(value);
    expect(atAlice?.code).toMatch(/^\d{6}$/);
    expect(atAlice?.code).toBe(atBob?.code);
    expect(atAlice).toMatchObject({
      name: 'Phone',
      key: Buffer.from(bob.publicKey).toString('hex'),
    });
    expect(atBob).toMatchObject({
      name: 'Laptop',
      key: Buffer.from(alice.publicKey).toString('hex'),
    });
  });

  it('changes the code every time but keeps the pair room', async () => {
    const [first] = (await honest()).map(value);
    const [second, other] = (await honest()).map(value);
    expect(first?.code).not.toBe(second?.code);
    expect(first?.pairCode).toBe(second?.pairCode);
    expect(second?.pairCode).toBe(other?.pairCode);
    expect(isPairCode(parseCode(first?.pairCode ?? '') ?? '')).toBe(true);
  });

  it('shows different codes when someone sits in between with own keys', async () => {
    const [toAlice] = await meet(
      { identity: alice, local: 'fp-a', remote: 'fp-m' },
      { identity: mallory, local: 'fp-m', remote: 'fp-a' },
    );
    const [, toBob] = await meet(
      { identity: mallory, local: 'fp-m', remote: 'fp-b' },
      { identity: bob, local: 'fp-b', remote: 'fp-m' },
    );
    expect(value(toAlice!).code).not.toBe(value(toBob!).code);
    expect(value(toAlice!).key).not.toBe(Buffer.from(bob.publicKey).toString('hex'));
  });

  it('refuses someone in between who relays the real proofs', async () => {
    const results = await meet(
      { identity: alice, local: 'fp-a', remote: 'fp-m' },
      { identity: bob, local: 'fp-b', remote: 'fp-m' },
    );
    expect(results.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
  });

  it('refuses someone who claims a key they do not hold', async () => {
    const [atAlice] = await meet(
      { identity: alice, local: 'fp-a', remote: 'fp-m' },
      {
        identity: { publicKey: bob.publicKey, privateKey: mallory.privateKey },
        local: 'fp-m',
        remote: 'fp-a',
      },
    );
    expect(atAlice?.status).toBe('rejected');
  });

  it.each(['nonce', 'name', 'key'])(
    'refuses a %s that differs from the commitment',
    async (field) => {
      const results = await meet(
        { identity: alice, local: 'fp-a', remote: 'fp-b' },
        { identity: bob, local: 'fp-b', remote: 'fp-a' },
        (data) => {
          const message = JSON.parse(data as string) as Record<string, string>;
          if (message[field] === undefined) return data;
          const other = field === 'key' ? Buffer.from(mallory.publicKey).toString('hex') : 'ab';
          return JSON.stringify({ ...message, [field]: other });
        },
      );
      expect(results[1]).toMatchObject({ reason: { code: 'protocol' } });
    },
  );

  it.each(['null', '[]', 'x', '{"key":"04","nonce":"00","name":"x"}', ' '.repeat(3000)])(
    'survives the nonsense reply %j',
    async (reply) => {
      const [a, b] = channelPair();
      const running = introduce(new Inbox(a), alice, {
        initiator: true,
        localFingerprint: 'fp-a',
        remoteFingerprint: 'fp-b',
        name: 'x',
      });
      b.send(reply);
      await expect(running).rejects.toMatchObject({ code: 'protocol' });
    },
  );
});
