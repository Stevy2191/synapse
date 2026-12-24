// Synapse for the Mac (test build). Either runs a whole Synapse on this Mac (local.js) or opens the person's
// own server, and records both sides of a call: microphone + the computer's sound, no screen-sharing window.
import { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, net, protocol, session, shell, systemPreferences } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanAddress, mayUse, originOf, signInCode } from './lib.js';
import { localSession, startLocal, stopLocal } from './local.js';

const DIR = import.meta.dirname;
const PAGES = path.join(DIR, 'pages');
const mac = process.platform === 'darwin';
if (process.env.SYNAPSE_USER_DATA) app.setPath('userData', process.env.SYNAPSE_USER_DATA); // tests

const configFile = path.join(app.getPath('userData'), 'config.json');
const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch { return {}; } };
const local = readConfig().mode === 'local';
let server = local ? null : cleanAddress(readConfig().server); // local: known once it has started
app.userAgentFallback = `${app.userAgentFallback} SynapseApp/${app.getVersion()}`; // the sign-in page looks for this

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
// Recording is only allowed on https pages. The person chose this server, so plain http at home counts too.
if (server?.startsWith('http://')) app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', server);

let mainWindow = null;
let testWindow = null;
let setupWindow = null;
let tray = null;
let quitting = false;

const webPreferences = { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false };

/** Closing a window only hides it, so a recording carries on. Quit from the menu bar ends the app. */
function hideOnClose(win) {
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  // Synapse asks to stay open while it records; Electron would otherwise ignore Quit without a word.
  win.webContents.on('will-prevent-unload', e => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Keep recording', 'Quit anyway'], defaultId: 0, cancelId: 0,
      message: 'A recording is still running', detail: 'Stop the recording first so nothing is lost.',
    });
    if (choice === 1) e.preventDefault(); else quitting = false;
  });
}

const openOutside = url => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); };

function show(win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function openSynapse() {
  if (!server) return local ? undefined : openSetup(); // local: opens by itself when ready
  if (mainWindow) return show(mainWindow);
  mainWindow = new BrowserWindow({ width: 1320, height: 860, minWidth: 420, minHeight: 400, title: 'Synapse', backgroundColor: '#0f0f14', webPreferences: { ...webPreferences, preload: path.join(DIR, 'synapse-preload.cjs') } });
  hideOnClose(mainWindow);
  const wc = mainWindow.webContents;
  wc.on('will-navigate', (e, url) => { if (originOf(url) !== server) { e.preventDefault(); openOutside(url); } });
  wc.setWindowOpenHandler(({ url }) => {
    // Blank windows are Synapse's own sign-in pop-ups (OneDrive, Google Drive).
    if (originOf(url) === server && new URL(url).pathname === '/desktop-signin') { openOutside(url); return { action: 'deny' }; }
    if (!url || url === 'about:blank' || originOf(url) === server) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences } };
    openOutside(url);
    return { action: 'deny' };
  });
  if (local) keepSignedIn(wc);
  wc.on('did-fail-load', (e, code, text, url, isMain) => { if (isMain && code !== -3) openSetup(`Couldn’t open ${server} (${text}).`); });
  if (local) signInLocal(wc).catch(err => openSetup(err.message)); else mainWindow.loadURL(server);
}

/** This Mac's own Synapse has one person and no password screen: put a fresh session in the page, then open it. */
/** loadURL fails when the page itself was just going somewhere else; then simply go again. */
async function load(wc, url) {
  for (let i = 1; ; i++) {
    try { return await wc.loadURL(url); } catch (err) {
      if (i >= 5) throw err;
      await new Promise(resolve => setTimeout(resolve, 200 * i));
    }
  }
}
let signingIn = null;
function signInLocal(wc) {
  signingIn ||= signInOnce(wc).finally(() => { signingIn = null; });
  return signingIn;
}
async function signInOnce(wc) {
  const s = await localSession();
  await load(wc, `${server}/api/health`); // same address, but the app isn't running yet
  await wc.executeJavaScript(`{
    let d = {}; try { d = JSON.parse(localStorage.getItem('synapse-store')) || {}; } catch {}
    d.state = { ...d.state, token: ${JSON.stringify(s.token)}, user: ${JSON.stringify(s.user)} };
    localStorage.setItem('synapse-store', JSON.stringify({ version: 0, ...d }));
  }`);
  await load(wc, server);
}
/** Sessions last a week; when one ends (or "Log out" is used) the sign-in page would ask for a password nobody has. */
function keepSignedIn(wc) {
  let recent = []; // if signing in never sticks, stop instead of reloading for ever
  const check = (e, url) => {
    if (originOf(url) !== server || new URL(url).pathname !== '/login' || signingIn) return;
    recent = recent.filter(t => Date.now() - t < 60_000);
    if (recent.push(Date.now()) > 5) return;
    setTimeout(() => signInLocal(wc).catch(err => console.error(err)), 300); // let the page finish going there
  };
  wc.on('did-navigate', check);
  wc.on('did-navigate-in-page', check);
}

// Back from the browser after signing in there: synapse://signin?code=…
let waitingCode = null;
function browserSignIn(url) {
  const code = signInCode(url);
  if (!code || local) return;
  if (!app.isReady() || !server) { waitingCode = code; return; }
  openSynapse();
  mainWindow.loadURL(`${server}/login?desktop_code=${encodeURIComponent(code)}`);
}
app.on('open-url', (e, url) => { e.preventDefault(); browserSignIn(url); });

function smallWindow(page, opts, params = '') {
  const win = new BrowserWindow({ width: 560, height: 640, title: 'Synapse', backgroundColor: '#0f0f14', ...opts, webPreferences: { ...webPreferences, preload: path.join(DIR, 'preload.cjs') } });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL(`app://synapse/${page}${params}`);
  return win;
}

function openSetup(problem = '') {
  if (setupWindow) setupWindow.destroy();
  setupWindow = smallWindow('setup.html', { height: 560, resizable: false }, `?${new URLSearchParams({ server: readConfig().server || '', problem })}`);
  setupWindow.on('closed', () => { setupWindow = null; });
}

let hiddenSince = 0;
let hiddenMs = 0; // how long the test window has been closed (hidden), for its report
function openTest() {
  if (testWindow) return show(testWindow);
  testWindow = smallWindow('test.html', { height: 720 });
  hideOnClose(testWindow);
  testWindow.on('hide', () => { hiddenSince ||= Date.now(); });
  testWindow.on('show', () => { if (hiddenSince) hiddenMs += Date.now() - hiddenSince; hiddenSince = 0; });
}

function menus() {
  const items = [
    { label: 'Open Synapse', click: openSynapse },
    { label: 'Test call recording…', click: openTest },
    { label: 'Where my notes are…', click: () => openSetup() },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Synapse', submenu: [{ role: 'about' }, { type: 'separator' }, ...items.slice(1), { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]));
  const icon = nativeImage.createFromPath(path.join(DIR, 'build', 'trayTemplate.png'));
  tray = new Tray(icon);
  tray.setToolTip('Synapse');
  tray.setContextMenu(Menu.buildFromTemplate([...items, { type: 'separator' }, { label: `Version ${app.getVersion()}`, enabled: false }, { label: 'Quit Synapse', click: () => app.quit() }]));
}

function permissions() {
  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((wc, permission, origin) => mayUse(permission, origin, server));
  ses.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    const origin = details.securityOrigin || details.requestingUrl || '';
    if (!mayUse(permission, origin, server)) return callback(false);
    // macOS asks the person once; after that this answers straight away.
    if (mac && permission === 'media' && details.mediaTypes?.includes('audio')) return callback(await systemPreferences.askForMediaAccess('microphone'));
    callback(true);
  });
  // "Record a call": no sharing window. Synapse only uses the sound, but a request must include a picture,
  // so it gets its own window's (never the screen, which would need screen-recording access).
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const frame = request.frame;
    if (!frame || frame !== frame.top || !mayUse('display-capture', request.securityOrigin, server)) return callback(null);
    callback({ video: frame, ...(request.audioRequested ? { audio: 'loopback' } : {}) });
  });
}

function saveAndRestart(changes) {
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({ ...readConfig(), ...changes }));
  app.relaunch(); // the address is needed before the browser engine starts
  app.quit();
}

function ipc() {
  const own = e => originOf(e.senderFrame?.url || '') === 'app://synapse';
  ipcMain.handle('save-address', async (e, input) => {
    if (!own(e)) return { error: 'Not allowed' };
    const address = cleanAddress(input);
    if (!address) return { error: 'That doesn’t look like a web address.' };
    try {
      const res = await net.fetch(`${address}/api/config`, { signal: AbortSignal.timeout(10_000) });
      const body = await res.json();
      if (!res.ok || !body || typeof body !== 'object' || !('build' in body)) throw new Error('not Synapse');
    } catch (err) {
      return { error: `Synapse didn’t answer at ${address} (${err.message}).` };
    }
    saveAndRestart({ mode: 'server', server: address });
    return { ok: true };
  });
  ipcMain.handle('use-local', e => { if (own(e)) saveAndRestart({ mode: 'local' }); });
  // prompt() in Synapse (synapse-preload.cjs): the page waits until event.returnValue is set.
  ipcMain.on('prompt', (e, message, value) => {
    if (!mainWindow || e.sender !== mainWindow.webContents || originOf(e.senderFrame?.url || '') !== server) { e.returnValue = null; return; }
    const win = smallWindow('prompt.html', { width: 460, height: 210, resizable: false, minimizable: false, parent: mainWindow, modal: true, title: '' },
      `?${new URLSearchParams({ message: String(message).slice(0, 500), value: String(value).slice(0, 5000) })}`);
    let answer = null;
    const got = (ev, v) => { if (ev.sender !== win.webContents) return; answer = typeof v === 'string' ? v : null; win.close(); };
    ipcMain.on('prompt-answer', got);
    win.once('closed', () => { ipcMain.off('prompt-answer', got); e.returnValue = answer; });
  });
  ipcMain.handle('info', e => own(e) ? {
    version: app.getVersion(), electron: process.versions.electron, system: mac ? `macOS ${process.getSystemVersion()}` : os.version(), arch: process.arch,
    hiddenMs: hiddenMs + (hiddenSince ? Date.now() - hiddenSince : 0),
    microphone: mac ? systemPreferences.getMediaAccessStatus('microphone') : 'n/a',
    screen: mac ? systemPreferences.getMediaAccessStatus('screen') : 'n/a',
  } : null);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', openSynapse);
  app.on('activate', openSynapse);
  app.on('before-quit', () => { quitting = true; });
  // Let this Mac's own Synapse close its database properly before the app goes away.
  let stopped = false;
  app.on('will-quit', e => { if (local && !stopped) { e.preventDefault(); stopLocal().finally(() => { stopped = true; app.quit(); }); } });
  app.on('window-all-closed', () => { /* stays in the menu bar */ });
  app.whenReady().then(() => {
    protocol.handle('app', req => {
      const name = path.basename(new URL(req.url).pathname);
      return fs.existsSync(path.join(PAGES, name)) ? net.fetch(pathToFileURL(path.join(PAGES, name)).toString()) : new Response('Not found', { status: 404 });
    });
    permissions(); ipc(); menus();
    if (local) {
      startLocal({ dir: path.join(app.getPath('userData'), 'Synapse'), onRestart: () => { if (mainWindow) signInLocal(mainWindow.webContents).catch(err => openSetup(err.message)); } })
        .then(address => { server = address; openSynapse(); })
        .catch(err => openSetup(`Synapse couldn’t start on this Mac (${err.message}).`));
    } else openSynapse();
    if (waitingCode && server) browserSignIn(`synapse://signin?code=${waitingCode}`);
  });
}
