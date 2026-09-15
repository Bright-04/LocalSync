import { TransferError } from './errors.ts';

export const PROTOCOL_VERSION = 1;

/** Unit of verification, acknowledgement and resume. */
export const BLOCK_SIZE = 1024 * 1024;

/** Largest binary message. Every current browser accepts 64 KiB. */
export const FRAME_SIZE = 64 * 1024;

/** Blocks that may be sent but not yet acknowledged. Bounds receiver memory. */
export const WINDOW_BLOCKS = 8;

/** Larger text is offered as a file, so it cannot fill a screen or memory unasked. */
export const MAX_TEXT_BYTES = 1024 * 1024;

const MIN_BLOCK_SIZE = 1024;
const MAX_BLOCK_SIZE = 4 * 1024 * 1024;
const MAX_CONTROL_LENGTH = 4096;

export interface Offer {
  type: 'offer';
  version: number;
  id: string;
  name: string;
  size: number;
  blockSize: number;
  /** Text is shown on arrival. A file needs the person's consent. */
  kind: 'file' | 'text';
  /** Highlighting hint for text, such as `python`. Empty for plain text. */
  language: string;
}

/**
 * Control messages are JSON strings; file bytes are binary messages.
 *
 * sender: offer, then per block: `block` followed by its bytes
 * receiver: `accept` or `decline`, `ack` per stored block, then `done`
 */
export type ControlMessage =
  | Offer
  | { type: 'accept'; fromBlock: number }
  | { type: 'decline' }
  | { type: 'block'; index: number; sha256: string }
  | { type: 'ack'; index: number }
  | { type: 'done' }
  | { type: 'cancel'; reason: string };

export function encode(message: ControlMessage): string {
  return JSON.stringify(message);
}

export function decode(text: string): ControlMessage {
  if (text.length > MAX_CONTROL_LENGTH) throw invalid('oversized control message');

  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw invalid('malformed control message');
  }
  if (typeof m !== 'object' || m === null) throw invalid('malformed control message');

  switch (m.type) {
    case 'offer':
      if (m.version !== PROTOCOL_VERSION) {
        throw invalid('the other device runs a different version. Reload both pages');
      }
      if (
        isText(m.id, 64) &&
        isText(m.name, 1024) &&
        isCount(m.size) &&
        isCount(m.blockSize) &&
        m.blockSize >= MIN_BLOCK_SIZE &&
        m.blockSize <= MAX_BLOCK_SIZE
      ) {
        return {
          type: 'offer',
          version: PROTOCOL_VERSION,
          id: m.id,
          name: safeFileName(m.name),
          size: m.size,
          blockSize: m.blockSize,
          // Older pages send no kind.
          kind: m.kind === 'text' && m.size <= MAX_TEXT_BYTES ? 'text' : 'file',
          language:
            typeof m.language === 'string' && /^[a-z0-9+#-]{1,20}$/.test(m.language)
              ? m.language
              : '',
        };
      }
      break;
    case 'accept':
      if (isCount(m.fromBlock)) return { type: 'accept', fromBlock: m.fromBlock };
      break;
    case 'block':
      if (isCount(m.index) && isText(m.sha256, 64)) {
        return { type: 'block', index: m.index, sha256: m.sha256 };
      }
      break;
    case 'ack':
      if (isCount(m.index)) return { type: 'ack', index: m.index };
      break;
    case 'cancel':
      return { type: 'cancel', reason: isText(m.reason, 200) ? m.reason : '' };
    case 'decline':
    case 'done':
      return { type: m.type };
  }
  throw invalid('unexpected control message');
}

export function blockCount(size: number, blockSize: number): number {
  return Math.ceil(size / blockSize);
}

/** Bytes covered by the first `blocks` blocks. */
export function bytesInBlocks(blocks: number, size: number, blockSize: number): number {
  return Math.min(blocks * blockSize, size);
}

export async function sha256Hex(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Makes a peer-supplied name safe to show and to save.
 *
 * Unicode format characters go because U+202E makes "photo\u202Egnp.exe" read
 * as "photoexe.png".
 */
export function safeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+/, '')
    .slice(-200)
    .trim();
  return cleaned || 'file';
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

function invalid(detail: string): TransferError {
  return new TransferError('protocol', `Protocol error: ${detail}.`);
}
