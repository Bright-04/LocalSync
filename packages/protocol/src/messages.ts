import { TransferError } from './errors.ts';

export const PROTOCOL_VERSION = 2;

/** Unit of verification, acknowledgement and resume. */
export const BLOCK_SIZE = 1024 * 1024;

/** Largest binary message. Every current browser accepts 64 KiB. */
export const FRAME_SIZE = 64 * 1024;

/** Blocks that may be sent but not yet acknowledged. Bounds receiver memory. */
export const WINDOW_BLOCKS = 8;

/** Larger text must be sent as a file, so it cannot fill a screen or memory unasked. */
export const MAX_TEXT_BYTES = 1024 * 1024;

export const MAX_BATCH_FILES = 10_000;

/** In characters. Even at three bytes each, a message stays below 64 KiB. */
export const MAX_CONTROL_LENGTH = 16 * 1024;

const MIN_BLOCK_SIZE = 1024;
const MAX_BLOCK_SIZE = 4 * 1024 * 1024;
const MAX_PATH_LENGTH = 1024;
const MAX_FOLDER_DEPTH = 32;

/** Opens a channel that carries one text or one file of an accepted batch. */
export interface Offer {
  type: 'offer';
  version: number;
  /** The text's own id, or the id of the batch the file belongs to. */
  id: string;
  /** Position in the batch. Zero for text. */
  index: number;
  size: number;
  blockSize: number;
  /** Text is shown on arrival. A file must belong to a batch the person accepted. */
  kind: 'file' | 'text';
  /** Highlighting hint for text, such as `python`. Empty for plain text. */
  language: string;
}

/** Opens a channel that asks for consent and lives as long as the batch. */
export interface BatchHead {
  type: 'batch';
  version: number;
  id: string;
  /** Number of files that the `entries` messages will list. */
  files: number;
}

export interface BatchEntry {
  /** Uses `/` between folders. */
  path: string;
  size: number;
}

/** First and last index, both included. */
export type Range = [from: number, to: number];

/**
 * Control messages are JSON strings; file bytes are binary messages.
 *
 * Text or file channel
 *   sender: offer, then per block: `block` followed by its bytes
 *   receiver: `accept` or `decline`, `ack` per stored block, then `done`
 *
 * Batch channel
 *   sender: batch, entries..., then `finish` when no more files will come
 *   receiver: `choose`... or `decline`, then `done` after `finish`
 *
 * Either side may send `cancel` at any time.
 */
export type ControlMessage =
  | Offer
  | BatchHead
  | { type: 'entries'; entries: BatchEntry[] }
  | { type: 'choose'; resumed: boolean; ranges: Range[]; last: boolean }
  | { type: 'finish' }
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
      checkVersion(m.version);
      if (
        isText(m.id, 64) &&
        isCount(m.index) &&
        isCount(m.size) &&
        isCount(m.blockSize) &&
        m.blockSize >= MIN_BLOCK_SIZE &&
        m.blockSize <= MAX_BLOCK_SIZE &&
        (m.kind === 'file' || (m.kind === 'text' && m.size <= MAX_TEXT_BYTES))
      ) {
        return {
          type: 'offer',
          version: PROTOCOL_VERSION,
          id: m.id,
          index: m.index,
          size: m.size,
          blockSize: m.blockSize,
          kind: m.kind,
          language:
            typeof m.language === 'string' && /^[a-z0-9+#-]{1,20}$/.test(m.language)
              ? m.language
              : '',
        };
      }
      break;
    case 'batch':
      checkVersion(m.version);
      if (isText(m.id, 64) && isCount(m.files) && m.files > 0 && m.files <= MAX_BATCH_FILES) {
        return { type: 'batch', version: PROTOCOL_VERSION, id: m.id, files: m.files };
      }
      break;
    case 'entries':
      if (Array.isArray(m.entries) && m.entries.length > 0) {
        return { type: 'entries', entries: m.entries.map(toEntry) };
      }
      break;
    case 'choose':
      if (Array.isArray(m.ranges) && m.ranges.every(isRange)) {
        return {
          type: 'choose',
          resumed: m.resumed === true,
          ranges: m.ranges,
          last: m.last === true,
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
    case 'finish':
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
  return cleanName(raw).replace(/^\.+/, '').trim() || 'file';
}

/**
 * Makes a peer-supplied path safe: relative, unable to climb with `..`, and
 * short enough for a file list.
 * Names like `.gitignore` survive, because a folder may not work without them.
 */
export function safePath(raw: string): string {
  const parts = raw
    .split(/[/\\]/)
    .map(cleanName)
    .filter((part) => part !== '');
  const path = parts.slice(-MAX_FOLDER_DEPTH).join('/');
  return path.slice(-MAX_PATH_LENGTH).replace(/^\//, '') || 'file';
}

function cleanName(raw: string): string {
  return (
    raw
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .replace(/[/\\:*?"<>|]/g, '_')
      .trim()
      .slice(-200)
      // Windows cannot store these endings, and this also removes `.` and `..`.
      .replace(/[. ]+$/, '')
      .trim()
  );
}

function toEntry(value: unknown): BatchEntry {
  const { path, size } = (value ?? {}) as Record<string, unknown>;
  if (!isText(path, MAX_PATH_LENGTH) || !isCount(size)) throw invalid('malformed file list');
  return { path: safePath(path), size };
}

function isRange(value: unknown): value is Range {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isCount(value[0]) &&
    isCount(value[1]) &&
    value[0] <= value[1]
  );
}

function checkVersion(version: unknown): void {
  if (version !== PROTOCOL_VERSION) {
    throw invalid('the other device runs a different version. Reload both pages');
  }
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
