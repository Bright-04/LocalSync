import { CODE_ALPHABET, PAIR_CODE_LENGTH, parseCode } from '@localsync/protocol';

/** Asks the server for a new room. Throws an error that can be shown. */
export async function createRoom(pin: string | null): Promise<string> {
  let response: Response;
  try {
    response = await fetch('/api/rooms', { method: 'POST', ...(pin ? { body: pin } : {}) });
  } catch {
    throw new Error('No internet connection. It is needed to connect your devices.');
  }
  if (response.status === 429) throw new Error('Too many tries. Wait a minute.');
  if (!response.ok) throw new Error('Could not create a room. Try again.');
  return ((await response.json()) as { code: string }).code;
}

/** What a share link says. Everything is after `#`, so no server ever sees it. */
export interface ShareLink {
  code: string;
  /** The room's id for the device that shares. Guests connect to nobody else. */
  hostId: string;
  /** Both sides prove that they know it, so a guessed room code gives nothing. */
  secret: string;
}

export function createSecret(): string {
  // Five bits a letter. The alphabet has 31, so one value is skipped.
  let secret = '';
  while (secret.length < PAIR_CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (secret.length < PAIR_CODE_LENGTH) secret += CODE_ALPHABET[byte & 31] ?? '';
    }
  }
  return secret;
}

export function shareUrl({ code, hostId, secret }: ShareLink): string {
  return `${location.origin}/#get-${code}-${hostId}-${secret}`;
}

export function parseShareLink(hash: string): ShareLink | null {
  const [, room, hostId, secret] = /^get-(\w+)-([0-9a-f]{16})-(\w{26})$/.exec(hash) ?? [];
  const code = parseCode(room ?? '');
  return code && hostId && secret ? { code, hostId, secret } : null;
}
