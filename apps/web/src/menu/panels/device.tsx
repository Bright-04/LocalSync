import { FileUp, FolderUp, ShieldCheck, Trash2, Type, Unplug } from 'lucide-react';
import { useState } from 'react';
import { canPickFolders } from '../../lib/picking.ts';
import type { PeerView } from '../../lib/session.ts';
import { Status, type Tone } from '../../ui/Status.tsx';
import { checkbox, checkboxLabel, primaryButton, quietButton, rowButton } from '../../ui/styles.ts';
import { PEER_STATUS } from '../describe.ts';
import { Panel } from '../Panel.tsx';

const TONE: Record<PeerView['state'], Tone> = {
  connected: 'success',
  connecting: 'busy',
  rejected: 'error',
  blocked: 'warning',
};

interface DeviceProps {
  peer: PeerView | undefined;
  /** With other devices in the room, this one cannot be left alone. */
  alone: boolean;
  onFiles: () => void;
  onFolder: () => void;
  onText: () => void;
  onVerify: () => void;
  onAutoAccept: (on: boolean) => void;
  onForget: () => void;
  onLeave: () => void;
}

export function Device(props: DeviceProps) {
  const { peer, alone } = props;
  if (!peer) return <Gone />;
  const ready = peer.state === 'connected';
  return (
    <Panel title={peer.name}>
      <p role="status">
        <Status tone={TONE[peer.state]}>{PEER_STATUS[peer.state]}</Status>
      </p>
      {peer.trusted && (
        <p>
          <Status tone="success">Verified</Status>
        </p>
      )}
      <div>
        <button type="button" className={rowButton} disabled={!ready} onClick={props.onFiles}>
          <FileUp aria-hidden="true" className="size-6" />
          Send files
        </button>
        {canPickFolders && (
          <button type="button" className={rowButton} disabled={!ready} onClick={props.onFolder}>
            <FolderUp aria-hidden="true" className="size-6" />
            Send a folder
          </button>
        )}
        <button type="button" className={rowButton} disabled={!ready} onClick={props.onText}>
          <Type aria-hidden="true" className="size-6" />
          Send text or code
        </button>
        {peer.code && !peer.trusted && (
          <button type="button" className={rowButton} onClick={props.onVerify}>
            <ShieldCheck aria-hidden="true" className="size-6" />
            Verify {peer.name}
          </button>
        )}
        {peer.trusted && (
          <>
            <AutoAccept initial={peer.trusted.autoAccept} onChange={props.onAutoAccept} />
            <button type="button" className={rowButton} onClick={props.onForget}>
              <Trash2 aria-hidden="true" className="size-6" />
              Forget device
            </button>
          </>
        )}
        <button type="button" className={rowButton} onClick={props.onLeave}>
          <Unplug aria-hidden="true" className="size-6" />
          {alone ? 'Disconnect' : 'Leave the room'}
        </button>
      </div>
    </Panel>
  );
}

/** Has its own state, because saving takes a moment and the tick must not flicker. */
function AutoAccept({ initial, onChange }: { initial: boolean; onChange: (on: boolean) => void }) {
  const [on, setOn] = useState(initial);
  return (
    <label className={`${checkboxLabel} px-4`}>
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

function Gone() {
  return (
    <Panel title="Device">
      <p role="status">This device has left.</p>
    </Panel>
  );
}

interface VerifyProps {
  peer: PeerView | undefined;
  /** Includes the number that was on screen. */
  onResult: (code: string, matches: boolean) => void;
  onCancel: () => void;
}

export function Verify({ peer, onResult, onCancel }: VerifyProps) {
  if (peer?.state !== 'connected') return <Gone />;
  const { name, code } = peer;
  return (
    <Panel title={`Verify ${name}`} question>
      <p>Choose Verify on the other device too. Both screens must show this number:</p>
      <p data-testid="match-code" className="big-code">
        {code ? `${code.slice(0, 3)} ${code.slice(3)}` : 'Reconnecting…'}
      </p>
      <p>
        If they match, nobody is in between, and this browser will recognise the device next time.
      </p>
      <button
        type="button"
        className={primaryButton}
        disabled={!code}
        onClick={() => code && onResult(code, true)}
      >
        They match
      </button>
      <button
        type="button"
        className={quietButton}
        disabled={!code}
        onClick={() => code && onResult(code, false)}
      >
        Different
      </button>
      <button type="button" className={quietButton} onClick={onCancel}>
        Cancel
      </button>
    </Panel>
  );
}
