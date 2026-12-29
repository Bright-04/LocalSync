import { X } from 'lucide-react';
import { useRef } from 'react';
import { formatBytes } from '../lib/format.ts';
import { canPickFolders, type Picked, pickedFrom } from '../lib/picking.ts';
import { LongList } from './LongList.tsx';
import { quietButton } from './styles.ts';

/** The files that are about to be sent. Files can be added and removed. */
export function Selection({
  files,
  onChange,
}: {
  files: Picked[];
  onChange: (files: Picked[]) => void;
}) {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const total = files.reduce((sum, { file }) => sum + file.size, 0);
  const add = (input: HTMLInputElement) => {
    onChange([...files, ...pickedFrom(input.files ?? [])]);
    input.value = '';
  };

  return (
    <div className="space-y-3">
      <p className="text-muted-foreground">
        {files.length.toLocaleString()} {files.length === 1 ? 'file' : 'files'} ·{' '}
        {formatBytes(total)}
      </p>
      <LongList items={files}>
        {({ path, file }, index) => (
          <li className="flex min-h-11 items-center gap-3 py-1">
            <span className="min-w-0 flex-1 truncate" title={path}>
              {path}
            </span>
            <span className="shrink-0 text-sm text-muted-foreground">{formatBytes(file.size)}</span>
            <button
              type="button"
              aria-label={`Remove ${path}`}
              className={`${quietButton} -mr-2`}
              onClick={() => onChange(files.filter((_, i) => i !== index))}
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </li>
        )}
      </LongList>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={quietButton} onClick={() => filesInput.current?.click()}>
          Add files
        </button>
        {canPickFolders && (
          <button
            type="button"
            className={quietButton}
            onClick={() => folderInput.current?.click()}
          >
            Add folder
          </button>
        )}
      </div>
      <input
        ref={filesInput}
        type="file"
        multiple
        hidden
        aria-label="More files"
        onChange={(event) => add(event.target)}
      />
      <input
        ref={(input) => {
          folderInput.current = input;
          if (input) input.webkitdirectory = true;
        }}
        type="file"
        hidden
        aria-label="More folders"
        onChange={(event) => add(event.target)}
      />
    </div>
  );
}
