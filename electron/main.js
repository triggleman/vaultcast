// VaultCast desktop app — Made by ToadFx
// Runs the VaultCast server inside the app, opens the dashboard in its own window,
// and keeps running in the system tray while you stream.
import { app, BrowserWindow, Tray, Menu, shell, clipboard, nativeImage, dialog, Notification } from 'electron';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const ICON = path.join(ROOT, 'build', 'icon.png');

// Only one VaultCast at a time (a second launch just shows the first window)
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// Settings, logins and custom sounds live in the user's folder, not the install folder
process.env.VAULTCAST_DATA = app.getPath('userData');

let win = null, tray = null, base = null, quitting = false;

function isLocal(url) { try { const u = new URL(url); return u.origin === base; } catch { return false; } }

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 940, minWidth: 980, minHeight: 640,
    title: 'VaultCast', icon: ICON, backgroundColor: '#0b0b0d', show: false, autoHideMenuBar: true,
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
    { label: 'Quit VaultCast', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
}

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {});   // stay alive in the tray

app.whenReady().then(async () => {
  try {
    const server = await import(pathToFileURL(path.join(ROOT, 'server.js')).href);
    const { port } = await server.ready;
    base = `http://localhost:${port}`;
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
});
