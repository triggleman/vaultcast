// X (Twitter) live chat · VaultCast+
//
// X has no public chat API for regular apps yet (its Livestream API needs X's approval), so VaultCast
// opens your live broadcast in a hidden window inside the app, signed in with your own X account, and
// reads chat messages as they appear. You sign in once (Connections → X → Sign in to X); X keeps you
// signed in. VaultCast never sees your password.
//
// If X changes its website, this may need an update: "Save chat snapshot" writes what the chat looks
// like to a file in your data folder, so it can be fixed quickly.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from '../config.js';
import { plus } from '../plus.js';

const PARTITION = 'persist:vaultcast-x';
const CHECK_LIVE = 60;        // seconds between "are you live?" checks
const PRELOAD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'x-preload.cjs');
// Look like the normal Chrome that VaultCast is built on (same version), not "Electron": X turns odd-looking browsers away
const OS = { win32: 'Windows NT 10.0; Win64; x64', darwin: 'Macintosh; Intel Mac OS X 10_15_7', linux: 'X11; Linux x86_64' }[process.platform] || 'Windows NT 10.0; Win64; x64';
const UA = `Mozilla/5.0 (${OS}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${(process.versions.chrome || '131.0.0.0').split('.')[0]}.0.0.0 Safari/537.36`;
async function xSession(e) {
  const ses = e.session.fromPartition(PARTITION);
  ses.setUserAgent(UA);
  return ses;
}

async function electron() {
  try { const e = await import('electron'); return typeof e.BrowserWindow === 'function' ? e : (e.default?.BrowserWindow ? e.default : null); }
  catch { return null; }
}

// Opens a normal window to sign in to X. Returns { closed }: a promise for when the window closes.
export async function openXLogin() {
  const e = await electron();
  if (!e) throw new Error('Signing in to X needs the VaultCast desktop app.');
  await xSession(e);
  const closed = new Promise(resolve => {
    const w = new e.BrowserWindow({ width: 520, height: 760, title: 'Sign in to X · VaultCast', autoHideMenuBar: true,
      webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, preload: PRELOAD } });
    w.webContents.setUserAgent(UA);
    w.loadURL('https://x.com/i/flow/login');
    // Close by itself once signed in (X sends you to /home)
    w.webContents.on('did-navigate', (_, url) => { if (/x\.com\/home/.test(url)) setTimeout(() => !w.isDestroyed() && w.close(), 800); });
    w.on('closed', resolve);
  });
  return { closed };
}

// Runs inside the X page. Watches for new chat rows and queues them for VaultCast.
const READER = `(() => {
  if (window.__vc) return 'ok';
  const queue = [], seen = new WeakSet(), recent = [];
  const clean = s => (s || '').replace(/\\s+/g, ' ').trim();
  const isTime = s => /^(\\d+[smhd]|now|\\d{1,2}:\\d{2}( ?[ap]m)?)$/i.test(s);
  // A chat row: has a profile picture and a short bit of text, and isn't a whole post or the page itself
  function parse(el) {
    const img = el.querySelector && el.querySelector('img[src*="profile_images"], img[src*="default_profile"]');
    if (!img) return null;
    const text = clean(el.innerText);
    if (!text || text.length > 600 || el.querySelectorAll('img[src*="profile_images"]').length > 1) return null;
    const parts = el.innerText.split('\\n').map(clean).filter(Boolean).filter(p => !isTime(p));
    if (parts.length < 2) return null;
    let name = parts[0], i = 1, login = '';
    const both = name.match(/^(.*?)\\s+@([A-Za-z0-9_]{1,15})$/);
    if (both) { name = both[1]; login = both[2]; }
    if (parts[1] && parts[1].startsWith('@')) { login = parts[1].slice(1); i = 2; }
    const msg = parts.slice(i).join(' ');
    if (!msg || /^(joined|has joined|followed you)$/i.test(msg)) return null;
    return { name, login, text: msg, avatar: img.src };
  }
  function scan(node) {
    if (node.nodeType !== 1) return;
    const rows = [node, ...node.querySelectorAll('div,li,article')].filter(n => !seen.has(n));
    for (const r of rows) {
      const m = parse(r); if (!m) continue;
      // Mark this row and everything inside it as done, so nested elements aren't read twice
      seen.add(r); r.querySelectorAll('*').forEach(c => seen.add(c));
      let p = r.parentElement; while (p) { seen.add(p); p = p.parentElement; }
      const key = m.name + '|' + m.text;
      if (recent.includes(key)) continue;
      recent.push(key); if (recent.length > 300) recent.shift();
      queue.push(m);
    }
  }
  const root = document.querySelector('[aria-label*="hat" i], [role="log"]') || document.body;
  // Rows already on screen when we start are history: remember them but don't send them
  [root, ...root.querySelectorAll('div,li,article')].forEach(n => seen.add(n));
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) scan(n); })
    .observe(document.body, { childList: true, subtree: true });
  window.__vc = { take: () => queue.splice(0) };
  return 'started';
})()`;

const SNAPSHOT = `(() => {
  const root = document.querySelector('[aria-label*="hat" i], [role="log"]') || document.body;
  const copy = root.cloneNode(true);
  copy.querySelectorAll('script,style,noscript,svg path').forEach(n => n.remove());
  return { url: location.href, html: copy.outerHTML.slice(0, 1500000) };
})()`;

export default function x(hub, cfg) {
  let win = null, stopped = false, timer = null, pollT = null, owner = (cfg.handle || '').replace(/^@/, '').toLowerCase();

  const set = (s, d) => hub.setStatus('x', s, d);

  async function open(url) {
    const e = await electron();
    if (!win || win.isDestroyed()) {
      await xSession(e);
      win = new e.BrowserWindow({ show: false, width: 1280, height: 900,
        webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: PRELOAD } });
      win.webContents.setUserAgent(UA);
      win.webContents.setAudioMuted(true);
    }
    await win.loadURL(url);
    await new Promise(r => setTimeout(r, 4000));       // X builds the page after it loads
    return win.webContents.getURL();
  }

  const signedOut = url => /\/(login|i\/flow\/login|i\/flow\/signup)/.test(url) || url === 'https://x.com/' || url === 'https://x.com';

  // Finds the live broadcast: the link you pasted, or the LIVE badge on your profile
  async function findBroadcast() {
    if (cfg.url && /x\.com|twitter\.com/.test(cfg.url)) return cfg.url;
    if (!owner) return null;
    const at = await open(`https://x.com/${owner}`);
    if (signedOut(at)) return 'signin';
    const link = await win.webContents.executeJavaScript(
      `(document.querySelector('a[href*="/i/broadcasts/"]') || {}).href || ''`).catch(() => '');
    return link || null;
  }

  async function check() {
    if (stopped) return;
    clearTimeout(timer);
    try {
      if (!(await electron())) return set('disabled', 'X chat needs the VaultCast desktop app');
      if (!plus.has('x')) return set('disabled', 'X live chat is part of VaultCast+');
      const url = await findBroadcast();
      if (url === 'signin') return set('disabled', 'sign in to X above');
      if (!url) { set('offline', `not live on X · checking every ${CHECK_LIVE}s`); timer = setTimeout(check, CHECK_LIVE * 1000); return; }
      const at = await open(url);
      if (signedOut(at)) return set('disabled', 'sign in to X above');
      await win.webContents.executeJavaScript(READER);
      set('connected', 'reading your X live chat');
      startPolling();
    } catch (e) {
      set('error', e.message);
      timer = setTimeout(check, CHECK_LIVE * 1000);
    }
  }

  function startPolling() {
    clearInterval(pollT);
    let quiet = 0;
    pollT = setInterval(async () => {
      if (stopped || !win || win.isDestroyed()) return;
      let msgs;
      try { msgs = await win.webContents.executeJavaScript('window.__vc ? window.__vc.take() : null'); }
      catch { msgs = null; }
      if (msgs === null) {                      // page reloaded or navigated away: start over
        clearInterval(pollT); return check();
      }
      for (const m of msgs) {
        const login = (m.login || m.name || '').toLowerCase();
        hub.push({ platform: 'x', text: m.text, user: { name: m.name, login, avatar: m.avatar,
          roles: { owner: !!owner && login === owner } } });
      }
      // Once a minute, check the page doesn't say the broadcast ended (then wait for the next one)
      if (++quiet >= 60) {
        quiet = 0;
        const ended = await win.webContents.executeJavaScript(
          `/broadcast (has )?ended|this broadcast is over|live video has ended/i.test(document.body.innerText)`).catch(() => false);
        if (ended) { clearInterval(pollT); set('offline', 'your X live ended · checking for the next one'); timer = setTimeout(check, CHECK_LIVE * 1000); }
      }
    }, 1000);
  }

  return {
    async start() { set('connecting', 'opening X'); check(); },
    async stop() { stopped = true; clearTimeout(timer); clearInterval(pollT); if (win && !win.isDestroyed()) win.destroy(); },
    async snapshot() {
      if (!win || win.isDestroyed()) throw new Error('X chat isn\'t open right now. Go live on X first.');
      const s = await win.webContents.executeJavaScript(SNAPSHOT);
      const file = path.join(DATA_DIR, 'x-chat-snapshot.html');
      fs.writeFileSync(file, `<!-- ${s.url} · ${new Date().toISOString()} -->\n${s.html}`);
      return file;
    }
  };
}
