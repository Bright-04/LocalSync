import { useEffect, useRef } from 'react';
import type { PeerView } from '../lib/session.ts';
import { primaryButton, quietButton } from './styles.ts';

interface Props {
  peer: PeerView;
  /** Includes the number that was on screen. */
  onResult: (code: string, matches: boolean) => void;
  onClose: () => void;
}

export function VerifyDialog({ peer, onResult, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const finish = (matches?: boolean) => {
    dialog.current?.close();
    if (matches !== undefined && peer.code) onResult(peer.code, matches);
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="verify-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-white/15 bg-[#131826] p-6 text-slate-200 backdrop:bg-black/60"
      onClose={onClose}
    >
      <h2 id="verify-title" className="font-semibold text-white">
        Verify {peer.name}
      </h2>
      <p className="mt-2 text-sm text-slate-400">
        Press Verify on the other device too. Both screens must show this number:
      </p>
      <p
        data-testid="match-code"
        className="my-6 text-center font-mono text-4xl font-bold tracking-[0.15em] text-white"
      >
        {peer.code ? `${peer.code.slice(0, 3)} ${peer.code.slice(3)}` : 'Reconnecting…'}
      </p>
      <p className="mb-6 text-sm text-slate-400">
        If they match, nobody is in between, and this browser will recognise the device next time.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${quietButton} mr-auto`} onClick={() => finish()}>
          Cancel
        </button>
        <button
          type="button"
          className={quietButton}
          disabled={!peer.code}
          onClick={() => finish(false)}
        >
          Different
        </button>
        <button
          type="button"
          className={primaryButton}
          disabled={!peer.code}
          onClick={() => finish(true)}
        >
          They match
        </button>
      </div>
    </dialog>
  );
}
