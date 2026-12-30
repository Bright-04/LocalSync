import { useSyncExternalStore } from 'react';

/** Three background colours for a light system setting, then three for a dark one. */
export const COLOURS = {
  Blue: ['#050a52', '#0d4f9c', '#0b78b0', '#02042c', '#07305f', '#065474'],
  Violet: ['#1a0a4c', '#55309a', '#8247a8', '#0c0428', '#2f1a5c', '#4d2868'],
  Teal: ['#02262c', '#07605f', '#0b786f', '#011316', '#043a3a', '#075049'],
  Amber: ['#331500', '#7d430c', '#955510', '#1a0a00', '#4d2806', '#613609'],
  Red: ['#2e0310', '#86203a', '#a8364f', '#180108', '#521022', '#6a2032'],
  Graphite: ['#12161c', '#454d58', '#5f6873', '#080a0d', '#272c33', '#3a4048'],
} as const satisfies Record<string, readonly string[]>;

export type ColourName = keyof typeof COLOURS;

/** January to December. */
const MONTHS: readonly ColourName[] = [
  'Graphite',
  'Red',
  'Teal',
  'Violet',
  'Teal',
  'Violet',
  'Blue',
  'Amber',
  'Violet',
  'Amber',
  'Graphite',
  'Blue',
];

export interface Settings {
  sound: boolean;
  moving: boolean;
  colour: ColourName | 'Month';
}

const KEY = 'localsync-menu';

function load(): Settings {
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    // Damaged settings are not worth an error.
  }
  const { sound, moving, colour } = saved;
  return {
    sound: sound !== false,
    moving: moving !== false,
    colour: colour && Object.hasOwn(COLOURS, colour) ? colour : 'Month',
  };
}

let settings = load();
const listeners = new Set<() => void>();

export const getSettings = (): Settings => settings;

export function changeSettings(change: Partial<Settings>): void {
  settings = { ...settings, ...change };
  localStorage.setItem(KEY, JSON.stringify(settings));
  for (const listener of listeners) listener();
}

export const useSettings = (): Settings =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, getSettings);

export function shadesOf(colour: Settings['colour'], dark: boolean): readonly string[] {
  const name = colour === 'Month' ? (MONTHS[new Date().getMonth()] ?? 'Blue') : colour;
  return COLOURS[name].slice(dark ? 3 : 0, dark ? 6 : 3);
}

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const darkSystem = matchMedia('(prefers-color-scheme: dark)');
