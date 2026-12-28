import { MonitorSmartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type TrustedDevice, trustStore } from '../lib/trust.ts';
import { Container } from './Container.tsx';
import { plainButton, quietButton } from './styles.ts';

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
    <Container title="Your devices">
      <p className="text-sm text-muted-foreground">
        Press Connect here, and on the other device press Connect beside this one.
      </p>
      <ul className="mt-2 divide-y divide-border">
        {devices.map(({ key, name, room }) => (
          <li key={key} className="flex items-center gap-3 py-3 last:pb-0">
            <span className="sq sq-tile hidden size-11 shrink-0 items-center justify-center sm:flex">
              <MonitorSmartphone aria-hidden="true" className="size-5 text-kind-document" />
            </span>
            <span className="min-w-0 flex-1 truncate font-bold text-heading">{name}</span>
            <button
              type="button"
              aria-label={`Forget ${name}`}
              className={plainButton}
              onClick={() => void forget(key)}
            >
              Forget
            </button>
            <a href={`#${room}`} aria-label={`Connect to ${name}`} className={quietButton}>
              Connect
            </a>
          </li>
        ))}
      </ul>
    </Container>
  );
}
