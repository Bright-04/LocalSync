import type { Inbox } from './channel.ts';
import { TransferError } from './errors.ts';
import { CODE_ALPHABET, deviceName, PAIR_CODE_LENGTH } from './signaling.ts';

/**
 * Lets two devices recognise each other without trusting the server that
 * introduced them.
 *
 * A dishonest server can sit in the middle of a WebRTC connection by swapping
 * the certificate fingerprints. Each side then sees different fingerprints, and
 * everything here is computed over them:
 *
 * - `code` is short, for two people to compare the first time. The side that
 *   speaks first commits to its random value before it sees the other one, so
 *   an attacker gets a single blind guess instead of searching for a match.
 * - The proofs show that each side holds the private key of its public key on
 *   this very connection. A key that was verified once needs no code again.
 */

const KEY_TYPE: EcKeyImportParams = { name: 'ECDH', namedCurve: 'P-256' };
const NONCE_BYTES = 32;
const MAX_MESSAGE_LENGTH = 2048;

export interface Identity {
  /** Raw point, 65 bytes. */
  publicKey: Uint8Array<ArrayBuffer>;
  /** Cannot be exported, so a script can use it but not copy it. */
  privateKey: CryptoKey;
}

export interface Connection {
  /** The side that opened the channel. Speaks first. */
  initiator: boolean;
  /** Certificate fingerprints as this side sees them. */
  localFingerprint: string;
  remoteFingerprint: string;
  name: string;
  /**
   * Known to both sides beforehand, for example from a link. The introduction
   * fails unless both have the same one. Must be too long to guess.
   */
  sharedSecret?: string;
}

export interface Introduction {
  /** The other device's public key, in hex. */
  key: string;
  name: string;
  /** Six digits. Equal on both screens only when nobody is in between. */
  code: string;
  /** Room code that only these two devices can compute. The same every time. */
  pairCode: string;
}

export async function createIdentity(): Promise<Identity> {
  const pair = await crypto.subtle.generateKey(KEY_TYPE, false, ['deriveBits']);
  return {
    publicKey: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: pair.privateKey,
  };
}

/**
 * initiator: commit
 * responder: key, nonce, name
 * initiator: key, nonce, name, proof
 * responder: proof
 */
export async function introduce(
  inbox: Inbox,
  identity: Identity,
  connection: Connection,
): Promise<Introduction> {
  const { initiator } = connection;
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const mine = { key: toHex(identity.publicKey), nonce: toHex(nonce), name: connection.name };
  const say = (message: object) => inbox.channel.send(JSON.stringify(message));

  let commitment = '';
  if (initiator) say({ commit: await commit(mine) });
  else {
    commitment = text(await read(inbox), 'commit');
    say(mine);
  }

  const reply = await read(inbox);
  const theirs = {
    key: text(reply, 'key'),
    nonce: text(reply, 'nonce'),
    name: text(reply, 'name'),
  };
  if (!initiator && (await commit(theirs)) !== commitment) throw refused();

  const { localFingerprint: local, remoteFingerprint: remote } = connection;
  const [first, second] = initiator ? [mine, theirs] : [theirs, mine];
  const transcript = await hash(
    'transcript',
    ...(initiator ? [local, remote] : [remote, local]),
    ...[first, second].flatMap(({ key, nonce: value, name }) => [key, value, name]),
    ...(connection.sharedSecret ? [connection.sharedSecret] : []),
  );

  const secret = await sharedSecret(identity, theirs.key);
  const proof = (byInitiator: boolean) =>
    hash('proof', secret, byInitiator ? 'initiator' : 'responder', transcript);
  if (initiator) {
    say({ ...mine, proof: await proof(true) });
    if (text(await read(inbox), 'proof') !== (await proof(false))) throw refused();
  } else {
    if (text(reply, 'proof') !== (await proof(true))) {
      // Without an answer, the other side could not tell this from a lost connection.
      say({});
      throw refused();
    }
    say({ proof: await proof(false) });
  }

  return {
    key: theirs.key,
    name: deviceName(theirs.name),
    code: digits(await hash('code', transcript)),
    pairCode: letters(await hash('room', secret)),
  };
}

type Card = { key: string; nonce: string; name: string };

const commit = ({ key, nonce, name }: Card) => hash('commit', key, nonce, name);

/** Known only to the holders of the two private keys. */
async function sharedSecret({ privateKey }: Identity, theirKey: string): Promise<string> {
  try {
    // Importing also checks that the point is on the curve.
    const publicKey = await crypto.subtle.importKey('raw', fromHex(theirKey), KEY_TYPE, false, []);
    const bits = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: publicKey },
      privateKey,
      256,
    );
    return toHex(new Uint8Array(bits));
  } catch {
    throw refused();
  }
}

/** JSON keeps the parts apart, so no two lists can hash the same text. */
async function hash(purpose: string, ...parts: string[]): Promise<string> {
  const input = new TextEncoder().encode(JSON.stringify([`localsync ${purpose} v1`, ...parts]));
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}

function digits(hex: string): string {
  return (Number.parseInt(hex.slice(0, 12), 16) % 1_000_000).toString().padStart(6, '0');
}

function letters(hex: string): string {
  return Array.from(
    fromHex(hex).slice(0, PAIR_CODE_LENGTH),
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length],
  ).join('');
}

async function read(inbox: Inbox): Promise<Record<string, unknown>> {
  const data = await inbox.next();
  if (typeof data !== 'string' || data.length > MAX_MESSAGE_LENGTH) throw refused();
  try {
    return { ...(JSON.parse(data) as object) } as Record<string, unknown>;
  } catch {
    throw refused();
  }
}

function text(message: Record<string, unknown>, field: string): string {
  const value = message[field];
  if (typeof value !== 'string' || value.length > 200) throw refused();
  return value;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (!/^([0-9a-f]{2})+$/.test(hex)) throw refused();
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

function refused(): TransferError {
  return new TransferError('protocol', 'The identity check failed.');
}
