import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { loadName } from '../lib/device.ts';
import { sharePhotos } from '../lib/photos.ts';
import { Session, type ShareRole, type Snapshot } from '../lib/session.ts';
import type { ItemActions } from './ItemList.tsx';

const EMPTY: Snapshot = { me: '', room: 'connecting', peers: [], items: [] };
const noSubscription = () => () => {};

/** What to join. A new object means joining again, so keep it between renders. */
export interface Joining {
  code: string;
  pin?: string | null;
  role?: ShareRole;
}

/** Stays in the room for as long as the component is on the page. */
export function useSession(joining: Joining) {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    const { code, pin, role } = joining;
    const next = new Session(code, loadName(), pin ?? null, role ?? null);
    setSession(next);
    return () => next.leave();
  }, [joining]);

  const snapshot = useSyncExternalStore(
    session?.subscribe ?? noSubscription,
    session?.getSnapshot ?? (() => EMPTY),
  );
  const actions = useMemo<ItemActions | null>(
    () =>
      session && {
        answer: (id, chosen) => session.answer(id, chosen),
        cancel: (id) => session.cancel(id),
        remove: (id) => session.remove(id),
        saveFile: (id, index) => session.saveFile(id, index),
        saveZip: (id) => session.saveZip(id),
        sharePhotos: async (id) => sharePhotos(await session.photos(id)),
      },
    [session],
  );
  return { ...snapshot, session, actions };
}

/** The browser asks before it closes or reloads the page. */
export function useLeaveWarning(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [active]);
}
