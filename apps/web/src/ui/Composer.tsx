import { MAX_BATCH_FILES } from '@localsync/protocol';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type Clip, clipFrom, readClipboard } from '../lib/clipboard.ts';
import { formatBytes } from '../lib/format.ts';
import { languageOptions } from '../lib/languages.ts';
import { canPickFolders, type Picked, pickedFrom } from '../lib/picking.ts';
import type { PeerView } from '../lib/session.ts';
import { LongList } from './LongList.tsx';
import { primaryButton, quietButton, textInput } from './styles.ts';

interface Props {
  initial: Clip;
  initialPeerId: string | undefined;
  /** Only peers that can be reached now. */
  peers: PeerView[];
  onSendText: (peerIds: string[], text: string, language: string) => boolean;
  onSendFiles: (peerIds: string[], files: Picked[]) => void;
  onClose: () => void;
}

/** Reviews text or files before they go to one or more devices. */
export function Composer({
  initial,
  initialPeerId,
  peers,
  onSendText,
  onSendFiles,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [clip, setClip] = useState(initial);
  const [language, setLanguage] = useState('');
  /** Null until the person changes it. */
  const [chosen, setChosen] = useState<readonly string[] | null>(
    initialPeerId ? [initialPeerId] : null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => dialog.current?.showModal(), []);

  const finish = () => {
    // Closing first returns focus to where it was. The browser reports the
    // close later, so the page is told directly.
    dialog.current?.close();
    onClose();
  };

  const only = peers.length === 1 ? peers.map(({ id }) => id) : [];
  const peerIds = peers.map(({ id }) => id).filter((id) => (chosen ?? only).includes(id));
  const empty = 'text' in clip ? clip.text === '' : clip.files.length === 0;

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (peerIds.length === 0 || empty) return;
    if ('files' in clip) {
      if (clip.files.length > MAX_BATCH_FILES) {
        setError(`Only ${MAX_BATCH_FILES.toLocaleString()} files fit in one go. Zip the folder.`);
        return;
      }
      onSendFiles(peerIds, clip.files);
    } else if (!onSendText(peerIds, clip.text, language)) {
      setError('This text is over 1 MB. Save it to a file and send that.');
      return;
    }
    finish();
  };

  const paste = async () => {
    setError(null);
    try {
      const next = await readClipboard();
      if (next) setClip(next);
      else setError('The clipboard is empty.');
    } catch {
      setError('The browser did not allow reading the clipboard. Paste into the box instead.');
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="composer-title"
      className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-2xl border border-white/15 bg-[#131826] p-6 text-slate-200 backdrop:bg-black/60"
      onClose={onClose}
    >
      <form onSubmit={send} className="space-y-4">
        <h2 id="composer-title" className="font-semibold text-white">
          {'text' in clip ? 'Send text or code' : 'Send files'}
        </h2>

        {'text' in clip ? (
          <textarea
            aria-label="Text"
            className={`${textInput} h-56 resize-y text-sm ${language ? 'font-mono' : ''}`}
            value={clip.text}
            spellCheck={!language}
            onChange={(event) => setClip({ text: event.target.value })}
            onPaste={(event) => {
              const pasted = clipFrom(event.clipboardData);
              if (pasted && 'files' in pasted && empty) {
                event.preventDefault();
                setClip(pasted);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send();
            }}
          />
        ) : (
          <Selection files={clip.files} onChange={(files) => setClip({ files })} />
        )}

        <div className="flex flex-wrap gap-4">
          <fieldset className="min-w-40 flex-1 text-sm text-slate-400">
            <legend>Send to</legend>
            {peers.length === 0 && <p className="py-3 text-amber-300">No device connected</p>}
            {peers.map(({ id, name }) => (
              <label key={id} className="mt-2 flex items-center gap-3 text-white">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-indigo-500"
                  checked={peerIds.includes(id)}
                  onChange={(event) =>
                    setChosen(
                      event.target.checked ? [...peerIds, id] : peerIds.filter((p) => p !== id),
                    )
                  }
                />
                <span className="min-w-0 truncate">{name}</span>
              </label>
            ))}
          </fieldset>
          {'text' in clip && (
            <label className="min-w-40 flex-1 text-sm text-slate-400">
              Type
              <select
                className={`${textInput} mt-1`}
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
              >
                {languageOptions.map(({ name, label }) => (
                  <option key={name} value={name}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm text-rose-400">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {'text' in clip && (
            <button type="button" className={`${quietButton} mr-auto`} onClick={() => void paste()}>
              Paste
            </button>
          )}
          <button type="button" className={quietButton} onClick={finish}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={peerIds.length === 0 || empty}>
            Send
          </button>
        </div>
      </form>
    </dialog>
  );
}

function Selection({ files, onChange }: { files: Picked[]; onChange: (files: Picked[]) => void }) {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const total = files.reduce((sum, { file }) => sum + file.size, 0);
  const add = (input: HTMLInputElement) => {
    onChange([...files, ...pickedFrom(input.files ?? [])]);
    input.value = '';
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-400">
        {files.length.toLocaleString()} {files.length === 1 ? 'file' : 'files'} ·{' '}
        {formatBytes(total)}
      </p>
      <LongList items={files}>
        {({ path, file }, index) => (
          <li className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1 truncate" title={path}>
              {path}
            </span>
            <span className="shrink-0 text-xs text-slate-400">{formatBytes(file.size)}</span>
            <button
              type="button"
              aria-label={`Remove ${path}`}
              className="shrink-0 rounded px-2 py-1 text-xs font-medium text-slate-300 hover:bg-white/10"
              onClick={() => onChange(files.filter((_, i) => i !== index))}
            >
              Remove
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
