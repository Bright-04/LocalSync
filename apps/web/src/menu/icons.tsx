import type { ItemView } from '../lib/items.ts';

/** Our own solid drawings, on a grid of 24. */
const SHAPES = {
  laptop:
    'M5 5h14a1.5 1.5 0 0 1 1.5 1.5V16h-17V6.5A1.5 1.5 0 0 1 5 5ZM5.5 7v7h13V7ZM1.5 17.2h21v.6a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7Z',
  smartphone:
    'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM7.8 4.6v12.2h8.4V4.6ZM11 18.4h2V20h-2Z',
  tablet:
    'M5 2h14a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM5 4.4v13h14v-13ZM11 18.8h2v1.6h-2Z',
  monitor:
    'M3.5 3h17A1.5 1.5 0 0 1 22 4.5v11a1.5 1.5 0 0 1-1.5 1.5H14v2h3v2H7v-2h3v-2H3.5A1.5 1.5 0 0 1 2 15.5v-11A1.5 1.5 0 0 1 3.5 3ZM4 5v10h16V5Z',
  'monitor-smartphone':
    'M3.5 4H16a1.5 1.5 0 0 1 1.5 1.5V7.5h-2.2V6.2H4.2V14h8.3v2H2V5.5A1.5 1.5 0 0 1 3.5 4ZM1 17.2h11.5V19.5h-10A1.5 1.5 0 0 1 1 18ZM15.5 9h6a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-6a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 15.5 9ZM15.8 11v6.6h5.4V11Z',
  send: 'M1.5 11.6 22.5 2.5 18 21.5 11.6 16.7 8.4 21V14.9L17.6 6.6 6.3 13.7Z',
  'arrow-down-up': 'M7 3l5.2 5.8H9V18.5H5V8.8H1.8ZM17 21l-5.2-5.8H15V5.5h4v9.7h3.2Z',
  settings:
    'M8.5 4h7A1.5 1.5 0 0 1 17 5.5V7h3.5A1.5 1.5 0 0 1 22 8.5V12h-7.5v-1.2h-5V12H2V8.5A1.5 1.5 0 0 1 3.5 7H7V5.5A1.5 1.5 0 0 1 8.5 4ZM9 5.9V7h6V5.9ZM2 13.4h7.5V15h5v-1.6H22v5.1a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5Z',
  'qr-code':
    'M3 3h8v8H3ZM5.2 5.2v3.6h3.6V5.2ZM13 3h8v8h-8ZM15.2 5.2v3.6h3.6V5.2ZM3 13h8v8H3ZM5.2 15.2v3.6h3.6v-3.6ZM13 13h3v3h-3ZM18 13h3v3h-3ZM15.6 16.2h2.8v2.2h-2.8ZM13 18.4h2.6V21H13ZM18.4 18.4H21V21h-2.6Z',
  keyboard:
    'M3.5 5h17A1.5 1.5 0 0 1 22 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17.5v-11A1.5 1.5 0 0 1 3.5 5ZM5 8v2h2V8ZM9 8v2h2V8ZM13 8v2h2V8ZM17 8v2h2V8ZM5 12v2h2v-2ZM9 12v2h2v-2ZM13 12v2h2v-2ZM17 12v2h2v-2ZM8 15.6V17h8v-1.4Z',
  'file-text':
    'M6 2h8.2L20 7.8V20.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-17A1.5 1.5 0 0 1 6 2ZM13 3.9V9h5.1ZM7.5 12v1.6H17V12ZM7.5 15.8v1.6H17v-1.6Z',
  folder:
    'M3.5 4H9l2 2.5h9.5A1.5 1.5 0 0 1 22 8v10.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-13A1.5 1.5 0 0 1 3.5 4Z',
  'folder-down':
    'M3.5 4H9l2 2.5h9.5A1.5 1.5 0 0 1 22 8v10.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-13A1.5 1.5 0 0 1 3.5 4ZM10.9 9v4.2H8.3L12 17.6l3.7-4.4h-2.6V9Z',
  type: 'M4 4h16v4.8h-2.3V6.7h-4.3v10.8h2.5V20H8.1v-2.5h2.5V6.7H6.3v2.1H4Z',
  'shield-check':
    'M12 2l8.5 3v6.5c0 5-3.5 8.7-8.5 10.5-5-1.8-8.5-5.5-8.5-10.5V5ZM10.9 15.8l5.9-5.9-1.6-1.6-4.3 4.3-2-2-1.6 1.6Z',
  trophy:
    'M7 3h10v2h4v3c0 2.6-1.7 4.4-4.3 4.7-.8 1.5-2 2.5-3.5 2.9V18H16v3H8v-3h2.8v-2.4c-1.5-.4-2.7-1.4-3.5-2.9C4.7 12.4 3 10.6 3 8V5h4ZM5 7v1c0 1.2.7 2 1.9 2.4C7 9.5 7 8 7 7ZM19 7h-2c0 1 0 2.5.1 3.4C18.3 10 19 9.2 19 8Z',
  palette:
    'M12 2.5c5.5 0 10 3.8 10 8.6 0 3-2.4 4.9-5.2 4.9H15c-1.3 0-1.9 1.4-1.1 2.4.9 1.2.2 3.1-1.9 3.1-5.5 0-10-4.2-10-9.5s4.5-9.5 10-9.5ZM7 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM10 5.8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM15 6.3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z',
  image:
    'M4 3.5h16A1.5 1.5 0 0 1 21.5 5v14a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 19V5A1.5 1.5 0 0 1 4 3.5ZM4.5 17.8h15L14.5 10l-3.8 5-2.2-2.5ZM8 6.5a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z',
  waves:
    'M1.5 9.5C6 4 9 5 12 8s6 4 10.5-1.5v4.2C18 16 15 15 12 12S6 8 1.5 13.7ZM1.5 16.5C6 11 9 12 12 15s6 4 10.5-1.5v4.2C18 23 15 22 12 19s-6-4-10.5 1.7Z',
  lock: 'M7 10V8a5 5 0 0 1 10 0v2h.5A1.5 1.5 0 0 1 19 11.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-8A1.5 1.5 0 0 1 6.500 10ZM9.300 10h5.400V8a2.700 2.700 0 0 0-5.400 0ZM11 14v3.500h2V14Z',
} as const;

/** Drawings that are lines, with their width. */
const LINES = {
  link: ['M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8', 3.2],
  update: [
    'M3 12a9 9 0 0 1 15.5-6.2L21 8M21 2.5V8h-5.5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21.5V16h5.5',
    3,
  ],
  power: ['M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0', 3.2],
  bin: ['M4 6.5h16M9 6V3.5h6V6M6 6.5l1 14h10l1-14M10 11v5.500M14 11v5.500', 2.6],
  clock: ['M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18M12 7.500V12l3.500 2', 2.8],
  sound: ['M16.5 9a4.5 4.5 0 0 1 0 6M19 6a9 9 0 0 1 0 12', 2.4, 'M2.5 9H7l6-5v16l-6-5H2.500Z'],
} as const satisfies Record<string, readonly [line: string, width: number, shape?: string]>;

export type SilverName = keyof typeof SHAPES | keyof typeof LINES;

/** The silver of all icons. Once per page. */
export function SilverPaint() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <linearGradient id="silver" x2=".25" y2="1">
        <stop stopColor="#fff" />
        <stop offset=".55" stopColor="#f1f3f6" />
        <stop offset="1" stopColor="#cfd6df" />
      </linearGradient>
    </svg>
  );
}

/** Decoration: the name beside it says the same. */
export function Silver({ name }: { name: SilverName }) {
  const line = name in LINES ? LINES[name as keyof typeof LINES] : null;
  const shape = line ? line[2] : SHAPES[name as keyof typeof SHAPES];
  return (
    <svg viewBox="0 0 24 24" className="silver" aria-hidden="true" strokeLinecap="round">
      {(['shadow', 'light'] as const).map((layer) => (
        <g key={layer} className={layer} strokeLinejoin="round">
          {shape && (
            <path
              d={shape}
              fillRule="evenodd"
              fill={layer === 'light' ? 'url(#silver)' : '#001338'}
            />
          )}
          {line && (
            <path
              d={line[0]}
              fill="none"
              strokeWidth={line[1]}
              stroke={layer === 'light' ? '#f1f3f6' : '#001338'}
            />
          )}
        </g>
      ))}
    </svg>
  );
}

/** The other device only tells its name, so this is a guess. */
export function deviceIcon(name: string): SilverName {
  if (/ipad|tablet|galaxy tab/i.test(name)) return 'tablet';
  if (/phone|android|pixel|galaxy|redmi|xiaomi/i.test(name)) return 'smartphone';
  if (/laptop|book|thinkpad/i.test(name)) return 'laptop';
  if (/pc|desktop|imac|mac|linux|windows/i.test(name)) return 'monitor';
  return 'monitor-smartphone';
}

const DOCUMENT = '#1f6fe5';
const KINDS: [pattern: RegExp, icon: SilverName, tint: string][] = [
  [/\.(avif|bmp|gif|heic|heif|jpe?g|png|svg|webp)$/i, 'image', '#7a45d0'],
  [/\.(avi|m4v|mkv|mov|mp4|webm)$/i, 'image', '#7a45d0'],
  [/\.(aac|flac|m4a|mp3|ogg|opus|wav)$/i, 'sound', '#7a45d0'],
  [/\.pdf$/i, 'file-text', '#b8325a'],
  [/\.(csv|docx?|md|odt|pptx?|rtf|txt|xlsx?)$/i, 'file-text', DOCUMENT],
  [/\.(7z|gz|rar|tar|zip)$/i, 'folder', '#01776a'],
];

export function kindOf({ text, files }: Pick<ItemView, 'text' | 'files'>): [SilverName, string] {
  if (text) return ['type', DOCUMENT];
  if (files.length > 1) return ['folder', DOCUMENT];
  return kindOfName(files[0]?.path ?? '');
}

export function kindOfName(name: string): [SilverName, string] {
  const kind = KINDS.find(([pattern]) => pattern.test(name));
  return kind ? [kind[1], kind[2]] : ['file-text', '#01776a'];
}
