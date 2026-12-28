import { parseCode } from '@localsync/protocol';
import { ArrowLeftRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { parseShareLink } from './lib/rooms.ts';
import { Get } from './ui/Get.tsx';
import { History } from './ui/History.tsx';
import { Home } from './ui/Home.tsx';
import { Notice } from './ui/Notice.tsx';
import { Room } from './ui/Room.tsx';
import { Share } from './ui/Share.tsx';

/** Everything is after `#`, which browsers never send to a server. */
const placeFromUrl = () => location.hash.slice(1);

function Place({ place }: { place: string }) {
  if (place === 'share') return <Share />;
  if (place === 'history') return <History />;
  const link = parseShareLink(place);
  if (link) return <Get key={place} link={link} />;
  if (place.startsWith('get-')) {
    return (
      <Notice title="This link is not complete">Copy the whole link, or ask for it again.</Notice>
    );
  }
  const code = parseCode(place);
  return code ? <Room key={code} code={code} /> : <Home />;
}

export default function App() {
  const [place, setPlace] = useState(placeFromUrl);

  useEffect(() => {
    const onHashChange = () => setPlace(placeFromUrl());
    addEventListener('hashchange', onHashChange);
    return () => removeEventListener('hashchange', onHashChange);
  }, []);

  const supported = isSecureContext && 'RTCPeerConnection' in window;

  return (
    <div className="min-h-dvh bg-background font-sans text-foreground">
      <div className="bg-topbar">
        <h1 className="mx-auto max-w-5xl px-4 text-base font-bold text-on-topbar sm:px-6">
          <a
            href="#home"
            className="inline-flex min-h-12 items-center gap-2 focus-visible:outline-2 focus-visible:outline-on-topbar"
          >
            <ArrowLeftRight aria-hidden="true" className="size-5" />
            LocalSync
          </a>
        </h1>
      </div>
      <div className="mx-auto max-w-5xl px-4 pt-6 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-6">
        {!supported ? (
          <Notice title="This page needs HTTPS and a current browser">
            Open LocalSync over https:// in Chrome, Edge, Firefox or Safari.
          </Notice>
        ) : (
          <Place place={place} />
        )}
      </div>
    </div>
  );
}
