import { useEffect, useRef } from 'react';
import type { PeerView } from '../lib/session.ts';
import { dialogBox, plainButton, primaryButton, quietButton, sectionTitle } from './styles.ts';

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
      className={`${dialogBox} w-[min(28rem,calc(100vw-2rem))]`}
      onClose={onClose}
    >
      <h2 id="verify-title" className={sectionTitle}>
        Verify {peer.name}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Press Verify on the other device too. Both screens must show this number:
      </p>
      <p
        data-testid="match-code"
        className="my-6 text-center font-mono text-4xl font-bold tracking-[0.15em] text-heading"
      >
        {peer.code ? `${peer.code.slice(0, 3)} ${peer.code.slice(3)}` : 'Reconnecting…'}
      </p>
      <p className="mb-6 text-sm text-muted-foreground">
        If they match, nobody is in between, and this browser will recognise the device next time.
      </p>
      <div className="grid grid-cols-2 gap-2">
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
        <button type="button" className={`${plainButton} col-span-2`} onClick={() => finish()}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
