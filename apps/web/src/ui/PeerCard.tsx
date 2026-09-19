import { type DragEvent, useRef, useState } from 'react';
import { droppedFrom, type Picked, pickedFrom } from '../lib/picking.ts';
import type { PeerView } from '../lib/session.ts';
import { primaryButton, quietButton } from './styles.ts';

const STATUS: Record<PeerView['state'], string> = {
  connected: 'Connected directly',
  connecting: 'Connecting…',
  rejected: 'The numbers did not match. Someone may be in between, so nothing is sent.',
  blocked: 'This network blocks direct connections. Put both devices on the same Wi-Fi.',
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
      className={`rounded-2xl border p-5 ${over && ready ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/10 bg-white/5'}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 truncate font-semibold text-white">{peer.name}</p>
        {peer.trusted && (
          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300">
            ✓ Verified
          </span>
        )}
        {peer.code && !peer.trusted && (
          <button
            type="button"
            aria-label={`Verify ${peer.name}`}
            className="shrink-0 rounded-full border border-white/15 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-white/10"
            onClick={onVerify}
          >
            Verify
          </button>
        )}
      </div>
      <p
        className={`mb-4 mt-1 text-sm ${peer.state === 'blocked' || peer.state === 'rejected' ? 'text-amber-300' : 'text-slate-400'}`}
      >
        {STATUS[peer.state]}
      </p>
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
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-300">
          <AutoAccept initial={peer.trusted.autoAccept} onChange={onAutoAccept} />
          <button type="button" className="text-slate-400 underline" onClick={onForget}>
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
    <label className="flex items-center gap-3">
      <input
        type="checkbox"
        className="size-5 accent-indigo-500"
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
