// Builds Synapse.app for Apple-chip Macs, signed with OUR OWN certificate, and zips it.
//   SYNAPSE_SIGN_PEM   file with the private key + certificate (keep it safe and out of git)
//   RCODESIGN          path to rcodesign (default: on PATH) - signs Mac apps on any computer
//   node scripts/build-mac.mjs [version]
// Every version must be signed with the same certificate: macOS remembers microphone / call-audio
// permission for "this bundle id + this certificate", so another one makes it ask again.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stage } from './stage.mjs';
import { packager } from '@electron/packager';
import { flipFuses, FuseV1Options, FuseVersion } from '@electron/fuses';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = process.argv[2] || pkg.version;
const id = 'io.github.stevy2191.synapse';
const pem = process.env.SYNAPSE_SIGN_PEM;
if (!pem || !fs.existsSync(pem)) throw new Error('Set SYNAPSE_SIGN_PEM to the signing certificate file');
const rcodesign = process.env.RCODESIGN || 'rcodesign';
const out = path.join(root, 'dist');

const staged = await stage('darwin', 'arm64');
const [dir] = await packager({
  extraResource: ['backend', 'frontend', 'bin'].map(d => path.join(staged, d)),
  protocols: [{ name: 'Synapse', schemes: ['synapse'] }],
  dir: root, out, overwrite: true, platform: 'darwin', arch: 'arm64', name: 'Synapse', asar: true, prune: true,
  appVersion: version, buildVersion: version, appBundleId: id, appCategoryType: 'public.app-category.productivity',
  icon: path.join(root, 'build/icon.icns'),
  ignore: [/^\/(node_modules|dist|scripts|test|desktop-server\.mjs)($|\/)/, /^\/\.gitignore$/, /^\/README\.md$/, /^\/build\/icon\.icns$/],
  extendInfo: {
    LSMinimumSystemVersion: '14.2',
    NSMicrophoneUsageDescription: 'Synapse records your voice when you record a meeting.',
    NSAudioCaptureUsageDescription: 'Synapse records the other people in a call when you record a meeting.',
  },
});
const appPath = path.join(dir, 'Synapse.app');

// The app has microphone access, so other programs mustn't be able to run their own code through it.
await flipFuses(appPath, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
});

// The rule macOS stores: identifier "<id>" and certificate leaf = H"<sha1 of our certificate>"
const sha1 = crypto.createHash('sha1').update(new crypto.X509Certificate(fs.readFileSync(pem)).raw).digest();
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const data = b => Buffer.concat([u32(b.length), b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
const expr = Buffer.concat([u32(1), u32(6), u32(2), data(Buffer.from(id)), u32(4), u32(0), data(sha1)]); // and(ident, leaf hash)
const reqFile = path.join(out, 'requirement.bin');
fs.writeFileSync(reqFile, Buffer.concat([u32(0xfade0c00), u32(expr.length + 8), expr]));

execFileSync(rcodesign, ['sign', '--pem-file', pem, '--timestamp-url', 'none', '--code-requirements-file', reqFile, appPath], { stdio: 'inherit' });

const zip = path.join(out, `Synapse-${version}-mac-arm64.zip`);
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-qry', zip, 'Synapse.app'], { cwd: dir }); // -y keeps the links inside the app
console.log(zip);
