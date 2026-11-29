import { useEffect, useState } from 'preact/hooks';

import { Admin } from './admin/Admin';
import { Home } from './Home';
import { Reveal } from './Reveal';

/** Three pages: / (create an event), /admin/<id>#<token> (organize), /s/<id>#<key> (one giver's envelope). */
export const App = () => {
  // The fragment holds the key (or the admin token): a new one, pasted into the same tab, is a new page.
  const [{ path, hash }, setLocation] = useState({ path: location.pathname, hash: location.hash });
  useEffect(() => {
    const onChange = () => setLocation({ path: location.pathname, hash: location.hash });
    addEventListener('popstate', onChange);
    addEventListener('hashchange', onChange);
    return () => {
      removeEventListener('popstate', onChange);
      removeEventListener('hashchange', onChange);
    };
  }, []);

  const envelope = /^\/s\/([\w-]+)$/u.exec(path)?.[1];
  if (envelope) {
    return <Reveal key={`${envelope}${hash}`} envelopeId={envelope} />;
  }
  const admin = /^\/admin\/([\w-]+)$/u.exec(path)?.[1];
  if (admin) {
    return <Admin key={`${admin}${hash}`} eventId={admin} />;
  }
  return <Home />;
};
