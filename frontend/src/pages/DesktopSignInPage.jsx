// /desktop-signin: opened in the normal browser by the Synapse desktop app, so passkeys work.
// Confirms, then hands the app a one-time code through its synapse:// link.
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import api from '../api';
import { useStore } from '../stores/useStore';
import Logo from '../components/Logo';

export default function DesktopSignInPage() {
  const user = useStore(s => s.user);
  const token = useStore(s => s.token);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const challenge = new URLSearchParams(location.search).get('challenge') || '';

  if (!token) {
    sessionStorage.setItem('synapse.afterLogin', location.pathname + location.search);
    return <Navigate to="/login" replace />;
  }

  const allow = async () => {
    setBusy(true); setError('');
    // If the session here has expired, signing in again should come back to this page.
    sessionStorage.setItem('synapse.afterLogin', location.pathname + location.search);
    try {
      const { data } = await api.post('/auth/desktop/code', { challenge });
      sessionStorage.removeItem('synapse.afterLogin');
      const url = `synapse://signin?code=${encodeURIComponent(data.code)}`;
      setLink(url);
      location.href = url;
    } catch (err) { setError(err.response?.data?.error || 'Something went wrong. Please try again.'); }
    finally { setBusy(false); }
  };

  const btn = { width: '100%', padding: '12px 0', borderRadius: 10, border: 'none', background: 'var(--accent)', color: '#fff', font: '700 15px var(--font-display)', cursor: 'pointer' };
  return (
    <div style={{ background: 'var(--bg-base)', minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="fade-in" style={{ width: 'min(400px, 100%)', padding: 40, background: 'var(--bg-surface)', borderRadius: 16, border: '1px solid var(--border)', boxShadow: 'var(--shadow)', textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'center' }}><Logo size={64} /></div>
        <h1 style={{ font: '700 22px var(--font-display)', color: 'var(--text-primary)', margin: '14px 0 8px' }}>{link ? 'You can go back to the app' : 'Sign in to the Synapse app?'}</h1>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 20 }}>
          {link
            ? 'If your browser asks, allow it to open Synapse. Nothing happened? Use the button below.'
            : <>The Synapse app on this computer will be signed in as <b>{user?.display_name || user?.username}</b>. Only continue if you started this from the app.</>}
        </p>
        {link ? <a href={link} style={{ ...btn, display: 'block', textDecoration: 'none' }}>Open Synapse</a>
          : <button type="button" style={btn} disabled={busy} onClick={allow}>{busy ? '…' : 'Sign in to the app'}</button>}
        {error && <p role="alert" style={{ color: 'var(--danger, #ef4444)', fontSize: 13, marginTop: 14 }}>{error}</p>}
      </div>
    </div>
  );
}
