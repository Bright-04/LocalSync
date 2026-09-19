import { useEffect, useState } from 'react';
import { type TrustedDevice, trustStore } from '../lib/trust.ts';
import { quietButton } from './styles.ts';

/** Devices that can connect again without a scan. */
export function RememberedDevices() {
  const [devices, setDevices] = useState<TrustedDevice[]>([]);

  const load = async () => setDevices(await (await trustStore()).devices());
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once
  useEffect(() => void load(), []);

  if (devices.length === 0) return null;

  const forget = async (key: string) => {
    await (await trustStore()).forget(key);
    await load();
  };

  return (
    <section aria-labelledby="remembered">
      <h2 id="remembered" className="font-semibold text-white">
        Your devices
      </h2>
      <p className="mt-1 text-sm text-slate-400">
        Press Connect here, and on the other device press Connect beside this one.
      </p>
      <ul className="mt-3 space-y-2">
        {devices.map(({ key, name, room }) => (
          <li
            key={key}
            className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 p-4"
          >
            <span className="min-w-0 flex-1 truncate font-medium text-white">{name}</span>
            <a href={`#${room}`} aria-label={`Connect to ${name}`} className={quietButton}>
              Connect
            </a>
            <button
              type="button"
              aria-label={`Forget ${name}`}
              className={quietButton}
              onClick={() => void forget(key)}
            >
              Forget
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
