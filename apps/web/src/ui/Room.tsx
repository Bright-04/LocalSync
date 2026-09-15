import { useEffect, useState, useSyncExternalStore } from 'react';
import { type Clip, clipFrom } from '../lib/clipboard.ts';
import { loadName } from '../lib/device.ts';
import { isFinished, Session, type Snapshot } from '../lib/session.ts';
import type { RoomStatus } from '../lib/signaling.ts';
import { Composer } from './Composer.tsx';
import { Notice } from './Notice.tsx';
import { PeerCard } from './PeerCard.tsx';
import { QrCode } from './QrCode.tsx';
import { quietButton } from './styles.ts';
import { TransferList } from './TransferList.tsx';

const ENDED: Partial<Record<RoomStatus, [string, string]>> = {
  'not-found': ['This room does not exist', 'Codes stop working 10 minutes after a room empties.'],
  full: ['This room is full', 'A room holds 8 devices. Create another one.'],
  replaced: ['This room is open in another tab', 'Continue there, or reload this page.'],
};

const EMPTY: Snapshot = { room: 'connecting', peers: [], transfers: [] };
const noSubscription = () => () => {};

export function Room({ code }: { code: string }) {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const next = new Session(code, loadName());
    setSession(next);
    return () => next.leave();
  }, [code]);

  const { room, peers, transfers } = useSyncExternalStore(
    session?.subscribe ?? noSubscription,
    session?.getSnapshot ?? (() => EMPTY),
  );

  const busy = transfers.some(({ state }) => state === 'active' || state === 'interrupted');
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  const [draft, setDraft] = useState<{ clip: Clip; peerId?: string } | null>(null);
  const composing = draft !== null;
  useEffect(() => {
    if (composing) return;
    const onPaste = (event: ClipboardEvent) => {
      const clip = clipFrom(event.clipboardData);
      if (!clip) return;
      event.preventDefault();
      // Always shown before sending: a clipboard often holds a password.
      setDraft({ clip });
    };
    addEventListener('paste', onPaste);
    return () => removeEventListener('paste', onPaste);
  }, [composing]);

  const ended = ENDED[room];
  if (ended) {
    return (
      <Notice title={ended[0]}>
        <p>{ended[1]}</p>
        <a href="#home" className={`${quietButton} mt-4 inline-block`}>
          Back to start
        </a>
      </Notice>
    );
  }

  return (
    <main className="space-y-10">
      <Invite code={code} />

      <section aria-labelledby="devices">
        <h2 id="devices" className="mb-3 font-semibold text-white">
          Devices
        </h2>
        {room === 'connecting' && (
          <p role="status" className="mb-3 text-sm text-amber-300">
            Connecting to the room…
          </p>
        )}
        {peers.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/15 p-6 text-sm text-slate-400">
            Waiting for another device to join.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {peers.map((peer) => (
              <PeerCard
                key={peer.id}
                peer={peer}
                onFiles={(files) => session?.sendFiles(peer.id, files)}
                onText={() => setDraft({ clip: { text: '' }, peerId: peer.id })}
              />
            ))}
          </ul>
        )}
      </section>

      {draft && session && (
        <Composer
          initial={draft.clip}
          initialPeerId={draft.peerId}
          peers={peers.filter(({ state }) => state === 'connected')}
          onSendText={(peerId, text, language) => session.sendText(peerId, text, language)}
          onSendFiles={(peerId, files) => session.sendFiles(peerId, files)}
          // A late close must not take away a newer draft.
          onClose={() => setDraft((current) => (current === draft ? null : current))}
        />
      )}

      {transfers.length > 0 && session && (
        <TransferList
          transfers={transfers}
          onAnswer={(id, accept) => session.answer(id, accept)}
          onCancel={(id) => session.cancel(id)}
          onDismiss={(id) => session.dismiss(id)}
          onClear={() => {
            for (const { id, state } of transfers) if (isFinished(state)) session.dismiss(id);
          }}
        />
      )}
    </main>
  );
}

function Invite({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/#${code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access was refused; the code is still on screen.
    }
  };

  return (
    <section className="flex flex-col items-center gap-6 rounded-2xl border border-white/10 bg-white/5 p-6 sm:flex-row">
      <QrCode text={url} />
      <div className="text-center sm:text-left">
        <p className="text-sm text-slate-400">
          Scan this with the other device's camera, or enter the code.
        </p>
        <p
          data-testid="room-code"
          className="my-3 font-mono text-4xl font-bold tracking-[0.2em] text-white"
        >
          {code}
        </p>
        <button type="button" className={quietButton} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </section>
  );
}
