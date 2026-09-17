import { type DragEvent, useRef, useState } from 'react';
import { droppedFrom, type Picked, pickedFrom } from '../lib/picking.ts';
import type { PeerView } from '../lib/session.ts';
import { primaryButton, quietButton } from './styles.ts';

const STATUS: Record<PeerView['state'], string> = {
  connected: 'Connected directly',
  connecting: 'Connecting…',
  blocked: 'This network blocks direct connections. Put both devices on the same Wi-Fi.',
};

interface Props {
  peer: PeerView;
  onFiles: (files: Picked[]) => void;
  onText: () => void;
}

export function PeerCard({ peer, onFiles, onText }: Props) {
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
      <p className="truncate font-semibold text-white">{peer.name}</p>
      <p
        className={`mb-4 mt-1 text-sm ${peer.state === 'blocked' ? 'text-amber-300' : 'text-slate-400'}`}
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
    </li>
  );
}
