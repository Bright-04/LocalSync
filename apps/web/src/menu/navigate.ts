/** Marks the step in the browser's history that an open panel makes. */
const STEP = { panel: true };

export const isStep = (state: unknown): boolean =>
  (state as { panel?: boolean } | null)?.panel === true;

export const pushStep = (): void => history.pushState(STEP, '');

/**
 * Changes the part of the address after `#`, which decides what is connected.
 *
 * When a panel is open, its step stays the last one, so that Back closes the
 * panel first. Tells the page at once, unlike setting `location.hash`.
 */
export function goTo(place: string): void {
  const address = `#${place}`;
  if (location.hash === address) return;
  if (isStep(history.state)) {
    history.replaceState(null, '', address);
    history.pushState(STEP, '');
  } else {
    history.pushState(null, '', address);
  }
  dispatchEvent(new HashChangeEvent('hashchange'));
}
