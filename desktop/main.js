// Synapse for the Mac (test build). Opens the person's own Synapse server in a window and lets it record
// both sides of a call: the microphone + the computer's sound, without the screen-sharing window.
import { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, net, protocol, session, shell, systemPreferences } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanAddress, mayUse, originOf } from './lib.js';

const DIR = import.meta.dirname;
const PAGES = path.join(DIR, 'pages');
const mac = process.platform === 'darwin';
if (process.env.SYNAPSE_USER_DATA) app.setPath('userData', process.env.SYNAPSE_USER_DATA); // tests

const configFile = path.join(app.getPath('userData'), 'config.json');
const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch { return {}; } };
const server = cleanAddress(readConfig().server);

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
  if (!server) return openSetup();
  if (mainWindow) return show(mainWindow);
  mainWindow = new BrowserWindow({ width: 1320, height: 860, minWidth: 420, minHeight: 400, title: 'Synapse', backgroundColor: '#0f0f14', webPreferences });
  hideOnClose(mainWindow);
  const wc = mainWindow.webContents;
  wc.on('will-navigate', (e, url) => { if (originOf(url) !== server) { e.preventDefault(); openOutside(url); } });
  wc.setWindowOpenHandler(({ url }) => {
    // Blank windows are Synapse's own sign-in pop-ups (OneDrive, Google Drive).
    if (!url || url === 'about:blank' || originOf(url) === server) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences } };
    openOutside(url);
    return { action: 'deny' };
  });
  wc.on('did-fail-load', (e, code, text, url, isMain) => { if (isMain && code !== -3) openSetup(`Couldn’t open ${server} (${text}).`); });
  mainWindow.loadURL(server);
}

function smallWindow(page, opts, params = '') {
  const win = new BrowserWindow({ width: 560, height: 640, title: 'Synapse', backgroundColor: '#0f0f14', ...opts, webPreferences: { ...webPreferences, preload: path.join(DIR, 'preload.cjs') } });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL(`app://synapse/${page}${params}`);
  return win;
}

function openSetup(problem = '') {
  if (setupWindow) setupWindow.destroy();
  setupWindow = smallWindow('setup.html', { height: 420, resizable: false }, `?${new URLSearchParams({ server: server || '', problem })}`);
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
    { label: 'Change Synapse address…', click: () => openSetup() },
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
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify({ ...readConfig(), server: address }));
    quitting = true;
    app.relaunch(); // the address is needed before the browser engine starts
    app.quit();
    return { ok: true };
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
  app.on('window-all-closed', () => { /* stays in the menu bar */ });
  app.whenReady().then(() => {
    protocol.handle('app', req => {
      const name = path.basename(new URL(req.url).pathname);
      return fs.existsSync(path.join(PAGES, name)) ? net.fetch(pathToFileURL(path.join(PAGES, name)).toString()) : new Response('Not found', { status: 404 });
    });
    permissions(); ipc(); menus(); openSynapse();
  });
}
