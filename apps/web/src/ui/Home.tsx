import { CODE_LENGTH, isPin, parseCode } from '@localsync/protocol';
import { Link2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { loadName, saveName, savePin } from '../lib/device.ts';
import { createRoom } from '../lib/rooms.ts';
import { Container } from './Container.tsx';
import { RememberedDevices } from './RememberedDevices.tsx';
import { Status } from './Status.tsx';
import {
  checkbox,
  checkboxLabel,
  fieldLabel,
  pageTitle,
  plainButton,
  primaryButton,
  quietButton,
  textInput,
} from './styles.ts';

export function Home() {
  const [name, setName] = useState(loadName);
  const [typed, setTyped] = useState('');
  /** Null while the room is open to anyone with the code. */
  const [pin, setPin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Shown beside the control that caused it. */
  const [error, setError] = useState<{ at: 'create' | 'join'; message: string } | null>(null);

  const create = async () => {
    if (pin !== null && !isPin(pin)) {
      setError({ at: 'create', message: 'A PIN has 4 to 8 digits.' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const code = await createRoom(pin);
      if (pin) savePin(code, pin);
      location.hash = code;
    } catch (cause) {
      setError({ at: 'create', message: (cause as Error).message });
      setBusy(false);
    }
  };

  const join = (event: FormEvent) => {
    event.preventDefault();
    const code = parseCode(typed);
    if (code) location.hash = code;
    else setError({ at: 'join', message: `A room code has ${CODE_LENGTH} letters and numbers.` });
  };

  return (
    <main className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 basis-80 grow">
          <h2 className={pageTitle}>Send files between nearby devices</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Files go straight from one device to the other. Nothing is uploaded or installed.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="#share" className={quietButton}>
            <Link2 aria-hidden="true" className="size-4" />
            Share files by link
          </a>
          <a href="#history" className={plainButton}>
            History
          </a>
        </div>
      </header>

      <RememberedDevices />

      <div className="grid gap-6 md:grid-cols-2">
        <Container title="Connect a new device">
          <p className="mb-4 text-sm text-muted-foreground">
            You get a QR code to scan with the other device.
          </p>
          <button
            type="button"
            className={`${primaryButton} w-full`}
            disabled={busy}
            onClick={() => void create()}
          >
            {busy ? 'Creating…' : 'Create a room'}
          </button>
          <label className={`${checkboxLabel} mt-3`}>
            <input
              type="checkbox"
              className={checkbox}
              checked={pin !== null}
              onChange={(event) => setPin(event.target.checked ? '' : null)}
            />
            Ask for a PIN to join
          </label>
          {pin !== null && (
            <input
              aria-label="PIN for the new room"
              className={`${textInput} mt-1 font-mono tracking-widest`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              placeholder="4 to 8 digits"
              value={pin}
              onChange={(event) => setPin(event.target.value)}
            />
          )}
          {error?.at === 'create' && <Problem>{error.message}</Problem>}
        </Container>

        <Container title="Join a room">
          <form onSubmit={join}>
            <label htmlFor="code" className={fieldLabel}>
              Room code
            </label>
            <p className="mt-0.5 mb-2 text-sm text-muted-foreground">
              It is shown on the other device.
            </p>
            <div className="flex gap-3">
              <input
                id="code"
                className={`${textInput} font-mono tracking-widest uppercase`}
                value={typed}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(event) => setTyped(event.target.value)}
              />
              <button type="submit" className={quietButton}>
                Join
              </button>
            </div>
            {error?.at === 'join' && <Problem>{error.message}</Problem>}
          </form>
        </Container>
      </div>

      <label className={`${fieldLabel} max-w-sm`}>
        This device's name
        <input
          className={`${textInput} mt-2 font-normal`}
          value={name}
          maxLength={40}
          onChange={(event) => {
            setName(event.target.value);
            saveName(event.target.value);
          }}
        />
      </label>
    </main>
  );
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="mt-2">
      <Status tone="error">{children}</Status>
    </p>
  );
}
