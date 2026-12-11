import { useCallback, useEffect, useState } from 'react';
import { api, banNotice } from './api.js';
import Dashboard from './components/Dashboard.jsx';
import Login from './components/Login.jsx';

/** What the sign-in page says after being sent back to it. */
function noticeFor(err) {
  if (err?.code === 'IP_BANNED') return banNotice(err);
  return null;
}

export default function App() {
  const [view, setView] = useState({ name: 'loading', notice: null });

  useEffect(() => {
    api
      .session()
      .then(() => setView({ name: 'dashboard', notice: null }))
      .catch((err) => setView({ name: 'login', notice: noticeFor(err) }));
  }, []);

  const signedOut = useCallback((err) => setView({ name: 'login', notice: noticeFor(err) }), []);
  const signedIn = useCallback(() => setView({ name: 'dashboard', notice: null }), []);

  if (view.name === 'loading') return <div className="min-h-dvh bg-ground" />;
  if (view.name === 'login') return <Login notice={view.notice} onSignedIn={signedIn} />;
  return <Dashboard onSignedOut={signedOut} />;
}
