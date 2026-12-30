import { useEffect, useState } from 'react';
import { type ItemView, isFinished } from '../lib/items.ts';
import type { PeerView, Session } from '../lib/session.ts';
import type { ShareDraft } from './panels/share.tsx';

const nobody: ReadonlyMap<string, string> = new Map();

/** Gives the shared files to guests, and returns those who wait for a yes. */
export function useSharing(
  /** Null while nothing is shared. A new object means a new link. */
  content: ShareDraft | null,
  ask: boolean,
  session: Session | null,
  peers: readonly PeerView[],
  items: readonly ItemView[],
) {
  /** Page loads of guests that got the files or a no. A reload asks again. */
  const [state, setState] = useState({ content, answered: nobody });
  const answered = state.content === content ? state.answered : nobody;

  // Without a code, the guest has not proved yet that it has the link.
  const waiting = content
    ? peers.filter(
        ({ id, instance, state, code }) =>
          state === 'connected' && code && answered.get(id) !== instance,
      )
    : [];
  /** Unfinished items continue by themselves, so they must not be sent twice. */
  const isGetting = (peer: PeerView, text: boolean) =>
    items.some((i) => i.peerId === peer.id && !isFinished(i.state) && Boolean(i.text) === text);
  const isKnown = (guest: PeerView) => isGetting(guest, true) || isGetting(guest, false);

  const answer = (guests: PeerView[], allow: boolean) => {
    if (!session || !content || guests.length === 0) return;
    for (const guest of guests) {
      if (!allow) {
        session.turnAway(guest.id);
        continue;
      }
      if (content.text && !isGetting(guest, true)) session.sendText([guest.id], content.text, '');
      if (content.files.length > 0 && !isGetting(guest, false)) {
        session.sendFiles([guest.id], content.files);
      }
    }
    setState({
      content,
      answered: new Map([...answered, ...guests.map((g) => [g.id, g.instance] as const)]),
    });
  };

  useEffect(() => answer(ask ? waiting.filter(isKnown) : waiting, true));
  return { requests: ask ? waiting.filter((guest) => !isKnown(guest)) : [], answer };
}
