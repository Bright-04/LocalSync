import { useEffect, useState, useSyncExternalStore } from 'react';
import { loadName } from '../lib/device.ts';
import { Session, type ShareRole, type Snapshot } from '../lib/session.ts';

const EMPTY: Snapshot = { me: '', room: 'connecting', peers: [], items: [] };
const noSubscription = () => () => {};

/** What to join. A new object means joining again, so keep it between renders. */
export interface Joining {
  code: string;
  pin?: string | null;
  role?: ShareRole;
}

/** Stays in the room until `joining` changes. Null means that nothing is connected. */
export function useSession(joining: Joining | null) {
  const [joined, setJoined] = useState<{ joining: Joining; session: Session } | null>(null);
  useEffect(() => {
    if (!joining) return;
    const { code, pin, role } = joining;
    const session = new Session(code, loadName(), pin ?? null, role ?? null);
    setJoined({ joining, session });
    return () => session.leave();
  }, [joining]);

  // Until the effect has run, this is still the session of the room before.
  const session = joined && joined.joining === joining ? joined.session : null;
  const snapshot = useSyncExternalStore(
    session?.subscribe ?? noSubscription,
    session?.getSnapshot ?? (() => EMPTY),
  );
  return { ...snapshot, session };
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
