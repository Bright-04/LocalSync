import { parseCode } from '@localsync/protocol';
import { useEffect, useState } from 'react';
import { Home } from './ui/Home.tsx';
import { Notice } from './ui/Notice.tsx';
import { Room } from './ui/Room.tsx';

/** The code lives after `#`, which browsers never send to a server. */
const codeFromUrl = () => parseCode(location.hash.slice(1));

export default function App() {
  const [code, setCode] = useState(codeFromUrl);

  useEffect(() => {
    const onHashChange = () => setCode(codeFromUrl());
    addEventListener('hashchange', onHashChange);
    return () => removeEventListener('hashchange', onHashChange);
  }, []);

  const supported = isSecureContext && 'RTCPeerConnection' in window;

  return (
    <div className="min-h-dvh bg-[#0B0F19] text-slate-200 font-sans">
      <div className="mx-auto max-w-3xl px-5 py-8">
        <h1 className="mb-8 text-lg font-bold tracking-tight text-white">
          <a href="#home">LocalSync</a>
        </h1>
        {!supported ? (
          <Notice title="This page needs HTTPS and a current browser">
            Open LocalSync over https:// in Chrome, Edge, Firefox or Safari.
          </Notice>
        ) : code ? (
          <Room key={code} code={code} />
        ) : (
          <Home />
        )}
      </div>
    </div>
  );
}
