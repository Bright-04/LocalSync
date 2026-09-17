/**
 * Builds ZIP files without compression.
 *
 * Nothing is copied: the result is a list of small headers to place around the
 * original files, so a browser can assemble gigabytes as one `Blob` that still
 * points at files on disk.
 */

export interface ZipEntry {
  path: string;
  size: number;
  crc32: number;
}

export interface ZipFrame {
  /** Goes directly before the file with the same position. */
  headers: Uint8Array<ArrayBuffer>[];
  /** Goes after the last file. */
  trailer: Uint8Array<ArrayBuffer>[];
}

/** From this value on, a field needs the 64-bit extension. */
const LIMIT_32 = 0xffffffff;
const LIMIT_16 = 0xffff;
const UTF8_NAMES = 0x0800;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

/** Pass the previous result to continue over the next part of the same file. */
export function crc32(data: Uint8Array, previous = 0): number {
  let crc = ~previous;
  // An index loop, because this runs over every received byte.
  for (let i = 0; i < data.length; i += 1) {
    crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ (data[i] as number)) & 0xff] as number);
  }
  return ~crc >>> 0;
}

export function zipFrame(entries: readonly ZipEntry[], modified = new Date()): ZipFrame {
  const time =
    (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1);
  const date =
    ((modified.getFullYear() - 1980) << 9) | ((modified.getMonth() + 1) << 5) | modified.getDate();

  const headers: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let directorySize = 0;

  for (const { path, size, crc32: crc } of entries) {
    const name = new TextEncoder().encode(path);
    const bigSize = size >= LIMIT_32;
    const big = bigSize || offset >= LIMIT_32;

    const header = new Fields()
      .u32(0x04034b50)
      .u16(bigSize ? 45 : 20)
      .u16(UTF8_NAMES)
      .u16(0)
      .u16(time)
      .u16(date)
      .u32(crc)
      .u32(bigSize ? LIMIT_32 : size)
      .u32(bigSize ? LIMIT_32 : size)
      .u16(name.length)
      .u16(bigSize ? 20 : 0)
      .bytes(name);
    if (bigSize) header.u16(1).u16(16).u64(size).u64(size);

    const listing = new Fields()
      .u32(0x02014b50)
      .u16(45)
      .u16(big ? 45 : 20)
      .u16(UTF8_NAMES)
      .u16(0)
      .u16(time)
      .u16(date)
      .u32(crc)
      .u32(big ? LIMIT_32 : size)
      .u32(big ? LIMIT_32 : size)
      .u16(name.length)
      .u16(big ? 28 : 0)
      .u16(0)
      .u16(0)
      .u16(0)
      .u32(0)
      .u32(big ? LIMIT_32 : offset)
      .bytes(name);
    if (big) listing.u16(1).u16(24).u64(size).u64(size).u64(offset);

    const headerBytes = header.done();
    const listingBytes = listing.done();
    headers.push(headerBytes);
    directory.push(listingBytes);
    offset += headerBytes.length + size;
    directorySize += listingBytes.length;
  }

  const count = entries.length;
  const end = new Fields();
  if (count >= LIMIT_16 || offset >= LIMIT_32 || directorySize >= LIMIT_32) {
    end
      .u32(0x06064b50)
      .u64(44)
      .u16(45)
      .u16(45)
      .u32(0)
      .u32(0)
      .u64(count)
      .u64(count)
      .u64(directorySize)
      .u64(offset)
      .u32(0x07064b50)
      .u32(0)
      .u64(offset + directorySize)
      .u32(1);
  }
  end
    .u32(0x06054b50)
    .u16(0)
    .u16(0)
    .u16(Math.min(count, LIMIT_16))
    .u16(Math.min(count, LIMIT_16))
    .u32(Math.min(directorySize, LIMIT_32))
    .u32(Math.min(offset, LIMIT_32))
    .u16(0);

  return { headers, trailer: [...directory, end.done()] };
}

/** Little-endian fields in the order they are written. */
class Fields {
  readonly #bytes: number[] = [];

  u16(value: number): this {
    this.#bytes.push(value & 0xff, (value >>> 8) & 0xff);
    return this;
  }

  u32(value: number): this {
    return this.u16(value & 0xffff).u16(value >>> 16);
  }

  u64(value: number): this {
    return this.u32(value >>> 0).u32(Math.floor(value / 2 ** 32));
  }

  bytes(value: Uint8Array): this {
    this.#bytes.push(...value);
    return this;
  }

  done(): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(this.#bytes);
  }
}

/** Returns `path`, or `path (2)` and so on. Ignores case, as Windows and macOS do. */
export function uniquePath(path: string, taken: Set<string>): string {
  const slash = path.lastIndexOf('/') + 1;
  const dot = path.lastIndexOf('.');
  const split = dot > slash ? dot : path.length;
  let candidate = path;
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) {
    candidate = `${path.slice(0, split)} (${n})${path.slice(split)}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}
