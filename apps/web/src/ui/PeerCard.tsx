import { BadgeCheck, MonitorSmartphone } from 'lucide-react';
import { type DragEvent, useRef, useState } from 'react';
import { droppedFrom, type Picked, pickedFrom } from '../lib/picking.ts';
import type { PeerView } from '../lib/session.ts';
import { Status, type Tone } from './Status.tsx';
import { checkbox, checkboxLabel, plainButton, primaryButton, quietButton } from './styles.ts';

const STATUS: Record<PeerView['state'], string> = {
  connected: 'Connected directly',
  connecting: 'Connecting…',
  rejected: 'The numbers did not match. Someone may be in between, so nothing is sent.',
  blocked: 'This network blocks direct connections. Put both devices on the same Wi-Fi.',
};

const TONE: Record<PeerView['state'], Tone> = {
  connected: 'success',
  connecting: 'busy',
  rejected: 'error',
  blocked: 'warning',
};

interface Props {
  peer: PeerView;
  onFiles: (files: Picked[]) => void;
  onText: () => void;
  onVerify: () => void;
  onAutoAccept: (on: boolean) => void;
  onForget: () => void;
}

export function PeerCard({ peer, onFiles, onText, onVerify, onAutoAccept, onForget }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const ready = peer.state === 'connected';

  const drop = (event: DragEvent) => {
    event.preventDefault();
    // The room also accepts drops, for people who miss a card.
    event.stopPropagation();
    setOver(false);
    if (ready) void droppedFrom(event.dataTransfer).then(onFiles);
  };

  return (
    <li
      className={`min-w-0 ${over && ready ? 'bg-tint outline-2 outline-offset-8 outline-primary outline-dashed' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="mb-3 flex items-center gap-3">
        <span className="sq sq-tile flex size-11 shrink-0 items-center justify-center">
          <MonitorSmartphone aria-hidden="true" className="size-5 text-kind-document" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-heading">{peer.name}</p>
          <Status tone={TONE[peer.state]}>{STATUS[peer.state]}</Status>
        </div>
        {peer.trusted && (
          <span className="inline-flex shrink-0 items-center gap-1 self-start text-sm text-success">
            <BadgeCheck aria-hidden="true" className="size-4" />
            Verified
          </span>
        )}
        {peer.code && !peer.trusted && (
          <button
            type="button"
            aria-label={`Verify ${peer.name}`}
            className={`${plainButton} -mx-2`}
            onClick={onVerify}
          >
            Verify
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label={`Files for ${peer.name}`}
        onChange={(event) => {
          onFiles(pickedFrom(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <div className="flex gap-2">
        <button
          type="button"
          className={`${primaryButton} flex-1`}
          disabled={!ready}
          onClick={() => input.current?.click()}
        >
          Send files
        </button>
        <button type="button" className={quietButton} disabled={!ready} onClick={onText}>
          Send text
        </button>
      </div>
      {peer.trusted && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
          <AutoAccept initial={peer.trusted.autoAccept} onChange={onAutoAccept} />
          <button type="button" className={`${plainButton} -mx-2`} onClick={onForget}>
            Forget device
          </button>
        </div>
      )}
    </li>
  );
}

/** Has its own state, because saving takes a moment and the tick must not flicker. */
function AutoAccept({ initial, onChange }: { initial: boolean; onChange: (on: boolean) => void }) {
  const [on, setOn] = useState(initial);
  return (
    <label className={checkboxLabel}>
      <input
        type="checkbox"
        className={checkbox}
        checked={on}
        onChange={(event) => {
          setOn(event.target.checked);
          onChange(event.target.checked);
        }}
      />
      Accept files without asking
    </label>
  );
}
