import { uniquePath } from '@localsync/protocol';
import type { FileSink } from './storage.ts';

/** Missing from TypeScript, because only Chromium browsers have it. */
type PickFolder = (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
const pickFolder = (window as { showDirectoryPicker?: PickFolder }).showDirectoryPicker;

export const canChooseFolder = pickFolder !== undefined;

/** Kept until the page closes. Null means the browser's own downloads. */
let folder: FileSystemDirectoryHandle | null = null;

export const chosenFolder = (): FileSystemDirectoryHandle | null => folder;

/** Must be called directly in a click. Changes nothing when the person cancels. */
export async function chooseFolder(): Promise<void> {
  try {
    folder = (await pickFolder?.call(window, { mode: 'readwrite' })) ?? folder;
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
  }
}

export function forgetFolder(): void {
  folder = null;
}

export interface FolderSink extends FileSink {
  /** Differs from the requested path when that name was already in use. */
  path: string;
}

/**
 * Writes straight into the chosen folder, never over an existing file.
 *
 * `taken` holds the names this batch already uses. It is updated before the
 * first wait, because several files open at the same time.
 */
export async function createFolderSink(
  root: FileSystemDirectoryHandle,
  wanted: string,
  taken: Set<string>,
): Promise<FolderSink> {
  const parents = wanted.split('/').slice(0, -1);
  let directory = root;
  for (const name of parents)
    directory = await directory.getDirectoryHandle(name, { create: true });

  let path = uniquePath(wanted, taken);
  while (await exists(directory, lastPart(path))) path = uniquePath(wanted, taken);
  const name = lastPart(path);

  const handle = await directory.getFileHandle(name, { create: true });
  const writer = await handle.createWritable();
  let open = true;
  return {
    path,
    write: async (position, data) => {
      try {
        await writer.write({ type: 'write', position, data });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'QuotaExceededError') {
          throw new Error('Not enough free storage for this file.');
        }
        throw error;
      }
    },
    finish: async () => {
      if (!open) return;
      open = false;
      try {
        await writer.close();
      } catch {
        // Chromium checks finished files and refuses the ones it finds unsafe.
        throw new Error(`The browser refused to save ${name} in the folder.`);
      }
    },
    result: () => handle.getFile(),
    discard: async () => {
      // A finished file belongs to the person, whatever happens to the list.
      if (!open) return;
      open = false;
      await writer.abort().catch(() => undefined);
      await directory.removeEntry(name).catch(() => undefined);
    },
  };
}

const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1);

async function exists(directory: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false;
    // A folder with this name.
    if (error instanceof DOMException && error.name === 'TypeMismatchError') return true;
    throw error;
  }
}
