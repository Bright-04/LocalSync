import { useCallback, useEffect, useState } from 'react';
import { loadHistory, type SavedEntry, watchHistory } from '../lib/history.ts';
import { type TrustedDevice, trustStore } from '../lib/trust.ts';

/** Devices that this browser recognises. Loads again when `version` changes. */
export function useSavedDevices(version: string) {
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const load = useCallback(async () => setDevices(await (await trustStore()).devices()), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the reason to load
  useEffect(() => void load(), [load, version]);

  const forget = useCallback(
    async (key: string) => {
      await (await trustStore()).forget(key);
      await load();
    },
    [load],
  );
  return { devices, forget };
}

export function useHistory(): SavedEntry[] {
  const [entries, setEntries] = useState<SavedEntry[]>([]);
  useEffect(() => {
    const load = () => void loadHistory().then(setEntries);
    load();
    return watchHistory(load);
  }, []);
  return entries;
}

export function useMedia(query: MediaQueryList): boolean {
  const [matches, setMatches] = useState(query.matches);
  useEffect(() => {
    const update = () => setMatches(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return matches;
}
