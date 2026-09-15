import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  createCode,
  decode,
  deviceName,
  MAX_TEXT_BYTES,
  parseClientMessage,
  parseCode,
  safeFileName,
} from '../src/index.ts';

const offer = { type: 'offer', version: 1, id: 'a', name: 'a.txt', size: 1, blockSize: 65536 };
const asFile = { ...offer, kind: 'file', language: '' };

describe('decode', () => {
  it('accepts a valid offer', () => {
    expect(decode(JSON.stringify(offer))).toEqual(asFile);
  });

  it('accepts text with a language', () => {
    const text = { ...offer, kind: 'text', language: 'python' };
    expect(decode(JSON.stringify(text))).toEqual(text);
  });

  it('treats oversized text as a file, which needs consent', () => {
    const text = { ...offer, kind: 'text', size: MAX_TEXT_BYTES + 1 };
    expect(decode(JSON.stringify(text))).toMatchObject({ kind: 'file' });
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
    JSON.stringify({ ...offer, version: 2 }),
    JSON.stringify({ type: 'accept', fromBlock: '0' }),
    JSON.stringify({ type: 'nope' }),
    ' '.repeat(5000),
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
