// VaultCast desktop app — Made by ToadFx
// Runs the VaultCast server inside the app, opens the dashboard in its own window,
// and keeps running in the system tray while you stream.
import { app, BrowserWindow, Tray, Menu, shell, clipboard, nativeImage, dialog, Notification } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import updaterPkg from 'electron-updater';
const { autoUpdater } = updaterPkg;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const ICON = path.join(ROOT, 'build', 'icon.png');

// "Try it as a new user": restart with a blank, throwaway setup in a temp folder. The real setup isn't touched.
const FRESH = process.argv.includes('--fresh-profile');
const FRESH_ROOT = path.join(os.tmpdir(), 'vaultcast-fresh');
if (FRESH) {
  const dir = path.join(FRESH_ROOT, String(Date.now()));
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  process.env.VAULTCAST_FRESH = '1';
} else {
  try { fs.rmSync(FRESH_ROOT, { recursive: true, force: true }); } catch {}   // tidy away old test copies
}
function relaunch(fresh) {
  const args = process.argv.slice(1).filter(a => a !== '--fresh-profile' && a !== '--hidden');
  if (fresh) args.push('--fresh-profile');
  quitting = true;
  app.relaunch({ args });
  app.exit(0);
}

// Only one VaultCast at a time (a second launch just shows the first window)
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// Settings, logins and custom sounds live in the user's folder, not the install folder
process.env.VAULTCAST_DATA = app.getPath('userData');

let win = null, tray = null, base = null, quitting = false, bridge = null, updateReady = null;

function isLocal(url) { try { const u = new URL(url); return u.origin === base; } catch { return false; } }

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 940, minWidth: 980, minHeight: 640,
    title: FRESH ? 'VaultCast (new-user test)' : 'VaultCast', icon: ICON, backgroundColor: '#0b0b0d', show: false, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.loadURL(`${base}/dashboard.html`);
  win.once('ready-to-show', () => win.show());

  // Local pages (alert gallery, widgets) open in an app window; everything else opens in your browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Logins open in your normal browser: Google blocks sign-in inside embedded app windows,
    // and your browser is usually already signed in to Twitch/YouTube/Kick.
    if (isLocal(url) && new URL(url).pathname.startsWith('/auth/')) { shell.openExternal(url); return { action: 'deny' }; }
    if (isLocal(url)) return { action: 'allow', overrideBrowserWindowOptions: { icon: ICON, autoHideMenuBar: true, backgroundColor: '#0b0b0d' } };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Closing the window keeps VaultCast running in the tray (your OBS overlays keep working)
  win.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!app._toldAboutTray && Notification.isSupported()) {
      new Notification({ title: 'VaultCast is still running', body: 'Your overlays keep working. Right-click the tray icon to quit.', icon: ICON }).show();
      app._toldAboutTray = true;
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function buildTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 });
  tray = new Tray(img);
  tray.setToolTip('VaultCast — Made by ToadFx');
  const copy = (label, url) => ({ label, click: () => clipboard.writeText(url) });
  const login = app.getLoginItemSettings();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open VaultCast', click: showWindow },
    { type: 'separator' },
    copy('Copy chat overlay link', `${base}/overlay.html`),
    copy('Copy alert box link', `${base}/widgets/alerts.html`),
    copy('Copy goal bar link', `${base}/widgets/goal.html`),
    copy('Copy pinned message link', `${base}/widgets/pinned.html`),
    { type: 'separator' },
    { label: 'Start with my computer', type: 'checkbox', checked: login.openAtLogin,
      click: item => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }) },
    { label: 'Open my VaultCast folder', click: () => shell.openPath(process.env.VAULTCAST_DATA) },
    { type: 'separator' },
    ...(updateReady ? [{ label: `Restart to update (v${updateReady})`, click: installUpdate }, { type: 'separator' }] : []),
    { label: 'Quit VaultCast', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
}

// ── Self-updating ──
// Checks GitHub Releases when VaultCast opens (and every few hours), downloads a newer version
// in the background, and installs it when you quit or reopen. Windows + Linux: Mac needs a signed app.
function installUpdate() { ulog('restarting to install'); quitting = true; autoUpdater.quitAndInstall(true, true); }
// Everything the updater does is written to <VaultCast folder>/logs/update.log
function ulog(msg) {
  try {
    const dir = path.join(app.getPath('userData'), 'logs'); fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'update.log'), `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
  console.log('[update] ' + msg);
}
function setupUpdates() {
  bridge?.setUpdate({ current: app.getVersion(), status: app.isPackaged ? 'idle' : 'dev' });
  if (!app.isPackaged) { if (bridge) bridge.onCheck = () => bridge.setUpdate({ status: 'dev' }); return; }
  if (process.platform === 'darwin') { bridge?.setUpdate({ status: 'mac' }); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // An update found right after opening installs straight away (you're not live yet).
  // One found later (while you might be streaming) waits for you: tray, banner, or next launch.
  let atStartup = !FRESH;          // the new-user test never installs an update by itself
  setTimeout(() => { atStartup = false; }, 120_000);
  autoUpdater.on('checking-for-update', () => { ulog('checking GitHub'); bridge?.setUpdate({ status: 'checking' }); });
  autoUpdater.on('update-not-available', i => { ulog(`up to date (latest ${i?.version})`); bridge?.setUpdate({ status: 'latest', latest: i?.version }); });
  autoUpdater.on('update-available', info => {
    ulog(`found ${info.version}, downloading`);
    bridge?.setUpdate({ status: 'downloading', version: info.version, downloading: 0, installing: atStartup });
  });
  autoUpdater.on('download-progress', p => bridge?.setUpdate({ downloading: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', info => {
    ulog(`downloaded ${info.version}${atStartup ? ', installing now' : ', waiting for restart'}`);
    updateReady = info.version;
    if (atStartup) {
      bridge?.setUpdate({ status: 'installing', version: info.version, installing: true, downloading: 100 });
      setTimeout(installUpdate, 1500);          // installs quietly, then VaultCast reopens itself
      return;
    }
    bridge?.setUpdate({ status: 'ready', version: info.version, ready: true });
    buildTray();
    if (Notification.isSupported()) new Notification({ title: `VaultCast ${info.version} is ready`,
      body: 'It installs the next time you open VaultCast. Or right-click the tray icon → Restart to update.', icon: ICON }).show();
  });
  autoUpdater.on('error', e => { ulog('error: ' + (e?.stack || e?.message || e)); bridge?.setUpdate({ status: 'error', error: String(e?.message || e).slice(0, 200), installing: false }); });
  const check = () => autoUpdater.checkForUpdates().catch(e => ulog('check failed: ' + e.message));
  if (bridge) bridge.onCheck = () => { atStartup = true; setTimeout(() => { atStartup = false; }, 120_000); check(); };
  ulog(`VaultCast ${app.getVersion()} started`);
  check(); setInterval(check, 4 * 60 * 60 * 1000);
}

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {});   // stay alive in the tray

app.whenReady().then(async () => {
  try {
    const server = await import(pathToFileURL(path.join(ROOT, 'server.js')).href);
    const { port } = await server.ready;
    base = `http://localhost:${port}`;
    bridge = server.appBridge;
    if (bridge) { bridge.onInstall = installUpdate; bridge.onFresh = relaunch; }
  } catch (e) {
    dialog.showErrorBox('VaultCast could not start',
      e?.code === 'EADDRINUSE'
        ? 'Another program is using VaultCast\'s port (3000). Close it, or change "port" in config.json in your VaultCast folder.'
        : String(e?.stack || e));
    app.exit(1);
    return;
  }
  buildTray();
  if (!process.argv.includes('--hidden')) createWindow();
  setupUpdates();
});
