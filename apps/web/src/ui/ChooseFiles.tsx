import { useState } from 'react';
import { formatBytes } from '../lib/format.ts';
import type { ItemView } from '../lib/items.ts';
import { baseName, type Chosen } from '../lib/receiving.ts';
import { LongList } from './LongList.tsx';
import { primaryButton, quietButton, textInput } from './styles.ts';

/** Asks which files to receive, and under which names. */
export function ChooseFiles({
  files,
  onAnswer,
}: {
  files: ItemView['files'];
  onAnswer: (chosen: Chosen) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const [names, setNames] = useState<ReadonlyMap<number, string>>(new Map());
  const count = files.length - excluded.size;

  const accept = () => {
    const chosen = new Map<number, string | null>();
    for (const index of files.keys()) {
      if (!excluded.has(index)) chosen.set(index, names.get(index)?.trim() || null);
    }
    onAnswer(chosen);
  };

  const toggle = (index: number) => {
    const next = new Set(excluded);
    if (!next.delete(index)) next.add(index);
    setExcluded(next);
  };

  return (
    <div className="mt-4 space-y-3">
      {choosing && (
        <div className="rounded-xl bg-black/30 p-3">
          {files.length > 1 && (
            <label className="mb-2 flex items-center gap-3 text-sm text-slate-300">
              <input
                type="checkbox"
                className="size-5 accent-indigo-500"
                checked={excluded.size === 0}
                onChange={() =>
                  setExcluded(excluded.size === 0 ? new Set(files.keys()) : new Set())
                }
              />
              All files
            </label>
          )}
          <LongList items={files}>
            {({ path, size }, index) => {
              const folder = path.slice(0, path.length - baseName(path).length);
              return (
                <li className="flex items-center gap-3 py-2">
                  {files.length > 1 && (
                    <input
                      type="checkbox"
                      aria-label={`Receive ${path}`}
                      className="size-5 shrink-0 accent-indigo-500"
                      checked={!excluded.has(index)}
                      onChange={() => toggle(index)}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {folder && <p className="truncate text-xs text-slate-400">{folder}</p>}
                    <input
                      aria-label={`Name for ${path}`}
                      className={`${textInput} px-2 py-1.5 text-sm`}
                      value={names.get(index) ?? baseName(path)}
                      disabled={excluded.has(index)}
                      onChange={(event) => setNames(new Map(names).set(index, event.target.value))}
                    />
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">{formatBytes(size)}</span>
                </li>
              );
            }}
          </LongList>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryButton} disabled={count === 0} onClick={accept}>
          {excluded.size === 0 ? 'Accept' : `Accept ${count} of ${files.length}`}
        </button>
        <button type="button" className={quietButton} onClick={() => onAnswer(new Map())}>
          Decline
        </button>
        {!choosing && (
          <button type="button" className={quietButton} onClick={() => setChoosing(true)}>
            {files.length > 1 ? 'Choose or rename' : 'Rename'}
          </button>
        )}
      </div>
    </div>
  );
}
