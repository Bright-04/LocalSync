export const TROPHIES = {
  connect: ['First contact', 'Connect a device'],
  send: ['Look, no cloud', 'Send something'],
  verify: ['Trust issues', 'Verify a device'],
  receive: ['Special delivery', 'Receive something'],
} as const satisfies Record<string, readonly [name: string, how: string]>;

export type TrophyId = keyof typeof TROPHIES;
export const trophyIds = Object.keys(TROPHIES) as TrophyId[];

const KEY = 'localsync-trophies';

export function wonTrophies(): TrophyId[] {
  const saved = (localStorage.getItem(KEY) ?? '').split(' ');
  return trophyIds.filter((id) => saved.includes(id));
}

/** Returns false when it was won before. */
export function winTrophy(id: TrophyId): boolean {
  const won = wonTrophies();
  if (won.includes(id)) return false;
  localStorage.setItem(KEY, [...won, id].join(' '));
  return true;
}
