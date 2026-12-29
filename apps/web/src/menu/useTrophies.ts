import { useEffect, useRef, useState } from 'react';
import { play } from './sound.ts';
import { type TrophyId, trophyIds, winTrophy, wonTrophies } from './trophies.ts';

const TOAST_MS = 3600;

/** Gives a trophy for each thing that has happened, and announces them one by one. */
export function useTrophies(happened: Record<TrophyId, boolean>, canShow: boolean) {
  const [won, setWon] = useState(wonTrophies);
  const [queue, setQueue] = useState<TrophyId[]>([]);
  const [toast, setToast] = useState<TrophyId | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const fresh = trophyIds.filter((id) => happened[id] && !won.includes(id) && winTrophy(id));
    if (fresh.length > 0) setQueue((current) => [...current, ...fresh]);
    if (trophyIds.some((id) => happened[id] && !won.includes(id))) setWon(wonTrophies());
  });

  const [next] = queue;
  useEffect(() => {
    if (!canShow || toast || !next) return;
    setQueue((current) => current.slice(1));
    setToast(next);
    play('trophy');
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, [canShow, toast, next]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return { won, toast: canShow ? toast : null };
}
