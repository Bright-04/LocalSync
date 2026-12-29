import { CODE_LENGTH, isPin, parseCode } from '@localsync/protocol';
import { type FormEvent, useState } from 'react';
import type { TrustedDevice } from '../../lib/trust.ts';
import { CopyButton } from '../../ui/CopyButton.tsx';
import { QrCode } from '../../ui/QrCode.tsx';
import { primaryButton, problem, quietButton, textInput } from '../../ui/styles.ts';
import { Panel } from '../Panel.tsx';

interface AddDeviceProps {
  /** Null until the server has answered. */
  code: string | null;
  pin: string | null;
  error: string | null;
  /** Whether other devices are in the room already. A new PIN needs an empty one. */
  occupied: boolean;
  onCreate: (pin: string | null) => void;
}

/** Shows how another device gets into this room. */
export function AddDevice({ code, pin, error, occupied, onCreate }: AddDeviceProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const url = `${location.origin}/#${code}`;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isPin(typed)) return;
    onCreate(typed);
    setTyped(null);
  };

  return (
    <Panel title="Add a device">
      {code ? (
        <>
          <QrCode text={url} label="QR code that joins this room" />
          <p data-testid="room-code" className="big-code">
            {code}
          </p>
          <p className="text-center">Scan it with the other device, or enter the code there.</p>
          {pin && (
            <p className="text-center">
              PIN: <strong className="tracking-widest">{pin}</strong>
            </p>
          )}
          <CopyButton text={url} label="Copy link" />
        </>
      ) : (
        <p role="status" className="text-center">
          {error ? '' : 'Creating a room…'}
        </p>
      )}
      {error && (
        <>
          <p role="alert" className={problem}>
            {error}
          </p>
          <button type="button" className={primaryButton} onClick={() => onCreate(null)}>
            Try again
          </button>
        </>
      )}
      {code && !pin && !occupied && typed === null && (
        <button type="button" className={quietButton} onClick={() => setTyped('')}>
          Use a PIN
        </button>
      )}
      {code && typed !== null && (
        <form onSubmit={submit} className="space-y-2">
          <p>Whoever joins must also know this PIN. The room gets a new code.</p>
          <div className="flex gap-2">
            <PinField label="PIN for the new room" value={typed} onChange={setTyped} />
            <button type="submit" className={primaryButton} disabled={!isPin(typed)}>
              Use it
            </button>
          </div>
        </form>
      )}
    </Panel>
  );
}

function PinField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      aria-label={label}
      className={`${textInput} min-w-0 tracking-widest`}
      inputMode="numeric"
      autoComplete="off"
      maxLength={8}
      placeholder="4 to 8 digits"
      // biome-ignore lint/a11y/noAutofocus: the person has just asked for this field
      autoFocus
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function EnterCode({ onJoin }: { onJoin: (code: string) => void }) {
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(false);
  const join = (event: FormEvent) => {
    event.preventDefault();
    const code = parseCode(typed);
    if (code) onJoin(code);
    else setWrong(true);
  };
  return (
    <Panel title="Enter a room code">
      <form onSubmit={join} className="space-y-3">
        <label className="block space-y-2">
          <span className="block">
            Room code
            <span className="block text-muted-foreground">It is shown on the other device.</span>
          </span>
          <input
            className={`${textInput} tracking-widest uppercase`}
            value={typed}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        {wrong && (
          <p role="alert" className={problem}>
            A room code has {CODE_LENGTH} letters and numbers.
          </p>
        )}
        <button type="submit" className={`${primaryButton} w-full`}>
          Join
        </button>
      </form>
    </Panel>
  );
}

interface EnterPinProps {
  problem: string;
  onSubmit: (pin: string) => void;
  onCancel: () => void;
}

export function EnterPin({ problem, onSubmit, onCancel }: EnterPinProps) {
  const [typed, setTyped] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isPin(typed)) onSubmit(typed);
  };
  return (
    <Panel title="This room needs a PIN" question noBack>
      <p role="status">{problem}</p>
      <form onSubmit={submit} className="flex flex-col items-center gap-3">
        <PinField label="PIN" value={typed} onChange={setTyped} />
        <button type="submit" className={primaryButton} disabled={!isPin(typed)}>
          Join
        </button>
        <button type="button" className={quietButton} onClick={onCancel}>
          Cancel
        </button>
      </form>
    </Panel>
  );
}

interface WaitingProps {
  device: TrustedDevice;
  onStop: () => void;
  onForget: () => void;
}

/** For a saved device that has not chosen this one yet. */
export function WaitingForDevice({ device, onStop, onForget }: WaitingProps) {
  return (
    <Panel title={device.name}>
      <p role="status">Waiting. Choose this device there too.</p>
      <p>
        On {device.name}, open LocalSync and choose this device in the list. You can leave this
        panel: the connection starts by itself.
      </p>
      <button type="button" className={quietButton} onClick={onStop}>
        Stop waiting
      </button>
      <button type="button" className={quietButton} onClick={onForget}>
        Forget device
      </button>
    </Panel>
  );
}
