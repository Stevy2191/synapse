// "On this Mac only": runs the normal Synapse server inside the app, reachable from this Mac alone, with its
// data in the app's own folder. Same code as the Docker image; scripts/stage.mjs puts it in the app.
import { app, utilityProcess } from 'electron';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const PORT = 47613; // fixed, because the browser part keeps its data per address
const parts = () => process.env.SYNAPSE_STAGE || process.resourcesPath;
let child = null;
let port = 0;
let stopping = false;
let waiting = [];

const free = p => new Promise(resolve => {
  const s = net.createServer();
  s.once('error', () => resolve(0));
  s.listen(p, '127.0.0.1', () => { const got = s.address().port; s.close(() => resolve(got)); });
});

export async function startLocal({ dir, onRestart }) {
  port ||= (await free(PORT)) || (await free(0));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const log = fs.createWriteStream(path.join(dir, 'synapse.log'), { flags: 'w', mode: 0o600 });
  const startedAt = Date.now();
  child = utilityProcess.fork(path.join(parts(), 'backend', 'desktop.mjs'), [], {
    serviceName: 'Synapse local server', stdio: 'pipe', cwd: dir,
    env: {
      HOME: os.homedir(), TMPDIR: os.tmpdir(), LANG: process.env.LANG || 'en_US.UTF-8', NODE_ENV: 'production',
      PATH: [path.join(parts(), 'bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(path.delimiter),
      HOST: '127.0.0.1', PORT: String(port), DATA_DIR: dir, FRONTEND_DIST: path.join(parts(), 'frontend'),
      SYNAPSE_LOCAL_USER: os.userInfo().username,
      ...(process.env.SPEECH_MODELS_BASE ? { SPEECH_MODELS_BASE: process.env.SPEECH_MODELS_BASE } : {}),
    },
  });
  child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
  const ready = new Promise((resolve, reject) => {
    child.on('message', m => {
      if (m.type === 'ready') resolve();
      if (m.type === 'session') { waiting.forEach(w => w(m)); waiting = []; }
    });
    child.once('exit', code => {
      child = null;
      reject(new Error(`it stopped (${code}). Details: ${path.join(dir, 'synapse.log')}`));
      // Restoring a backup ends the server on purpose; Docker would start it again, so the app does too.
      if (!stopping && Date.now() - startedAt > 5000) startLocal({ dir, onRestart }).then(onRestart, err => console.error(err));
    });
  });
  await ready;
  return `http://127.0.0.1:${port}`;
}

/** A fresh signed-in session for the one person who uses this Mac's Synapse. */
export function localSession() {
  return new Promise((resolve, reject) => {
    if (!child) return reject(new Error('Synapse isn’t running on this Mac'));
    const t = setTimeout(() => reject(new Error('Synapse didn’t answer on this Mac')), 10_000);
    waiting.push(m => { clearTimeout(t); m.error ? reject(new Error(m.error)) : resolve(m); });
    child.postMessage({ type: 'session' });
  });
}

export function stopLocal() {
  stopping = true;
  if (!child) return Promise.resolve();
  return new Promise(resolve => {
    const t = setTimeout(resolve, 6000);
    child.once('exit', () => { clearTimeout(t); resolve(); });
    child.kill();
  });
}
