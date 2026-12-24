// Starts the Synapse server inside the Mac app (copied next to the server's src/ by scripts/stage.mjs).
// There is one person and no password screen: the app asks this process for a session, never over the network.
import crypto from 'node:crypto';
import { db } from './src/db/index.js';
import { createUser } from './src/users.js';
import { sessionFor } from './src/routes/security.js';

// After restoring a backup from a server, this is that server's first admin.
const owner = () => db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY created_at LIMIT 1").get();

if (!owner()) {
  const name = (process.env.SYNAPSE_LOCAL_USER || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 32);
  await createUser({ username: name.length >= 2 ? name : 'me', email: 'me@this-mac.local', password: crypto.randomBytes(32).toString('base64url') }, () => 'admin');
}
process.parentPort.on('message', ({ data }) => {
  if (data?.type !== 'session') return;
  try { process.parentPort.postMessage({ type: 'session', ...sessionFor(owner().id) }); } catch (err) { process.parentPort.postMessage({ type: 'session', error: err.message }); }
});
await import('./src/index.js');
for (let i = 0; ; i++) {
  try { if ((await fetch(`http://127.0.0.1:${process.env.PORT}/api/health`)).ok) break; } catch { /* not yet */ }
  if (i > 100) throw new Error('The server did not start');
  await new Promise(r => setTimeout(r, 100));
}
process.parentPort.postMessage({ type: 'ready' });
