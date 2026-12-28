/// <reference lib="webworker" />

/**
 * Writes incoming files to the browser's private storage.
 *
 * This is a worker because Safari offers synchronous file handles only here,
 * and because disk writes then never block the page.
 */
export type StorageRequest =
  | { id: number; op: 'open'; folder: string; file: string }
  | { id: number; op: 'write'; file: string; position: number; data: Uint8Array<ArrayBuffer> }
  | { id: number; op: 'close'; file: string };

export interface StorageReply {
  id: number;
  error?: string;
}

const handles = new Map<string, FileSystemSyncAccessHandle>();

async function run(request: StorageRequest): Promise<void> {
  if (request.op === 'open') {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle(request.folder, { create: true });
    const file = await folder.getFileHandle(request.file, { create: true });
    handles.set(request.file, await file.createSyncAccessHandle());
  } else if (request.op === 'write') {
    const handle = handles.get(request.file);
    if (!handle) throw new Error('Storage is not open.');
    if (handle.write(request.data, { at: request.position }) !== request.data.length) {
      throw new Error('Not enough free storage for this file.');
    }
  } else {
    // No flush: these files need not survive a power cut, and it is slow.
    handles.get(request.file)?.close();
    handles.delete(request.file);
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
