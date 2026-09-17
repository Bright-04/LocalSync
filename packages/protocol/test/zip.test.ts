import { randomBytes } from 'node:crypto';
import { crc32 as referenceCrc32 } from 'node:zlib';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { crc32, uniquePath, zipFrame } from '../src/index.ts';

describe('zip', () => {
  it('matches the standard checksum, whole or in parts', () => {
    const data = randomBytes(100_003);
    expect(crc32(data)).toBe(referenceCrc32(data));
    expect(crc32(data.subarray(777), crc32(data.subarray(0, 777)))).toBe(referenceCrc32(data));
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('opens in another ZIP reader', () => {
    const contents: Record<string, Buffer> = {
      'trip/a.txt': Buffer.from('hello'),
      'trip/день 1/é 😀.bin': randomBytes(5000),
      'trip/empty': Buffer.alloc(0),
    };
    const list = Object.entries(contents);
    const { headers, trailer } = zipFrame(
      list.map(([path, data]) => ({ path, size: data.length, crc32: crc32(data) })),
    );
    const parts = list.flatMap(([, data], i) => [headers[i] ?? Buffer.alloc(0), data]);
    const opened = unzipSync(Buffer.concat([...parts, ...trailer]));
    expect(Object.keys(opened)).toEqual(Object.keys(contents));
    for (const [path, data] of list) {
      expect(Buffer.from(opened[path] as Uint8Array).equals(data)).toBe(true);
    }
  });
});

describe('uniquePath', () => {
  it('numbers repeated names, ignoring case', () => {
    const taken = new Set<string>();
    const names = ['a/x.txt', 'a/X.txt', 'a/x.txt', 'b.c/x', 'b.c/x', '.env', '.env'];
    expect(names.map((name) => uniquePath(name, taken))).toEqual([
      'a/x.txt',
      'a/X (2).txt',
      'a/x (3).txt',
      'b.c/x',
      'b.c/x (2)',
      '.env',
      '.env (2)',
    ]);
  });
});
