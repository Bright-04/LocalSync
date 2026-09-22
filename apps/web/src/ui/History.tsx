import { useEffect, useState } from 'react';
import { formatBytes } from '../lib/format.ts';
import {
  clearHistory,
  type HistoryEntry,
  isHistoryOn,
  loadHistory,
  setHistoryOn,
} from '../lib/history.ts';
import { LongList } from './LongList.tsx';
import { Notice } from './Notice.tsx';
import { checkbox, checkboxLabel, pageTitle, quietButton } from './styles.ts';

const RESULT = { done: '', failed: ' · Failed', cancelled: ' · Stopped early' };

export function History() {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [on, setOn] = useState(isHistoryOn);
  useEffect(() => void loadHistory().then(setEntries), []);

  return (
    <main className="mx-auto max-w-2xl space-y-6">
      <header>
        <h2 className={pageTitle}>History</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Names and sizes only, kept in this browser. The files are where you saved them.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-foreground">
        <label className={checkboxLabel}>
          <input
            type="checkbox"
            className={checkbox}
            checked={on}
            onChange={(event) => {
              setOn(event.target.checked);
              setHistoryOn(event.target.checked);
            }}
          />
          Keep a history
        </label>
        {entries && entries.length > 0 && (
          <button
            type="button"
            className={quietButton}
            onClick={() => void clearHistory().then(() => setEntries([]))}
          >
            Clear history
          </button>
        )}
      </div>

      {entries?.length === 0 && (
        <Notice title="Nothing here yet">Finished transfers appear here.</Notice>
      )}
      {entries && entries.length > 0 && (
        <LongList items={entries}>
          {({ at, direction, peerName, title, files, size, state }) => (
            <li className="py-3">
              <p className="truncate font-bold text-heading" title={title}>
                {title}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {direction === 'send' ? 'To' : 'From'} {peerName}
                {files > 1 && ` · ${files.toLocaleString()} files`} · {formatBytes(size)} ·{' '}
                {new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                {RESULT[state]}
              </p>
            </li>
          )}
        </LongList>
      )}
    </main>
  );
}
