/** Messages between a browser and its room. The room only relays; it never sees file data. */

/** No 0/O or 1/I/L, because people read these aloud and type them on phones. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 6;
/** About 128 bits, so this kind of code cannot be guessed. */
export const PAIR_CODE_LENGTH = 26;
export const MAX_PEERS = 8;
export const MAX_SIGNAL_LENGTH = 32 * 1024;

export const CloseCode = {
  BadMessage: 4000,
  RoomNotFound: 4004,
  RoomFull: 4008,
  Replaced: 4009,
  PinNeeded: 4010,
  PinWrong: 4011,
  PinLocked: 4012,
} as const;

export interface PeerInfo {
  /** Derived by the room from a secret, so one member cannot pose as another. */
  id: string;
  name: string;
  /** Changes on every page load, which tells peers old connections are dead. */
  instance: string;
}

export type ClientMessage =
  | { t: 'hello'; secret: string; name: string; instance: string; pin?: string }
  | { t: 'signal'; to: string; data: unknown };

export type ServerMessage =
  | { t: 'welcome'; id: string; peers: PeerInfo[] }
  | { t: 'joined'; peer: PeerInfo }
  | { t: 'left'; id: string }
  | { t: 'signal'; from: string; data: unknown };

export function createCode(): string {
  // Rejection sampling: a plain modulo would favour the first letters.
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < limit && code.length < CODE_LENGTH) {
        code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
      }
    }
  }
  return code;
}

/**
 * True for a room that belongs to two devices which verified each other. Both
 * compute the code, so nobody has to create the room or show the code.
 */
export function isPairCode(code: string): boolean {
  return code.length === PAIR_CODE_LENGTH;
}

export function isPin(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4,8}$/.test(value);
}

/** Accepts what a person typed. Returns null when it cannot be a room code. */
export function parseCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  const valid =
    (code.length === CODE_LENGTH || isPairCode(code)) &&
    [...code].every((letter) => CODE_ALPHABET.includes(letter));
  return valid ? code : null;
}

export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_SIGNAL_LENGTH) return null;
  try {
    const m = JSON.parse(text) as Record<string, unknown>;
    if (m.t === 'hello' && isText(m.secret, 16, 64) && isText(m.instance, 1, 64)) {
      return {
        t: 'hello',
        secret: m.secret,
        instance: m.instance,
        name: deviceName(m.name),
        ...(isPin(m.pin) ? { pin: m.pin } : {}),
      };
    }
    if (m.t === 'signal' && isText(m.to, 1, 64)) return { t: 'signal', to: m.to, data: m.data };
  } catch {
    // Not JSON, or not an object.
  }
  return null;
}

export function deviceName(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : '';
  return (
    text
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .trim()
      .slice(0, 40) || 'Unnamed device'
  );
}

function isText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}
