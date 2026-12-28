import { deviceName } from '@localsync/protocol';

const KEY = 'localsync-name';

export function loadName(): string {
  return localStorage.getItem(KEY) ?? defaultName();
}

export function saveName(name: string): void {
  localStorage.setItem(KEY, deviceName(name));
}

function defaultName(): string {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return 'iPhone';
  // iPadOS reports itself as a Mac, but no Mac has a touch screen.
  if (/iPad/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(agent)) return 'Android device';
  if (/Windows/.test(agent)) return 'Windows PC';
  if (/Mac/.test(agent)) return 'Mac';
  if (/CrOS/.test(agent)) return 'Chromebook';
  if (/Linux/.test(agent)) return 'Linux PC';
  return 'My device';
}

/** Kept for this tab only, so that a reload does not ask again. */
const pinKey = (code: string) => `localsync-pin-${code}`;

export function loadPin(code: string): string | null {
  return sessionStorage.getItem(pinKey(code));
}

export function savePin(code: string, pin: string): void {
  sessionStorage.setItem(pinKey(code), pin);
}
