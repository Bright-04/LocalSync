const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** Tall enough for a thumb, and visibly pressed. */
const button = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 font-bold active:opacity-70 disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`;

export const primaryButton = `sq sq-primary ${button} px-5 py-2 text-on-primary`;
export const quietButton = `sq sq-quiet ${button} px-4 py-2 text-sm text-primary`;
/** For rows and card corners, where an outline would add clutter. */
export const plainButton = `${button} shrink-0 px-2 text-sm text-primary hover:underline`;
export const link = `text-primary underline underline-offset-2 ${focusRing}`;

// Below 16px, iPhones zoom the page when a field gets focus.
export const textInput = `sq-simple sq-field min-h-11 w-full px-3 py-2 text-base text-foreground placeholder:text-muted-foreground disabled:opacity-50 ${focusRing}`;
export const checkbox = `size-5 shrink-0 cursor-pointer accent-primary ${focusRing}`;
export const checkboxLabel =
  'flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground';
export const fieldLabel = 'block text-sm font-bold text-foreground';

export const dialogBox = 'sq-simple sq-card m-auto p-5 text-foreground backdrop:bg-black/60 sm:p-6';
export const pageTitle = 'text-2xl font-bold tracking-tight text-balance text-heading';
export const sectionTitle = 'text-lg font-bold text-heading';
