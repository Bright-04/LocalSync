import { isPairCode, isPin } from '@localsync/protocol';
import { ChevronDown } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { type Clip, clipFrom } from '../lib/clipboard.ts';
import { loadPin, savePin } from '../lib/device.ts';
import type { ItemView } from '../lib/items.ts';
import type { Picked } from '../lib/picking.ts';
import type { RoomStatus } from '../lib/signaling.ts';
import { Composer } from './Composer.tsx';
import { Container } from './Container.tsx';
import { CopyButton } from './CopyButton.tsx';
import { ItemList } from './ItemList.tsx';
import { Notice } from './Notice.tsx';
import { PeerCard } from './PeerCard.tsx';
import { QrCode } from './QrCode.tsx';
import { SaveTo } from './SaveTo.tsx';
import { Status } from './Status.tsx';
import { primaryButton, quietButton, textInput } from './styles.ts';
import { useFileDrop } from './useFileDrop.ts';
import { type Joining, useLeaveWarning, useSession } from './useSession.ts';
import { VerifyDialog } from './VerifyDialog.tsx';

const ENDED: Partial<Record<RoomStatus, [string, string]>> = {
  'not-found': ['This room does not exist', 'Codes stop working 10 minutes after a room empties.'],
  full: ['This room is full', 'A room holds 8 devices. Create another one.'],
  replaced: ['This room is open in another tab', 'Continue there, or reload this page.'],
};

const PIN_PROBLEM: Partial<Record<RoomStatus, string>> = {
  'pin-needed': 'Ask the person who created the room.',
  'pin-wrong': 'That PIN is wrong. Try again.',
  'pin-locked': 'Too many wrong tries. Wait a minute, then try again.',
};

export function Room({ code }: { code: string }) {
  const [joining, setJoining] = useState<Joining>(() => ({ code, pin: loadPin(code) }));
  const { room, peers, items, session, actions } = useSession(joining);
  const [verifying, setVerifying] = useState<string | null>(null);
  useLeaveWarning(items.some(({ state }) => state === 'active' || state === 'interrupted'));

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

  useFileDrop((files) => {
    if (!composing) setDraft({ clip: { files } });
  });

  const pick = (files: Picked[], peerId: string) => {
    if (files.length > 0) setDraft({ clip: { files }, peerId });
  };

  const pinProblem = PIN_PROBLEM[room];
  if (pinProblem) {
    return (
      <PinForm
        problem={pinProblem}
        onSubmit={(value) => {
          savePin(code, value);
          setJoining({ code, pin: value });
        }}
      />
    );
  }

  const verifyingPeer = peers.find(({ id, state }) => id === verifying && state === 'connected');

  const ended = ENDED[room];
  if (ended) {
    return (
      <Notice title={ended[0]}>
        <p>{ended[1]}</p>
        <a href="#home" className={`${quietButton} mt-4`}>
          Back to start
        </a>
      </Notice>
    );
  }

  const invite = isPairCode(code) ? null : <Invite code={code} pin={joining.pin ?? null} />;
  const isAsking = (item: ItemView) => item.direction === 'receive' && item.state === 'offered';
  const incoming = items.filter((item) => isAsking(item) && !item.text);
  const others = items.filter((item) => !incoming.includes(item));

  return (
    <main className="space-y-6">
      <p role="status" className="sr-only">
        {incoming.length > 0 && `${incoming.length} waiting for your answer`}
      </p>
      {incoming.length > 0 && actions && (
        <ItemList title="Incoming" items={incoming} actions={actions} active />
      )}

      {peers.length === 0 &&
        (invite ? (
          <Container title="Connect the other device">{invite}</Container>
        ) : (
          <Notice title="Private room">
            For two devices that know each other. On the other device, open LocalSync and press
            Connect beside this device's name.
          </Notice>
        ))}

      <div
        className={`grid items-start gap-6 ${others.length > 0 ? 'lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]' : ''}`}
      >
        <Container title="Devices">
          {room === 'connecting' && (
            <p role="status" className="mb-3">
              <Status tone="busy">Connecting to the room…</Status>
            </p>
          )}
          {peers.length === 0 ? (
            <Status tone="waiting">Waiting for another device to join.</Status>
          ) : (
            <ul
              className={`grid gap-x-8 gap-y-5 ${others.length > 0 ? 'sm:max-lg:grid-cols-2' : 'sm:grid-cols-2'}`}
            >
              {peers.map((peer) => (
                <PeerCard
                  key={peer.id}
                  peer={peer}
                  onFiles={(files) => pick(files, peer.id)}
                  onText={() => setDraft({ clip: { text: '' }, peerId: peer.id })}
                  onVerify={() => setVerifying(peer.id)}
                  onAutoAccept={(on) => void session?.setAutoAccept(peer.id, on)}
                  onForget={() => void session?.forgetDevice(peer.id)}
                />
              ))}
            </ul>
          )}
        </Container>

        {others.length > 0 && actions && (
          <div className="min-w-0 lg:row-span-2">
            <ItemList title="Shared items" items={others} actions={actions} />
          </div>
        )}

        <div className="min-w-0 space-y-6">
          <SaveTo />
          {peers.length > 0 && invite && (
            <details className="sq sq-card group">
              <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-5 font-bold text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                Add another device
                <ChevronDown
                  aria-hidden="true"
                  className="size-5 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
                />
              </summary>
              <div className="border-t border-border p-5">{invite}</div>
            </details>
          )}
        </div>
      </div>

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

      {verifyingPeer && session && (
        <VerifyDialog
          peer={verifyingPeer}
          onResult={(code, matches) => void session.setMatch(verifyingPeer.id, code, matches)}
          onClose={() => setVerifying(null)}
        />
      )}
    </main>
  );
}

function PinForm({ problem, onSubmit }: { problem: string; onSubmit: (pin: string) => void }) {
  const [typed, setTyped] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isPin(typed)) onSubmit(typed);
  };
  return (
    <Notice title="This room needs a PIN">
      <p role="status">{problem}</p>
      <form onSubmit={submit} className="mt-4 flex gap-3">
        <input
          aria-label="PIN"
          className={`${textInput} font-mono tracking-widest`}
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <button type="submit" className={primaryButton} disabled={!isPin(typed)}>
          Join
        </button>
      </form>
    </Notice>
  );
}

function Invite({ code, pin }: { code: string; pin: string | null }) {
  const url = `${location.origin}/#${code}`;

  return (
    <div className="flex flex-wrap items-center justify-center gap-6 sm:justify-start">
      <QrCode text={url} />
      <div className="min-w-0 flex-1 basis-56 text-center sm:text-left">
        <p className="text-sm text-muted-foreground">
          Scan this with the other device's camera, or enter the code.
        </p>
        <p
          data-testid="room-code"
          className="my-3 font-mono text-4xl font-bold tracking-[0.15em] text-heading"
        >
          {code}
        </p>
        {pin && (
          <p className="mb-3 text-sm">
            PIN: <span className="font-mono font-bold text-heading">{pin}</span>
          </p>
        )}
        <CopyButton text={url} label="Copy link" />
      </div>
    </div>
  );
}
