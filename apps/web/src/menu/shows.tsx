import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { calm } from './settings.ts';
import { play } from './sound.ts';

const BOOT_MS = 3450;
const LOGO_MS = 1950;
/** Without movement there is less to look at. */
const STILL_MS = 900;
/** The line of light appears as the words fade out. */
export const RISE_DELAY_MS = 1550;

/** Any key ends a show, except those that people press for something else. */
function useSkip(skip: () => void, after: number): void {
  const latest = useRef(skip);
  useEffect(() => {
    latest.current = skip;
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(), calm.matches ? STILL_MS : after);
    const onKey = (event: KeyboardEvent) => {
      if (/^(Tab|Shift|Control|Alt|Meta|F\d+)$/.test(event.key)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) latest.current();
    };
    addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(timer);
      removeEventListener('keydown', onKey, true);
    };
  }, [after]);
}

/** Night, the maker's name, and then the waves rise behind the menu. */
export function Boot({ onEnd }: { onEnd: () => void }) {
  useSkip(onEnd, BOOT_MS);
  useEffect(() => play('boot'), []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a key press does the same
    // biome-ignore lint/a11y/useKeyWithClickEvents: see useSkip
    <div data-testid="boot" className="absolute inset-0 overflow-hidden" onClick={onEnd}>
      <div className="night" />
      <div className="maker">
        <span>Couch Computer Entertainment</span>
      </div>
    </div>
  );
}

const SHINE = [
  ['#8fd400', '62vmin', '34vmax', '6vmin', '0s'],
  ['#ffb000', '50vmin', '26vmax', '-14vmin', '0.1s'],
  ['#22c3e6', '56vmin', '30vmax', '18vmin', '0.17s'],
  ['#ff6fae', '44vmin', '24vmax', '-4vmin', '0.26s'],
] as const;

/** Celebrates a new connection. */
export function Logo({ onEnd }: { onEnd: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const end = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(onEnd, 220);
  };
  useSkip(end, LOGO_MS);
  useEffect(() => play('logo'), []);
  return (
    <div
      data-testid="logo"
      aria-hidden="true"
      className="logo"
      data-leaving={leaving || undefined}
      onClick={end}
    >
      {SHINE.map(([shine, size, across, down, later]) => (
        <i
          key={shine}
          style={
            {
              '--shine': shine,
              '--size': size,
              '--across': across,
              '--down': down,
              '--later': later,
            } as CSSProperties
          }
        />
      ))}
      <svg
        viewBox="0 0 124 38"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M6 4V24C6 32 8 34 16 34H34M74 4H56C49 4 47 6 47 11.500S49 19 56 19H65C72 19 74 21 74 26.500S72 34 65 34H47M89 34V12C89 6 91 4 98 4H109C116 4 118 6 118 12S116 20 109 20H89" />
      </svg>
      <p>LocalSync Portable</p>
    </div>
  );
}
