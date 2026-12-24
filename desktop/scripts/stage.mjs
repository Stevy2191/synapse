// Collects what "On this Mac only" needs: the server + its packages, the built web app and ffmpeg (reads recordings).
//   node scripts/stage.mjs [darwin|linux] [arm64|x64]      → dist/stage-<platform>-<arch>/
// Build the web app first (cd ../frontend && npm ci && npm run build).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
// The first version whose database driver works in Electron as well as Node (12 is built for one exact Node version).
const SQLITE = '13.2.0';
const FFMPEG = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/';
const FFMPEG_SHA256 = JSON.parse(fs.readFileSync(path.join(root, 'scripts/ffmpeg.json'), 'utf8'));

export async function stage(platform, arch) {
  const repo = path.resolve(root, '..');
  const out = path.join(root, 'dist', `stage-${platform}-${arch}`);
  const web = path.join(repo, 'frontend/dist');
  if (!fs.existsSync(path.join(web, 'index.html'))) throw new Error('Build the web app first: cd frontend && npm run build');
  fs.rmSync(out, { recursive: true, force: true });
  const backend = path.join(out, 'backend');
  fs.mkdirSync(path.join(out, 'bin'), { recursive: true });
  fs.cpSync(path.join(repo, 'backend/src'), path.join(backend, 'src'), { recursive: true });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(repo, 'backend', f), path.join(backend, f));
  fs.copyFileSync(path.join(root, 'desktop-server.mjs'), path.join(backend, 'desktop.mjs'));
  fs.cpSync(web, path.join(out, 'frontend'), { recursive: true });

  const npm = (...a) => execFileSync('npm', [...a, '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--silent'], { cwd: backend, stdio: 'inherit' });
  npm('ci');
  npm('install', '--save-exact', `better-sqlite3@${SQLITE}`);
  const sqlite = path.join(backend, 'node_modules/better-sqlite3');
  fs.rmSync(path.join(sqlite, 'deps'), { recursive: true, force: true });
  fs.rmSync(path.join(sqlite, 'src'), { recursive: true, force: true });
  for (const f of fs.readdirSync(path.join(sqlite, 'prebuilds'))) if (f !== `${platform}-${arch}.node`) fs.rmSync(path.join(sqlite, 'prebuilds', f));
  fs.rmSync(path.join(backend, 'node_modules/.bin'), { recursive: true, force: true });

  const name = `ffmpeg-${platform}-${arch}`;
  const cache = path.join(root, 'dist', `${name}.gz`);
  if (!fs.existsSync(cache)) execFileSync('curl', ['-fsSL', '-o', cache, `${FFMPEG}${name}.gz`]);
  const gz = fs.readFileSync(cache);
  if (crypto.createHash('sha256').update(gz).digest('hex') !== FFMPEG_SHA256[name]) { fs.rmSync(cache); throw new Error(`${name}: the download isn’t the expected file`); }
  fs.writeFileSync(path.join(out, 'bin/ffmpeg'), zlib.gunzipSync(gz), { mode: 0o755 });
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await stage(process.argv[2] || process.platform, process.argv[3] || process.arch));
