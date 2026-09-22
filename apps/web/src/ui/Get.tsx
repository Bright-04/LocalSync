import { useMemo } from 'react';
import type { ShareLink } from '../lib/rooms.ts';
import type { PeerView } from '../lib/session.ts';
import { ItemList } from './ItemList.tsx';
import { Notice } from './Notice.tsx';
import { SaveTo } from './SaveTo.tsx';
import { useLeaveWarning, useSession } from './useSession.ts';

/** What someone sees who opened a share link. */
export function Get({ link }: { link: ShareLink }) {
  const { code, hostId, secret } = link;
  const joining = useMemo(() => ({ code, role: { secret, hostId } }), [code, hostId, secret]);
  const { room, peers, items, actions } = useSession(joining);
  useLeaveWarning(items.some(({ state }) => state === 'active' || state === 'interrupted'));

  if (room === 'not-found') {
    return (
      <Notice title="This link has ended">
        The page that shared it was closed. Ask for a new link.
      </Notice>
    );
  }
  if (room === 'full') {
    return (
      <Notice title="Too many people are using this link">
        Wait until someone is finished, then reload this page.
      </Notice>
    );
  }
  if (room === 'replaced') {
    return <Notice title="This link is open in another tab">Continue there.</Notice>;
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6">
      {items.length === 0 && <Waiting host={peers[0]} joined={room === 'open'} />}
      {items.length > 0 && actions && (
        <ItemList title="Shared with you" items={items} actions={actions} />
      )}
      <SaveTo />
    </main>
  );
}

function Waiting({ host, joined }: { host: PeerView | undefined; joined: boolean }) {
  const [title, detail] = explain(host, joined);
  return (
    <Notice title={title}>
      <p role="status">{detail}</p>
    </Notice>
  );
}

function explain(host: PeerView | undefined, joined: boolean): [title: string, detail: string] {
  if (!joined) return ['Opening the link…', 'This takes a moment.'];
  if (!host) return ['The sender is away', 'Their page must be open. This one keeps trying.'];
  if (host.refused === 'proof') {
    return ['This link is not complete', 'Copy the whole link, or ask for it again.'];
  }
  if (host.refused === 'person') return ['Not shared with you', `${host.name} refused.`];
  if (host.state === 'blocked') {
    return [
      'The devices cannot reach each other',
      'This network may block direct connections. Try the same Wi-Fi, without a guest network or VPN.',
    ];
  }
  if (host.state !== 'connected' || !host.code) return ['Connecting…', 'Looking for the sender.'];
  return [`Waiting for ${host.name}`, 'They may have to allow the download first.'];
}
