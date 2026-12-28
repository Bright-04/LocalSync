import { common, createLowlight } from 'lowlight';

/** Loaded on demand, because most visits never show code. */
export type Highlighted = ReturnType<ReturnType<typeof createLowlight>['highlight']>;

const lowlight = createLowlight(common);

export function highlight(code: string, language: string): Highlighted | null {
  return lowlight.registered(language) ? lowlight.highlight(language, code) : null;
}
