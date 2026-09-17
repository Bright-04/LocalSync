import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { type Clip, clipFrom } from '../lib/clipboard.ts';
import { loadName } from '../lib/device.ts';
import { droppedFrom, type Picked } from '../lib/picking.ts';
import { Session, type Snapshot } from '../lib/session.ts';
import type { RoomStatus } from '../lib/signaling.ts';
import { Composer } from './Composer.tsx';
import { type ItemActions, ItemList } from './ItemList.tsx';
import { Notice } from './Notice.tsx';
import { PeerCard } from './PeerCard.tsx';
import { QrCode } from './QrCode.tsx';
import { quietButton } from './styles.ts';

const ENDED: Partial<Record<RoomStatus, [string, string]>> = {
  'not-found': ['This room does not exist', 'Codes stop working 10 minutes after a room empties.'],
  full: ['This room is full', 'A room holds 8 devices. Create another one.'],
  replaced: ['This room is open in another tab', 'Continue there, or reload this page.'],
};

const EMPTY: Snapshot = { room: 'connecting', peers: [], items: [] };
const noSubscription = () => () => {};

export function Room({ code }: { code: string }) {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const next = new Session(code, loadName());
    setSession(next);
    return () => next.leave();
  }, [code]);

  const { room, peers, items } = useSyncExternalStore(
    session?.subscribe ?? noSubscription,
    session?.getSnapshot ?? (() => EMPTY),
  );

  const busy = items.some(({ state }) => state === 'active' || state === 'interrupted');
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

  useEffect(() => {
    // Without this, a file dropped beside a card would replace the page.
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      if (composing || !event.dataTransfer) return;
      void droppedFrom(event.dataTransfer).then((files) => {
        if (files.length > 0) setDraft({ clip: { files } });
      });
    };
    addEventListener('dragover', onDragOver);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('dragover', onDragOver);
      removeEventListener('drop', onDrop);
    };
  }, [composing]);

  const actions = useMemo<ItemActions | null>(
    () =>
      session && {
        answer: (id, chosen) => session.answer(id, chosen),
        cancel: (id) => session.cancel(id),
        remove: (id) => session.remove(id),
        saveFile: (id, index) => session.saveFile(id, index),
        saveZip: (id) => session.saveZip(id),
      },
    [session],
  );

  const pick = (files: Picked[], peerId: string) => {
    if (files.length > 0) setDraft({ clip: { files }, peerId });
  };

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
                onFiles={(files) => pick(files, peer.id)}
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
          onSendText={(peerIds, text, language) => session.sendText(peerIds, text, language)}
          onSendFiles={(peerIds, files) => session.sendFiles(peerIds, files)}
          // A late close must not take away a newer draft.
          onClose={() => setDraft((current) => (current === draft ? null : current))}
        />
      )}

      {items.length > 0 && actions && <ItemList items={items} actions={actions} />}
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
