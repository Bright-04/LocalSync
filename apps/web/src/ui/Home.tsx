import { CODE_LENGTH, parseCode } from '@localsync/protocol';
import { type FormEvent, useState } from 'react';
import { loadName, saveName } from '../lib/device.ts';
import { primaryButton, quietButton, textInput } from './styles.ts';

export function Home() {
  const [name, setName] = useState(loadName);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/rooms', { method: 'POST' });
      if (response.status === 429) throw new Error('Too many tries. Wait a minute.');
      if (!response.ok) throw new Error('Could not create a room. Try again.');
      const { code } = (await response.json()) as { code: string };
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
