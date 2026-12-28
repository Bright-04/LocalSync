import {
  File,
  FileArchive,
  FileCode,
  Files,
  FileText,
  Film,
  Folder,
  Image,
  type LucideIcon,
  Music,
  Type,
} from 'lucide-react';
import type { ItemView } from '../lib/items.ts';

const KINDS: [pattern: RegExp, icon: LucideIcon, color: string][] = [
  [/\.(avif|bmp|gif|heic|heif|jpe?g|png|svg|webp)$/i, Image, 'text-kind-media'],
  [/\.(avi|m4v|mkv|mov|mp4|webm)$/i, Film, 'text-kind-media'],
  [/\.(aac|flac|m4a|mp3|ogg|opus|wav)$/i, Music, 'text-kind-media'],
  [/\.pdf$/i, FileText, 'text-kind-pdf'],
  [/\.(csv|docx?|md|odt|pptx?|rtf|txt|xlsx?)$/i, FileText, 'text-kind-document'],
  [/\.(7z|gz|rar|tar|zip)$/i, FileArchive, 'text-kind-other'],
  [
    /\.(c|cpp|cs|css|go|html|java|jsx?|json|py|rs|sh|tsx?|xml|ya?ml)$/i,
    FileCode,
    'text-kind-other',
  ],
];

function kindOf({ text, files }: Pick<ItemView, 'text' | 'files'>): [LucideIcon, string] {
  if (text) return [Type, 'text-kind-document'];
  const path = files[0]?.path ?? '';
  if (files.length > 1) return [path.includes('/') ? Folder : Files, 'text-kind-document'];
  const kind = KINDS.find(([pattern]) => pattern.test(path));
  return kind ? [kind[1], kind[2]] : [File, 'text-kind-other'];
}

/** Decoration: the name beside it says the same. */
export function KindIcon({ item }: { item: Pick<ItemView, 'text' | 'files'> }) {
  const [Icon, color] = kindOf(item);
  return (
    <span className="sq sq-tile flex size-11 shrink-0 items-center justify-center">
      <Icon aria-hidden="true" className={`size-5 ${color}`} />
    </span>
  );
}
