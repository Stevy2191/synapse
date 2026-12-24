// Small pure helpers, kept apart from Electron so they can be tested with plain Node.

/** What someone typed as their Synapse address → a clean origin ("https://notes.example.com"), or null. */
export function cleanAddress(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  // Without http(s)://, assume https, except for addresses on the home network.
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    const host = s.split(/[/:]/)[0];
    const local = host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || /\.(local|lan|home|internal)$/i.test(host);
    s = `${local ? 'http' : 'https'}://${s}`;
  }
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch { return null; }
}

export function originOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'app:' ? `app://${u.host}` : u.origin;
  } catch { return ''; }
}

/** Permissions a page may use: the app's own pages and the person's Synapse, nobody else. */
const ALLOWED = new Set(['media', 'display-capture', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'persistent-storage', 'local-network-access', 'local-network', 'loopback-network']);
export function mayUse(permission, origin, server) {
  if (!ALLOWED.has(permission)) return false;
  const o = originOf(origin);
  return !!o && (o === 'app://synapse' || o === server);
}

/** The one-time code in a synapse://signin?code=… link, or null. */
export function signInCode(url) {
  try {
    const u = new URL(url);
    const code = u.searchParams.get('code');
    return u.protocol === 'synapse:' && u.host === 'signin' && /^[A-Za-z0-9_-]{16,64}$/.test(code) ? code : null;
  } catch { return null; }
}
