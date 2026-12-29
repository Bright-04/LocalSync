import { useEffect, useState } from 'react';
import { Silver } from './icons.tsx';
import { TROPHIES, type TrophyId } from './trophies.ts';

/** What sits at the edges of the screen, around the menu. */

const now = () =>
  new Date().toLocaleString([], {
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function Clock() {
  const [time, setTime] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setTime(now()), 5000);
    return () => clearInterval(timer);
  }, []);
  return <time className="clock">{time}</time>;
}

/** Goes away once the person has moved through the menu. */
export function Hint({ learned }: { learned: boolean }) {
  return (
    <p className="hint" data-learned={learned || undefined}>
      <span className="touch">Swipe to move, tap to open</span>
      <span className="keys">
        <kbd>←↑↓→</kbd>Move<kbd>Enter</kbd>Open<kbd>Esc</kbd>Back
      </span>
    </p>
  );
}

export function TrophyToast({ id }: { id: TrophyId }) {
  const [name] = TROPHIES[id];
  return (
    <div className="trophy" role="status">
      <Silver name="trophy" />
      <span className="text-base leading-tight">
        <span className="block text-sm">You have earned a trophy</span>
        <strong className="font-medium">{name}</strong>
      </span>
    </div>
  );
}
