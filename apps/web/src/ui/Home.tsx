import { CODE_LENGTH, isPin, parseCode } from '@localsync/protocol';
import { type FormEvent, useState } from 'react';
import { loadName, saveName, savePin } from '../lib/device.ts';
import { RememberedDevices } from './RememberedDevices.tsx';
import { primaryButton, quietButton, textInput } from './styles.ts';

export function Home() {
  const [name, setName] = useState(loadName);
  const [typed, setTyped] = useState('');
  /** Null while the room is open to anyone with the code. */
  const [pin, setPin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (pin !== null && !isPin(pin)) {
      setError('A PIN has 4 to 8 digits.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/rooms', { method: 'POST', ...(pin ? { body: pin } : {}) });
      if (response.status === 429) throw new Error('Too many tries. Wait a minute.');
      if (!response.ok) throw new Error('Could not create a room. Try again.');
      const { code } = (await response.json()) as { code: string };
      if (pin) savePin(code, pin);
      location.hash = code;
    } catch (cause) {
      setError(
        cause instanceof TypeError
          ? 'No internet connection. It is needed to connect your devices.'
          : (cause as Error).message,
      );
      setBusy(false);
    }
  };

  const join = (event: FormEvent) => {
    event.preventDefault();
    const code = parseCode(typed);
    if (code) location.hash = code;
    else setError(`A room code has ${CODE_LENGTH} letters and numbers.`);
  };

  return (
    <main className="space-y-8">
      <header>
        <h2 className="text-3xl font-bold tracking-tight text-white">
          Send files between nearby devices
        </h2>
        <p className="mt-3 text-slate-400">
          Files go straight from one device to the other. Nothing is uploaded or installed.
        </p>
      </header>

      <RememberedDevices />

      <label className="block text-sm text-slate-400">
        This device's name
        <input
          className={`${textInput} mt-2`}
          value={name}
          maxLength={40}
          onChange={(event) => {
            setName(event.target.value);
            saveName(event.target.value);
          }}
        />
      </label>

      <button
        type="button"
        className={`${primaryButton} w-full`}
        disabled={busy}
        onClick={() => void create()}
      >
        {busy ? 'Creating…' : 'Create a room'}
      </button>

      <div className="space-y-3 text-sm text-slate-300">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-indigo-500"
            checked={pin !== null}
            onChange={(event) => setPin(event.target.checked ? '' : null)}
          />
          Ask for a PIN to join
        </label>
        {pin !== null && (
          <input
            aria-label="PIN for the new room"
            className={`${textInput} font-mono tracking-widest`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            placeholder="4 to 8 digits"
            value={pin}
            onChange={(event) => setPin(event.target.value)}
          />
        )}
      </div>

      <form onSubmit={join} className="space-y-2">
        <label htmlFor="code" className="text-sm text-slate-400">
          Or join with a code
        </label>
        <div className="flex gap-3">
          <input
            id="code"
            className={`${textInput} font-mono uppercase tracking-widest`}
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
      </form>

      {error && (
        <p role="alert" className="text-sm text-rose-400">
          {error}
        </p>
      )}
    </main>
  );
}
