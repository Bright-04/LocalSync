import { memo, useState } from 'react';
import { formatBytes, formatDuration } from '../lib/format.ts';
import { type FileView, type ItemView, isFinished, titleOf } from '../lib/items.ts';
import { extensionOf } from '../lib/languages.ts';
import { canSharePhotos, mediaType } from '../lib/photos.ts';
import type { Chosen } from '../lib/receiving.ts';
import { ChooseFiles } from './ChooseFiles.tsx';
import { LongList } from './LongList.tsx';
import { quietButton } from './styles.ts';
import { TextContent } from './TextContent.tsx';

export interface ItemActions {
  answer: (id: string, chosen: Chosen) => void;
  cancel: (id: string) => void;
  remove: (id: string) => void;
  saveFile: (id: string, index: number) => void;
  saveZip: (id: string) => void;
  /** Rejects with an error that can be shown. */
  sharePhotos: (id: string) => Promise<void>;
}

export function ItemList({ items, actions }: { items: ItemView[]; actions: ItemActions }) {
  const finished = items.filter(({ state }) => isFinished(state));
  return (
    <section aria-labelledby="items">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="items" className="font-semibold text-white">
          Shared items
        </h2>
        {finished.length > 0 && (
          <button
            type="button"
            className={quietButton}
            onClick={() => {
              for (const { id } of finished) actions.remove(id);
            }}
          >
            Clear finished
          </button>
        )}
      </div>

      <ul className="space-y-3">
        {items.map((item) => (
          <ItemCard key={item.id} item={item} actions={actions} />
        ))}
      </ul>
    </section>
  );
}

const ItemCard = memo(function ItemCard({
  item,
  actions,
}: {
  item: ItemView;
  actions: ItemActions;
}) {
  const { id, files, text, state } = item;
  const receiving = item.direction === 'receive';
  const asking = receiving && state === 'offered';
  const percent = percentOf(item);
  const title = titleOf(item);
  const done = receiving ? files.filter((file) => file.state === 'done') : [];
  // In a chosen folder they are already where they belong.
  const received = item.savedTo ? 0 : done.length;
  const hasPhotos = canSharePhotos && done.some(({ path }) => mediaType(path));
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <li className="rounded-2xl border border-white/10 bg-white/5 p-5" data-state={state}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate font-medium text-white" title={title}>
            {title}
          </p>
          <p className="mt-1 text-sm text-slate-400">
            {receiving ? 'From' : 'To'} {item.peerName}
            {files.length > 1 && ` · ${files.length.toLocaleString()} files`} ·{' '}
            {formatBytes(item.size)}
          </p>
          <p className={`mt-1 text-sm ${state === 'failed' ? 'text-rose-400' : 'text-slate-300'}`}>
            {describe(item, percent)}
          </p>
        </div>

        {!asking && (
          <div className="flex flex-wrap gap-2">
            {isFinished(state) && hasPhotos && (
              <button
                type="button"
                className={quietButton}
                onClick={() => {
                  setProblem(null);
                  actions.sharePhotos(id).catch((error: Error) => setProblem(error.message));
                }}
              >
                Save to Photos
              </button>
            )}
            {received === 1 && files.length === 1 && (
              <button type="button" className={quietButton} onClick={() => actions.saveFile(id, 0)}>
                Save again
              </button>
            )}
            {isFinished(state) && received > 0 && files.length > 1 && (
              <button type="button" className={quietButton} onClick={() => actions.saveZip(id)}>
                Save as ZIP
              </button>
            )}
            {isFinished(state) ? (
              <button type="button" className={quietButton} onClick={() => actions.remove(id)}>
                Remove
              </button>
            ) : (
              <button type="button" className={quietButton} onClick={() => actions.cancel(id)}>
                Cancel
              </button>
            )}
          </div>
        )}
      </div>

      {problem && (
        <p role="alert" className="mt-3 text-sm text-rose-400">
          {problem}
        </p>
      )}

      {asking && <ChooseFiles files={files} onAnswer={(chosen) => actions.answer(id, chosen)} />}

      {text?.content != null && (
        <TextContent
          content={text.content}
          language={text.language}
          name={`text.${extensionOf(text.language)}`}
        />
      )}

      {(state === 'active' || state === 'interrupted') && (
        <div
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-label={`${title} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div
            className={`h-full ${state === 'active' ? 'bg-indigo-500' : 'bg-amber-400'}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}

      {!asking && files.length > 1 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-slate-300">Show files</summary>
          <div className="mt-2">
            <LongList items={files}>
              {(file, index) => (
                <li className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 truncate" title={file.path}>
                    {file.path}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">{fileStatus(file, state)}</span>
                  {received > 0 && file.state === 'done' && (
                    <button
                      type="button"
                      aria-label={`Save ${file.path}`}
                      className="shrink-0 rounded px-2 py-1 text-xs font-medium text-indigo-300 hover:bg-white/10"
                      onClick={() => actions.saveFile(id, index)}
                    >
                      Save
                    </button>
                  )}
                </li>
              )}
            </LongList>
          </div>
        </details>
      )}
    </li>
  );
});

function percentOf({ size, bytes, state }: ItemView): number {
  if (size > 0) return Math.floor((bytes / size) * 100);
  return state === 'done' ? 100 : 0;
}

function describe(item: ItemView, percent: number): string {
  const sending = item.direction === 'send';
  switch (item.state) {
    case 'offered':
      if (item.text) return 'Sending…';
      if (sending) return 'Waiting for them to accept';
      return item.files.length > 1
        ? 'Wants to send you these files'
        : 'Wants to send you this file';
    case 'active': {
      const parts = [`${percent}%`];
      const chosen = item.files.filter(({ state }) => state !== 'skipped');
      if (chosen.length > 1) {
        const done = chosen.filter(({ state }) => state === 'done').length;
        parts.unshift(`${done.toLocaleString()} of ${chosen.length.toLocaleString()} files`);
      }
      if (item.bytesPerSecond > 0) {
        parts.push(`${formatBytes(item.bytesPerSecond)}/s`);
        const seconds = (item.size - item.bytes) / item.bytesPerSecond;
        if (seconds >= 1) parts.push(`${formatDuration(seconds)} left`);
      }
      return parts.join(' · ');
    }
    case 'interrupted':
      return `Paused at ${percent}%. Continues when the device reconnects.`;
    case 'done': {
      if (item.text) return sending ? 'Delivered' : 'Received';
      const skipped = item.files.filter(({ state }) => state === 'skipped').length;
      const note = skipped > 0 ? `, ${skipped.toLocaleString()} not wanted` : '';
      if (item.savedTo) {
        const elsewhere = item.files.filter(({ downloaded }) => downloaded).length;
        const rest = elsewhere > 0 ? `, ${elsewhere.toLocaleString()} in your downloads` : '';
        return `Verified and saved to ${item.savedTo}${rest}${note}`;
      }
      return `${sending ? 'Delivered' : 'Received'} and verified${note}`;
    }
    case 'declined':
      return 'Declined';
    case 'cancelled':
      return item.error ?? 'Cancelled';
    case 'failed':
      return item.error ?? 'Failed';
  }
}

function fileStatus(file: FileView, item: ItemView['state']): string {
  switch (file.state) {
    case 'done':
      return 'Done';
    case 'skipped':
      return 'Not wanted';
    case 'failed':
      return 'Failed';
    case 'active':
    case 'waiting':
      if (isFinished(item)) return 'Not sent';
      return file.bytes > 0 && file.size > 0
        ? `${Math.floor((file.bytes / file.size) * 100)}%`
        : formatBytes(file.size);
  }
}
