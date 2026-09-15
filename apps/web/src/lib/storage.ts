import type { Sink } from '@localsync/protocol';
import type { StorageReply, StorageRequest } from './storage.worker.ts';

export interface FileSink extends Sink {
  /** The complete file. Valid after `finish`. */
  result(): Promise<Blob>;
  discard(): Promise<void>;
}

/** Past this size, holding a file in memory is likely to crash a phone. */
const MEMORY_LIMIT = 256 * 1024 * 1024;

const PREFIX = 'tab-';
const folder = `${PREFIX}${Math.random().toString(36).slice(2)}`;
let ready: Promise<void> | null = null;

export async function createSink(id: string, size: number): Promise<FileSink> {
  try {
    ready ??= claimFolder();
    await ready;
    return await DiskSink.open(id);
  } catch (error) {
    // Private windows often have no file storage.
    console.warn('Browser file storage is unavailable, using memory', error);
    if (size > MEMORY_LIMIT) {
      throw new Error('This browser cannot store a file this large. Try a normal window.');
    }
    return new MemorySink(size);
  }
}

/**
 * Holds a lock for this tab's folder and deletes folders whose tab is gone.
 * Received files would otherwise stay on disk after a crash or a closed tab.
 */
async function claimFolder(): Promise<void> {
  const root = await navigator.storage.getDirectory();
  await new Promise<void>((resolve, reject) => {
    navigator.locks
      .request(folder, () => {
        resolve();
        return new Promise(() => {});
      })
      .catch(reject);
  });

  for await (const name of root.keys()) {
    if (!name.startsWith(PREFIX) || name === folder) continue;
    void navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
      if (lock) await root.removeEntry(name, { recursive: true }).catch(() => undefined);
    });
  }
}

class DiskSink implements FileSink {
  readonly #worker = new Worker(new URL('./storage.worker.ts', import.meta.url), {
    type: 'module',
  });
  readonly #pending = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  readonly #file: string;
  #nextId = 0;
  #open = true;

  private constructor(file: string) {
    this.#file = file;
    this.#worker.onmessage = ({ data }: MessageEvent<StorageReply>) => {
      const waiter = this.#pending.get(data.id);
      this.#pending.delete(data.id);
      if (data.error) waiter?.reject(new Error(data.error));
      else waiter?.resolve();
    };
    this.#worker.onerror = () => {
      for (const { reject } of this.#pending.values()) reject(new Error('Storage failed.'));
      this.#pending.clear();
    };
  }

  static async open(id: string): Promise<DiskSink> {
    const sink = new DiskSink(id);
    try {
      await sink.#call((request) => ({ id: request, op: 'open', folder, file: id }));
      return sink;
    } catch (error) {
      sink.#worker.terminate();
      throw error;
    }
  }

  write(position: number, data: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.#call((id) => ({ id, op: 'write', position, data }), [data.buffer]);
  }

  async finish(): Promise<void> {
    if (!this.#open) return;
    await this.#call((id) => ({ id, op: 'close' }));
    this.#open = false;
    this.#worker.terminate();
  }

  async result(): Promise<Blob> {
    const file = await (await this.#folder()).getFileHandle(this.#file);
    return file.getFile();
  }

  async discard(): Promise<void> {
    await this.finish().catch(() => this.#worker.terminate());
    await (await this.#folder()).removeEntry(this.#file).catch(() => undefined);
  }

  async #folder(): Promise<FileSystemDirectoryHandle> {
    return (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
  }

  #call(build: (id: number) => StorageRequest, transfer: Transferable[] = []): Promise<void> {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#worker.postMessage(build(id), transfer);
    });
  }
}

export function createMemorySink(size: number): FileSink {
  return new MemorySink(size);
}

class MemorySink implements FileSink {
  #bytes: Uint8Array<ArrayBuffer>;

  constructor(size: number) {
    this.#bytes = new Uint8Array(size);
  }

  async write(position: number, data: Uint8Array<ArrayBuffer>): Promise<void> {
    this.#bytes.set(data, position);
  }

  async finish(): Promise<void> {}

  async result(): Promise<Blob> {
    return new Blob([this.#bytes]);
  }

  async discard(): Promise<void> {
    this.#bytes = new Uint8Array();
  }
}
