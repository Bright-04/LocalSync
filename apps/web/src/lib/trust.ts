import { createIdentity, type Identity } from '@localsync/protocol/identity';

/** A device whose code a person compared on both screens. */
export interface TrustedDevice {
  /** Its public key. Names can be copied, a key cannot. */
  key: string;
  name: string;
  /** Room that only this pair can compute, to meet again without a scan. */
  room: string;
  autoAccept: boolean;
}

interface Store {
  identity: () => Promise<Identity>;
  devices: () => Promise<TrustedDevice[]>;
  device: (key: string) => Promise<TrustedDevice | undefined>;
  save: (device: TrustedDevice) => Promise<void>;
  forget: (key: string) => Promise<void>;
}

let opening: Promise<Store> | null = null;

/** Falls back to memory, because private windows often have no database. */
export function trustStore(): Promise<Store> {
  opening ??= openDatabase().then(databaseStore, (error) => {
    console.warn('No database, so devices are not remembered', error);
    return memoryStore();
  });
  return opening;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('localsync', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('identity');
      request.result.createObjectStore('devices', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function databaseStore(db: IDBDatabase): Store {
  const run = <T>(
    name: 'identity' | 'devices',
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      const transaction = db.transaction(name, mode);
      const request = work(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });

  const loadIdentity = async (): Promise<Identity> => {
    const read = () => run<Identity | undefined>('identity', 'readonly', (s) => s.get('me'));
    const known = await read();
    if (known) return known;
    const created = await createIdentity();
    // Another tab may have been faster. `add` keeps the first one.
    await run('identity', 'readwrite', (s) => s.add(created, 'me')).catch(() => undefined);
    return (await read()) ?? created;
  };
  let identity: Promise<Identity> | null = null;

  return {
    identity: () => {
      identity ??= loadIdentity();
      return identity;
    },
    devices: () => run<TrustedDevice[]>('devices', 'readonly', (s) => s.getAll()),
    device: (key) => run<TrustedDevice | undefined>('devices', 'readonly', (s) => s.get(key)),
    save: async (device) => {
      await run('devices', 'readwrite', (s) => s.put(device));
    },
    forget: async (key) => {
      await run('devices', 'readwrite', (s) => s.delete(key));
    },
  };
}

function memoryStore(): Store {
  const devices = new Map<string, TrustedDevice>();
  const identity = createIdentity();
  return {
    identity: () => identity,
    devices: async () => [...devices.values()],
    device: async (key) => devices.get(key),
    save: async (device) => {
      devices.set(device.key, device);
    },
    forget: async (key) => {
      devices.delete(key);
    },
  };
}
