/** Highlighter name, label and file extension. The empty name is plain text. */
const LANGUAGES: readonly (readonly [name: string, label: string, extension: string])[] = [
  ['', 'Plain text', 'txt'],
  ['bash', 'Bash', 'sh'],
  ['c', 'C', 'c'],
  ['cpp', 'C++', 'cpp'],
  ['csharp', 'C#', 'cs'],
  ['css', 'CSS', 'css'],
  ['diff', 'Diff', 'diff'],
  ['go', 'Go', 'go'],
  ['java', 'Java', 'java'],
  ['javascript', 'JavaScript', 'js'],
  ['json', 'JSON', 'json'],
  ['kotlin', 'Kotlin', 'kt'],
  ['markdown', 'Markdown', 'md'],
  ['php', 'PHP', 'php'],
  ['python', 'Python', 'py'],
  ['ruby', 'Ruby', 'rb'],
  ['rust', 'Rust', 'rs'],
  ['sql', 'SQL', 'sql'],
  ['swift', 'Swift', 'swift'],
  ['typescript', 'TypeScript', 'ts'],
  ['xml', 'HTML / XML', 'html'],
  ['yaml', 'YAML', 'yaml'],
];

export const languageOptions = LANGUAGES.map(([name, label]) => ({ name, label }));

/** Null for a language this page does not know, which is then shown as plain text. */
export function labelOf(language: string): string | null {
  return LANGUAGES.find(([name]) => name === language)?.[1] ?? null;
}

export function extensionOf(language: string): string {
  return LANGUAGES.find(([name]) => name === language)?.[2] ?? 'txt';
}
