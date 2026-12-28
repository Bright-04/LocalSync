import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  createCode,
  decode,
  deviceName,
  MAX_BATCH_FILES,
  MAX_TEXT_BYTES,
  PROTOCOL_VERSION,
  parseClientMessage,
  parseCode,
  safeFileName,
  safePath,
} from '../src/index.ts';

const offer = {
  type: 'offer',
  version: PROTOCOL_VERSION,
  id: 'a',
  index: 0,
  size: 1,
  blockSize: 65536,
  kind: 'file',
  language: '',
};
const batch = { type: 'batch', version: PROTOCOL_VERSION, id: 'b', files: 2 };

describe('decode', () => {
  it('accepts a valid offer', () => {
    expect(decode(JSON.stringify(offer))).toEqual(offer);
  });

  it('accepts text with a language', () => {
    const text = { ...offer, kind: 'text', language: 'python' };
    expect(decode(JSON.stringify(text))).toEqual(text);
  });

  it('cleans the paths in a file list', () => {
    const entries = [{ path: '../../etc/./cron.d/x', size: 3 }];
    expect(decode(JSON.stringify({ type: 'entries', entries }))).toEqual({
      type: 'entries',
      entries: [{ path: 'etc/cron.d/x', size: 3 }],
    });
  });

  it('tells a page with another version to reload', () => {
    for (const message of [offer, batch]) {
      expect(() => decode(JSON.stringify({ ...message, version: 1 }))).toThrowError(/Reload both/);
    }
  });

  it.each(['<script>', 'x'.repeat(21), 7, null])('ignores the bad language %j', (language) => {
    expect(decode(JSON.stringify({ ...offer, kind: 'text', language }))).toMatchObject({
      language: '',
    });
  });

  it.each([
    'null',
    '[]',
    '{',
    '"offer"',
    JSON.stringify({ ...offer, size: -1 }),
    JSON.stringify({ ...offer, size: 1.5 }),
    JSON.stringify({ ...offer, size: 2 ** 60 }),
    JSON.stringify({ ...offer, blockSize: 1 }),
    JSON.stringify({ ...offer, blockSize: 2 ** 30 }),
    JSON.stringify({ ...offer, kind: 'text', size: MAX_TEXT_BYTES + 1 }),
    JSON.stringify({ ...offer, kind: 'other' }),
    JSON.stringify({ ...batch, files: 0 }),
    JSON.stringify({ ...batch, files: MAX_BATCH_FILES + 1 }),
    JSON.stringify({ type: 'entries', entries: [] }),
    JSON.stringify({ type: 'entries', entries: [null] }),
    JSON.stringify({ type: 'entries', entries: [{ path: '', size: 1 }] }),
    JSON.stringify({ type: 'entries', entries: [{ path: 'a', size: -1 }] }),
    JSON.stringify({ type: 'choose', ranges: [[2, 1]], last: true }),
    JSON.stringify({ type: 'choose', ranges: [[0]], last: true }),
    JSON.stringify({ type: 'accept', fromBlock: '0' }),
    JSON.stringify({ type: 'nope' }),
    JSON.stringify({ ...batch, padding: 'x'.repeat(17_000) }),
  ])('rejects %j', (text) => {
    expect(() => decode(text)).toThrowError(/Protocol error/);
  });
});

describe('safeFileName', () => {
  it.each([
    ['holiday photo.jpg', 'holiday photo.jpg'],
    ['../../etc/passwd', '_.._etc_passwd'],
    ['C:\\Windows\\x.dll', 'C__Windows_x.dll'],
    ['photo\u202Egnp.exe', 'photognp.exe'],
    ['.bashrc', 'bashrc'],
    ['\u0000\u200b', 'file'],
    ['...', 'file'],
  ])('%j becomes %j', (raw, expected) => {
    expect(safeFileName(raw)).toBe(expected);
  });

  it('keeps the extension of a very long name', () => {
    const name = safeFileName(`${'a'.repeat(500)}.pdf`);
    expect(name).toHaveLength(200);
    expect(name.endsWith('.pdf')).toBe(true);
  });
});

describe('safePath', () => {
  it.each([
    ['trip/day 1/a.jpg', 'trip/day 1/a.jpg'],
    ['/abs/x', 'abs/x'],
    ['a/../../b', 'a/b'],
    ['a\\..\\b', 'a/b'],
    ['C:/x', 'C_/x'],
    ['app/.gitignore', 'app/.gitignore'],
    ['a/. ./b', 'a/b'],
    ['../..', 'file'],
  ])('%j becomes %j', (raw, expected) => {
    expect(safePath(raw)).toBe(expected);
  });
});

describe('safePath length', () => {
  it('shortens deep paths so that the file list stays valid', () => {
    const path = safePath(`${`${'folder'.repeat(20)}/`.repeat(30)}photo.jpg`);
    expect(path.endsWith('/photo.jpg')).toBe(true);
    const entries = [{ path, size: 1 }];
    expect(decode(JSON.stringify({ type: 'entries', entries }))).toEqual({
      type: 'entries',
      entries,
    });
  });
});

describe('room codes', () => {
  it('creates codes that parse', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = createCode();
      expect(parseCode(code)).toBe(code);
    }
  });

  it('forgives case, spaces and dashes', () => {
    expect(parseCode(' abc-d23 ')).toBe('ABCD23');
  });

  it.each(['', 'ABC', 'ABCD2O', 'ABCDEFG', '../../'])('rejects %j', (raw) => {
    expect(parseCode(raw)).toBeNull();
  });

  it('has no look-alike characters', () => {
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });
});

describe('client messages', () => {
  it('rejects malformed input', () => {
    for (const text of ['', 'null', '{}', '{"t":"hello","secret":"short","instance":"i"}']) {
      expect(parseClientMessage(text)).toBeNull();
    }
  });

  it('cleans device names', () => {
    expect(deviceName('  My\u202E phone ')).toBe('My phone');
    expect(deviceName(42)).toBe('Unnamed device');
  });
});
