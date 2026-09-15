import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type Clip, clipFrom, readClipboard } from '../lib/clipboard.ts';
import { formatBytes } from '../lib/format.ts';
import { languageOptions } from '../lib/languages.ts';
import type { PeerView } from '../lib/session.ts';
import { primaryButton, quietButton, textInput } from './styles.ts';

interface Props {
  initial: Clip;
  initialPeerId: string | undefined;
  /** Only peers that can be reached now. */
  peers: PeerView[];
  onSendText: (peerId: string, text: string, language: string) => boolean;
  onSendFiles: (peerId: string, files: File[]) => void;
  onClose: () => void;
}

/** Reviews typed or pasted content before it goes to a device. */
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
  const [chosen, setChosen] = useState(initialPeerId);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => dialog.current?.showModal(), []);

  const finish = () => {
    // Closing first returns focus to where it was. The browser reports the
    // close later, so the page is told directly.
    dialog.current?.close();
    onClose();
  };

  const peerId = peers.find(({ id }) => id === chosen)?.id ?? (chosen ? undefined : peers[0]?.id);
  const empty = 'text' in clip ? clip.text === '' : clip.files.length === 0;

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!peerId || empty) return;
    if ('files' in clip) onSendFiles(peerId, clip.files);
    else if (!onSendText(peerId, clip.text, language)) {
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
          {'text' in clip ? 'Send text or code' : 'Send pasted files'}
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
          <ul className="space-y-1 text-sm">
            {clip.files.map((file) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}`} className="truncate">
                {file.name} · {formatBytes(file.size)}
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap gap-4">
          <label className="min-w-40 flex-1 text-sm text-slate-400">
            Send to
            <select
              className={`${textInput} mt-1`}
              value={peerId ?? ''}
              onChange={(event) => setChosen(event.target.value)}
            >
              {!peerId && <option value="">No device connected</option>}
              {peers.map((peer) => (
                <option key={peer.id} value={peer.id}>
                  {peer.name}
                </option>
              ))}
            </select>
          </label>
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
          <button type="button" className={`${quietButton} mr-auto`} onClick={() => void paste()}>
            Paste
          </button>
          <button type="button" className={quietButton} onClick={finish}>
            Cancel
          </button>
          <button type="submit" className={primaryButton} disabled={!peerId || empty}>
            Send
          </button>
        </div>
      </form>
    </dialog>
  );
}
