/// <reference lib="webworker" />

/**
 * Writes one incoming file to the browser's private storage.
 *
 * This is a worker because Safari offers synchronous file handles only here,
 * and because disk writes then never block the page.
 */
export type StorageRequest =
  | { id: number; op: 'open'; folder: string; file: string }
  | { id: number; op: 'write'; position: number; data: Uint8Array<ArrayBuffer> }
  | { id: number; op: 'close' };

export interface StorageReply {
  id: number;
  error?: string;
}

let handle: FileSystemSyncAccessHandle | null = null;

async function run(request: StorageRequest): Promise<void> {
  if (request.op === 'open') {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle(request.folder, { create: true });
    const file = await folder.getFileHandle(request.file, { create: true });
    handle = await file.createSyncAccessHandle();
  } else if (request.op === 'write') {
    if (!handle) throw new Error('Storage is not open.');
    if (handle.write(request.data, { at: request.position }) !== request.data.length) {
      throw new Error('Not enough free storage for this file.');
    }
  } else {
    handle?.flush();
    handle?.close();
    handle = null;
  }
}

let queue = Promise.resolve();
self.onmessage = (event: MessageEvent<StorageRequest>) => {
  const { id } = event.data;
  queue = queue
    .then(() => run(event.data))
    .then(
      () => self.postMessage({ id } satisfies StorageReply),
      (error: unknown) => {
        const full = error instanceof DOMException && error.name === 'QuotaExceededError';
        self.postMessage({
          id,
          error: full ? 'Not enough free storage for this file.' : String(error),
        } satisfies StorageReply);
      },
    );
};
