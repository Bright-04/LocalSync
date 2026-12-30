import { useState } from 'react';
import type { SavedEntry } from '../../lib/history.ts';
import { type ItemView, isFinished, titleOf } from '../../lib/items.ts';
import { extensionOf } from '../../lib/languages.ts';
import { canSharePhotos, mediaType, sharePhotos } from '../../lib/photos.ts';
import type { Chosen } from '../../lib/receiving.ts';
import type { Session } from '../../lib/session.ts';
import { ChooseFiles } from '../../ui/ChooseFiles.tsx';
import { LongList } from '../../ui/LongList.tsx';
import { Status, type Tone } from '../../ui/Status.tsx';
import { problem, quietButton } from '../../ui/styles.ts';
import { TextContent } from '../../ui/TextContent.tsx';
import {
  aboutEntry,
  aboutItem,
  describeFile,
  describeItem,
  ENTRY_RESULT,
  isAsking,
  isMoving,
  percentOf,
} from '../describe.ts';
import { Panel } from '../Panel.tsx';

const TONE: Record<ItemView['state'], Tone> = {
  offered: 'waiting',
  active: 'busy',
  interrupted: 'warning',
  done: 'success',
  declined: 'stopped',
  cancelled: 'stopped',
  failed: 'error',
};

interface Props {
  item: ItemView;
  session: Session;
  onAnswer: (chosen: Chosen) => void;
  onRemove: () => void;
}

export function Transfer({ item, session, onAnswer, onRemove }: Props) {
  const { id, files, text, state } = item;
  const [error, setError] = useState<string | null>(null);
  const title = titleOf(item);
  const finished = isFinished(state);
  const done = item.direction === 'receive' ? files.filter((file) => file.state === 'done') : [];
  // In a chosen folder they are already where they belong.
  const received = item.savedTo ? 0 : done.length;
  const hasPhotos = canSharePhotos && done.some(({ path }) => mediaType(path));
  const percent = percentOf(item);

  const toPhotos = async () => {
    setError(null);
    try {
      await sharePhotos(await session.photos(id));
    } catch (cause) {
      setError((cause as Error).message);
    }
  };

  return (
    <Panel title={title} wide={files.length > 1 || text !== undefined}>
      <p>{aboutItem(item)}</p>
      <p role="status">
        <Status tone={TONE[state]}>{describeItem(item)}</Status>
      </p>
      {isMoving(item) && (
        <div
          className="line"
          data-progress
          role="progressbar"
          aria-label={`${title} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ transform: `scaleX(${percent / 100})` }} />
        </div>
      )}
      {error && (
        <p role="alert" className={problem}>
          {error}
        </p>
      )}
      {isAsking(item) && <ChooseFiles files={files} onAnswer={onAnswer} />}
      {text?.content != null && (
        <TextContent
          content={text.content}
          language={text.language}
          name={`text.${extensionOf(text.language)}`}
        />
      )}
      {!isAsking(item) && files.length > 1 && (
        <LongList items={files}>
          {(file, index) => (
            <li className="flex min-h-11 items-center gap-3 py-1">
              <span className="min-w-0 flex-1 truncate" title={file.path}>
                {file.path}
              </span>
              <span className="shrink-0 text-sm text-muted-foreground">
                {describeFile(file, state)}
              </span>
              {received > 0 && file.state === 'done' && (
                <button
                  type="button"
                  aria-label={`Save ${file.path}`}
                  className={quietButton}
                  onClick={() => session.saveFile(id, index)}
                >
                  Save
                </button>
              )}
            </li>
          )}
        </LongList>
      )}
      {!isAsking(item) && (
        <div className="panel-actions">
          {finished && hasPhotos && (
            <button type="button" className={quietButton} onClick={() => void toPhotos()}>
              Save to Photos
            </button>
          )}
          {received === 1 && files.length === 1 && (
            <button type="button" className={quietButton} onClick={() => session.saveFile(id, 0)}>
              Save again
            </button>
          )}
          {finished && received > 0 && files.length > 1 && (
            <button type="button" className={quietButton} onClick={() => session.saveZip(id)}>
              Save as ZIP
            </button>
          )}
          {finished ? (
            <button type="button" className={quietButton} onClick={onRemove}>
              Remove
            </button>
          ) : (
            <button type="button" className={quietButton} onClick={() => session.cancel(id)}>
              Cancel
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}

export function Entry({ entry, onRemove }: { entry: SavedEntry; onRemove: () => void }) {
  const result = ENTRY_RESULT[entry.state];
  return (
    <Panel title={entry.title}>
      <p>{aboutEntry(entry)}</p>
      {result && <p>{result}</p>}
      <p className="text-muted-foreground">
        Only names and sizes are kept, in this browser. The files are where you saved them.
      </p>
      <button type="button" className={quietButton} onClick={onRemove}>
        Remove
      </button>
    </Panel>
  );
}
