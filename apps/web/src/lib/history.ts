import { type ItemView, titleOf } from './items.ts';

/** Names and sizes only. The content of a text is never kept. */
export interface HistoryEntry {
  /** The transfer it came from. Missing in entries of older versions. */
  item?: string;
  /** Milliseconds since 1970. */
  at: number;
  direction: 'send' | 'receive';
  peerName: string;
  title: string;
  /** Zero for text. */
  files: number;
  size: number;
  state: 'done' | 'failed' | 'cancelled';
}

export type SavedEntry = HistoryEntry & { key: IDBValidKey };

const MAX_ENTRIES = 500;
const SETTING = 'localsync-history';

export const isHistoryOn = (): boolean => localStorage.getItem(SETTING) !== 'off';

export function setHistoryOn(on: boolean): void {
  if (on) localStorage.removeItem(SETTING);
  else localStorage.setItem(SETTING, 'off');
}

/** Remembers a finished transfer, unless nothing was transferred. */
export function record(item: ItemView): void {
  const { state } = item;
  if (!isHistoryOn() || (state !== 'done' && state !== 'failed' && state !== 'cancelled')) return;
  const files = item.files.filter((file) => file.state === 'done').length;
  if (state === 'cancelled' && files === 0) return;

  const entry: HistoryEntry = {
    item: item.id,
    at: Date.now(),
    direction: item.direction,
    peerName: item.peerName,
    title: titleOf(item),
    files,
    size: state === 'done' ? item.size : item.bytes,
    state,
  };
  void inStore('readwrite', (store) => {
    store.add(entry);
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      for (const key of keys.result.slice(0, -MAX_ENTRIES)) store.delete(key);
    };
    return keys;
  }).then(changed, (error) => console.warn('Could not write the history', error));
}

/** Newest first. Empty where the browser offers no database. */
export async function loadHistory(): Promise<SavedEntry[]> {
  try {
    const [entries, keys] = await Promise.all([
      inStore<HistoryEntry[]>('readonly', (store) => store.getAll()),
      inStore('readonly', (store) => store.getAllKeys()),
    ]);
    return entries
      .flatMap((entry, index) => {
        const key = keys[index];
        return key === undefined ? [] : [{ ...entry, key }];
      })
      .reverse();
  } catch {
    return [];
  }
}

export async function clearHistory(): Promise<void> {
  await inStore('readwrite', (store) => store.clear());
  changed();
}

export async function forgetEntry(key: IDBValidKey): Promise<void> {
  await inStore('readwrite', (store) => store.delete(key));
  changed();
}

const listeners = new Set<() => void>();

const changed = () => {
  for (const listener of listeners) listener();
};

/** Calls the listener after every change by this page. */
export function watchHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let opening: Promise<IDBDatabase> | null = null;

/** Apart from the trusted devices, so that neither can block an update of the other. */
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('localsync-history', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('entries', { autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function inStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('entries', mode);
    const request = work(transaction.objectStore('entries'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}
