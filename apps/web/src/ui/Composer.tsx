import { MAX_BATCH_FILES } from '@localsync/protocol';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type Clip, clipFrom, readClipboard } from '../lib/clipboard.ts';
import { languageOptions } from '../lib/languages.ts';
import type { Picked } from '../lib/picking.ts';
import type { PeerView } from '../lib/session.ts';
import { Selection } from './Selection.tsx';
import {
  checkbox,
  checkboxLabel,
  dialogBox,
  fieldLabel,
  primaryButton,
  quietButton,
  sectionTitle,
  textInput,
} from './styles.ts';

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
      className={`${dialogBox} w-[min(40rem,calc(100vw-2rem))]`}
      onClose={onClose}
    >
      <form onSubmit={send} className="space-y-4">
        <h2 id="composer-title" className={sectionTitle}>
          {'text' in clip ? 'Send text or code' : 'Send files'}
        </h2>

        {'text' in clip ? (
          <textarea
            aria-label="Text"
            className={`${textInput} h-56 resize-y ${language ? 'font-mono' : ''}`}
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
          <fieldset className="min-w-40 flex-1 text-sm">
            <legend className={fieldLabel}>Send to</legend>
            {peers.length === 0 && <p className="py-3 text-warning">No device connected</p>}
            {peers.map(({ id, name }) => (
              <label key={id} className={checkboxLabel}>
                <input
                  type="checkbox"
                  className={checkbox}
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
            <label className={`${fieldLabel} min-w-40 flex-1`}>
              Type
              <select
                className={`${textInput} mt-1 font-normal`}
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
          <p role="alert" className="text-sm text-destructive">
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
