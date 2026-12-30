import { useEffect, useState } from 'react';
import { Console } from './menu/Console.tsx';
import { Question } from './menu/panels/Question.tsx';

/** Everything is after `#`, which browsers never send to a server. */
const placeFromUrl = () => location.hash.slice(1);

export default function App() {
  const [place, setPlace] = useState(placeFromUrl);

  useEffect(() => {
    const onHashChange = () => setPlace(placeFromUrl());
    addEventListener('hashchange', onHashChange);
    return () => removeEventListener('hashchange', onHashChange);
  }, []);

  if (!isSecureContext || !('RTCPeerConnection' in window)) {
    return (
      <div className="console">
        <Question title="This page needs HTTPS and a current browser" answers={[]} noBack>
          Open LocalSync over https:// in Chrome, Edge, Firefox or Safari.
        </Question>
      </div>
    );
  }
  return <Console place={place} />;
}
