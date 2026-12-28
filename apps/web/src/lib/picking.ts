/** A file to send, with its place in the folder it was picked from. */
export interface Picked {
  file: File;
  /** Relative, with `/` between folders. */
  path: string;
}

export function pickedFrom(files: Iterable<File>): Picked[] {
  return [...files].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
}

/** Reads dropped files and folders. Must be called directly in the drop event. */
export async function droppedFrom(data: DataTransfer): Promise<Picked[]> {
  // The browser empties `data` after the event, so take everything before waiting.
  const files = [...data.files];
  const entries = [...data.items].flatMap((item) => {
    const entry = item.kind === 'file' ? item.webkitGetAsEntry() : null;
    return entry ? [entry] : [];
  });
  if (!entries.some((entry) => entry.isDirectory)) return pickedFrom(files);

  const picked: Picked[] = [];
  for (const entry of entries) await collect(entry, picked);
  return picked;
}

async function collect(entry: FileSystemEntry, picked: Picked[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    picked.push({ file, path: entry.fullPath.replace(/^\//, '') });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    // Each call returns only the next part of the folder.
    const children = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (children.length === 0) return;
    for (const child of children) await collect(child, picked);
  }
}

export const canPickFolders = 'webkitdirectory' in HTMLInputElement.prototype;
