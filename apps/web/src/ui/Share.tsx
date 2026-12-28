import { MAX_BATCH_FILES, MAX_TEXT_BYTES } from '@localsync/protocol';
import { type FormEvent, useEffect, useState } from 'react';
import { isFinished } from '../lib/items.ts';
import type { Picked } from '../lib/picking.ts';
import { createRoom, createSecret, shareUrl } from '../lib/rooms.ts';
import type { PeerView } from '../lib/session.ts';
import { Container } from './Container.tsx';
import { CopyButton } from './CopyButton.tsx';
import { ItemList } from './ItemList.tsx';
import { Notice } from './Notice.tsx';
import { QrCode } from './QrCode.tsx';
import { Selection } from './Selection.tsx';
import { Status } from './Status.tsx';
import {
  checkbox,
  checkboxLabel,
  fieldLabel,
  pageTitle,
  primaryButton,
  quietButton,
  textInput,
} from './styles.ts';
import { useFileDrop } from './useFileDrop.ts';
import { type Joining, useLeaveWarning, useSession } from './useSession.ts';

interface Content {
  files: Picked[];
  text: string;
  /** Whether each guest needs a yes from this person. */
  ask: boolean;
}

/** Prepares a link that gives the chosen files to anyone who opens it. */
export function Share() {
  const [files, setFiles] = useState<Picked[]>([]);
  const [text, setText] = useState('');
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState<Joining | null>(null);
  useFileDrop((dropped) => {
    if (!joining && !busy) setFiles((current) => [...current, ...dropped]);
  });

  if (joining) return <Sharing joining={joining} content={{ files, text, ask }} />;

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
      const code = await createRoom(null);
      setJoining({ code, role: { secret: createSecret(), hostId: null } });
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl">
      <form onSubmit={(event) => void create(event)} className="space-y-6">
        <header>
          <h2 className={pageTitle}>Share by link</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Anyone who opens the link can download these, for as long as this page stays open.
          </p>
        </header>
        <Container title="What to share">
          <Selection files={files} onChange={setFiles} />
          <label className={`${fieldLabel} mt-5`}>
            Text (optional)
            <textarea
              className={`${textInput} mt-2 h-28 resize-y font-normal`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <label className={checkboxLabel}>
            <input
              type="checkbox"
              className={checkbox}
              checked={ask}
              onChange={(event) => setAsk(event.target.checked)}
            />
            Ask me before each download
          </label>
        </Container>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button
          type="submit"
          className={`${primaryButton} w-full`}
          disabled={busy || (files.length === 0 && text === '')}
        >
          {busy ? 'Creating…' : 'Create link'}
        </button>
      </form>
    </main>
  );
}

function Sharing({ joining, content }: { joining: Joining; content: Content }) {
  const { me, room, peers, items, session, actions } = useSession(joining);
  /** Page loads of guests that got the files or a no. A reload asks again. */
  const [answered, setAnswered] = useState<ReadonlyMap<string, string>>(new Map());
  useLeaveWarning(true);

  // Without a code, the guest has not proved yet that it has the link.
  const waiting = peers.filter(
    ({ id, instance, state, code }) =>
      state === 'connected' && code && answered.get(id) !== instance,
  );
  /** Unfinished items continue by themselves, so they must not be sent twice. */
  const isGetting = (peer: PeerView, text: boolean) =>
    items.some((i) => i.peerId === peer.id && !isFinished(i.state) && Boolean(i.text) === text);

  const answer = (guests: PeerView[], allow: boolean) => {
    if (!session || guests.length === 0) return;
    for (const guest of guests) {
      if (!allow) session.turnAway(guest.id);
      else {
        if (content.text && !isGetting(guest, true)) session.sendText([guest.id], content.text, '');
        if (content.files.length > 0 && !isGetting(guest, false)) {
          session.sendFiles([guest.id], content.files);
        }
      }
    }
    setAnswered(new Map([...answered, ...guests.map((g) => [g.id, g.instance] as const)]));
  };

  const isKnown = (guest: PeerView) => isGetting(guest, true) || isGetting(guest, false);
  useEffect(() => answer(content.ask ? waiting.filter(isKnown) : waiting, true));

  if (room === 'replaced' || room === 'not-found' || room === 'full') {
    return (
      <Notice title="This link has ended">
        <a href="#home" className={`${quietButton} mt-2`}>
          Back to start
        </a>
      </Notice>
    );
  }

  const { code, role } = joining;
  const url = me && role ? shareUrl({ code, hostId: me, secret: role.secret }) : null;
  return (
    <main className="mx-auto max-w-2xl space-y-6">
      <Container title="Your link is ready">
        <div className="flex flex-col items-center gap-6 sm:flex-row">
          {url ? <QrCode text={url} /> : <p role="status">Creating the link…</p>}
          <div className="min-w-0 space-y-4 text-center sm:text-left">
            <p className="text-sm text-muted-foreground">
              Keep this page open. Closing it ends the link. Up to 7 people can use it at a time.
            </p>
            {url && (
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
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
                <a href="#home" className={quietButton}>
                  Stop sharing
                </a>
              </div>
            )}
          </div>
        </div>
      </Container>

      {content.ask && waiting.length > 0 && (
        <Container title="Requests" active>
          <ul className="divide-y divide-border">
            {waiting.map((guest) => (
              <li
                key={guest.id}
                className="flex flex-wrap items-center gap-2 py-3 first:pt-0 last:pb-0"
              >
                <span className="min-w-0 flex-1 truncate font-bold text-heading">{guest.name}</span>
                <button
                  type="button"
                  aria-label={`Allow ${guest.name}`}
                  className={primaryButton}
                  onClick={() => answer([guest], true)}
                >
                  Allow
                </button>
                <button
                  type="button"
                  aria-label={`Refuse ${guest.name}`}
                  className={quietButton}
                  onClick={() => answer([guest], false)}
                >
                  Refuse
                </button>
              </li>
            ))}
          </ul>
        </Container>
      )}

      {items.length > 0 && actions ? (
        <ItemList title="Downloads" items={items} actions={actions} />
      ) : (
        <Container title="Downloads">
          <Status tone="waiting">No downloads yet.</Status>
        </Container>
      )}
    </main>
  );
}
