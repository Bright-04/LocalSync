import { MAX_BATCH_FILES, MAX_TEXT_BYTES } from '@localsync/protocol';
import { type FormEvent, useState } from 'react';
import type { Picked } from '../../lib/picking.ts';
import { CopyButton } from '../../ui/CopyButton.tsx';
import { QrCode } from '../../ui/QrCode.tsx';
import { Selection } from '../../ui/Selection.tsx';
import {
  checkbox,
  checkboxLabel,
  fieldLabel,
  primaryButton,
  problem,
  quietButton,
  textInput,
} from '../../ui/styles.ts';
import { Panel } from '../Panel.tsx';

export interface ShareDraft {
  files: Picked[];
  text: string;
}

interface CreateLinkProps {
  draft: ShareDraft;
  onDraft: (change: Partial<ShareDraft>) => void;
  /** Whether each guest needs a yes from this person. */
  ask: boolean;
  onAsk: (ask: boolean) => void;
  /** What stops when the link is created, because the app is in one room at a time. */
  consequence: string | null;
  /** Rejects with an error that can be shown. */
  onCreate: () => Promise<void>;
}

/** Prepares a link that gives the chosen files to anyone who opens it. */
export function CreateLink(props: CreateLinkProps) {
  const { draft, onDraft, ask, onAsk, consequence, onCreate } = props;
  const { files, text } = draft;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (files.length > MAX_BATCH_FILES) {
      setError(`Only ${MAX_BATCH_FILES.toLocaleString()} files fit in one link. Zip the folder.`);
      return;
    }
    if (new Blob([text]).size > MAX_TEXT_BYTES) {
      setError('This text is over 1 MB. Save it to a file and share that.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreate();
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  };

  return (
    <Panel title="Create a link" wide>
      <form onSubmit={(event) => void create(event)} className="flex flex-col gap-3">
        <p>Anyone who opens the link can download these, for as long as this page stays open.</p>
        <Selection files={files} onChange={(next) => onDraft({ files: next })} />
        <label className={fieldLabel}>
          Text (optional)
          <textarea
            className={`${textInput} mt-1 h-20 resize-none font-normal`}
            value={text}
            onChange={(event) => onDraft({ text: event.target.value })}
          />
        </label>
        <label className={checkboxLabel}>
          <input
            type="checkbox"
            className={checkbox}
            checked={ask}
            onChange={(event) => onAsk(event.target.checked)}
          />
          Ask me before each download
        </label>
        {consequence && <p className="text-warning">{consequence}</p>}
        {error && (
          <p role="alert" className={problem}>
            {error}
          </p>
        )}
        <div className="panel-actions">
          <button
            type="submit"
            className={primaryButton}
            disabled={busy || (files.length === 0 && text === '')}
          >
            {busy ? 'Creating…' : 'Create link'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

export function OpenLink({ url, onStop }: { url: string | null; onStop: () => void }) {
  return (
    <Panel title="Your link is ready">
      {url ? (
        <>
          <QrCode text={url} label="QR code that opens this link" />
          <CopyButton text={url} label="Copy link" />
          {'share' in navigator && (
            <button
              type="button"
              className={quietButton}
              // Rejects when the person closes the share sheet.
              onClick={() => void navigator.share({ url }).catch(() => undefined)}
            >
              Send link
            </button>
          )}
        </>
      ) : (
        <p role="status">Creating the link…</p>
      )}
      <p>Keep this page open. Closing it ends the link. Up to 7 people can use it at a time.</p>
      <button type="button" className={quietButton} onClick={onStop}>
        Stop sharing
      </button>
    </Panel>
  );
}
