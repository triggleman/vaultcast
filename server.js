import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import { Hub } from './src/hub.js';
import { loadConfig, saveConfig, ROOT, DATA_DIR, IS_APP, BUILTIN_AUTH_SERVER } from './src/config.js';
import { AddonManager } from './src/addons.js';
import { AccountManager, PROVIDERS } from './src/accounts/index.js';
import { Moderation } from './src/moderation.js';
import { startViewerPolling } from './src/viewers.js';
import { importCommands } from './src/importers.js';
import { NowPlaying } from './src/nowplaying.js';
import { AlertBoxes, MAX_MEDIA } from './src/alertboxes.js';
import { findChannel } from './src/ytlookup.js';
import { TTS_DIR } from './src/tts.js';
import { startUsagePing } from './src/usage.js';
import { plus } from './src/plus.js';
import { Obs } from './src/obs.js';
import { Clips } from './src/clips.js';
import { zipToTarGz } from './src/ziptotar.js';
import { FileStore } from './src/accounts/store.js';
import twitch from './src/connectors/twitch.js';
import youtube from './src/connectors/youtube.js';
import kick from './src/connectors/kick.js';
import tiktok from './src/connectors/tiktok.js';
import rumble from './src/connectors/rumble.js';
import x, { openXLogin } from './src/connectors/x.js';

const CONNECTORS = { twitch, youtube, kick, tiktok, rumble, x };
const USER = 'local';   // single-user for now; the public app will use each signed-in user's id

const config = loadConfig();
const hub = new Hub();
const accounts = new AccountManager({ store: new FileStore(), config, baseUrl: `http://localhost:${config.port}`,
  authServer: process.env.VAULTCAST_AUTH || config.authServer || BUILTIN_AUTH_SERVER });
accounts.checkBroker(true);
const addons = new AddonManager(hub, config);
addons.onSave = () => saveConfig(config);
const running = {};
const obs = new Obs();
const clips = new Clips({ hub, accounts, userId: USER, config, saveConfig, obs });

// Chat sending is available to add-ons through the hub
hub.sendChat = (platform, text) => accounts.send(USER, platform, text);

async function startConnector(name) {
  await running[name]?.stop?.();
  delete running[name];
  hub.setViewers(name, null);
  const pcfg = config.platforms[name];
  if (!pcfg?.enabled) return hub.setStatus(name, 'disabled');

  // Fill in channel names from logged-in accounts when they're left blank
  const acc = await accounts.get(USER, name);
  const effective = { ...pcfg };
  if (acc?.profile) {
    if (name === 'twitch' && !effective.channel) effective.channel = acc.profile.login;
    if (name === 'kick' && !effective.channel) effective.channel = acc.profile.channel || acc.profile.login;
    if (name === 'youtube' && !effective.handle && !effective.channelId) effective.channelId = acc.profile.channelId;
  }
  const missing = { twitch: !effective.channel, kick: !effective.channel && !effective.chatroomId,
    youtube: !effective.handle && !effective.channelId && !effective.liveId, tiktok: !effective.username, x: !effective.handle && !effective.url }[name];
  if (missing) return hub.setStatus(name, 'disabled', name === 'tiktok' ? 'type your TikTok username below' : name === 'x' ? 'type your X username below' : 'log in above, or type your channel below');
  running[name] = CONNECTORS[name](hub, effective, { accounts, userId: USER });
  running[name].start().catch(e => hub.setStatus(name, 'error', e.message));
}
// learned values (like Kick's chatroom id) flow back into the saved config
hub.on('config-learned', ({ platform, ...vals }) => { Object.assign(config.platforms[platform], vals); saveConfig(config); });
const startConnectors = () => Promise.all(Object.keys(CONNECTORS).map(startConnector));

accounts.onChange(async (userId, platform) => {
  // Logging in to a platform adds it to your platforms
  const pc = config.platforms[platform];
  if (pc && !pc.enabled && await accounts.get(USER, platform).catch(() => null)) { pc.enabled = true; saveConfig(config); }
  if (CONNECTORS[platform]) startConnector(platform);
  hub.broadcast('accounts', {});
});

// ---------- web server ----------
const app = express();
app.use((req, res, next) => {
  // Only this PC can reach the dashboard (it can post to your chats), unless allowLan is on
  const ip = req.socket.remoteAddress || '';
  if (config.allowLan || ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') return next();
  res.status(403).send('VaultCast only accepts connections from this computer (set "allowLan": true in config.json to change that).');
});
app.use(express.json({ limit: '1mb' }));
// Pages, scripts and styles are never cached, so OBS browser sources always run the current version
app.use((req, res, next) => {
  if (/\.(html|js|css)$/.test(req.path) || req.path === '/') res.set('Cache-Control', 'no-store');
  next();
});
app.use('/sounds/custom', express.static(IS_APP ? path.join(DATA_DIR, 'sounds') : path.join(ROOT, 'public', 'sounds', 'custom')));
const ALERTBOX_DIR = IS_APP ? path.join(DATA_DIR, 'alertboxes') : path.join(ROOT, 'data', 'alertboxes');
app.use('/alertboxes', express.static(ALERTBOX_DIR, { setHeaders: res => res.set('Cache-Control', 'no-store') }));
app.use('/tts', express.static(TTS_DIR, { setHeaders: res => res.set('Cache-Control', 'no-store') }));   // spoken chat (text to speech)
app.use(express.static(path.join(ROOT, 'public')));
app.get('/', (req, res) => res.redirect('/dashboard.html'));

// Lets the desktop app report updates to the dashboard (and the dashboard ask it to install one)
export const appBridge = { update: null, onInstall: null, onCheck: null,
  setUpdate(u) { this.update = { ...(this.update || {}), ...u }; hub.broadcast('app:update', this.update); } };
// Newest VaultCast on GitHub (cached 10 minutes), so the dashboard can say "update available"
let latestCache = { at: 0, data: null };
app.get('/api/app/latest', async (req, res) => {
  if (req.query.force || Date.now() - latestCache.at > 10 * 60_000) {
    try {
      const r = await fetch('https://api.github.com/repos/triggleman/vaultcast/releases/latest',
        { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VaultCast' }, signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (r.ok && j.tag_name) latestCache = { at: Date.now(), data: { latest: String(j.tag_name).replace(/^v/, ''), url: j.html_url, name: j.name, published: j.published_at } };
      else latestCache.at = Date.now() - 9 * 60_000;      // try again in a minute
    } catch { latestCache.at = Date.now() - 9 * 60_000; }
  }
  res.json({ current: APP_VERSION, ...(latestCache.data || {}) });
});
app.post('/api/app/check-update', (req, res) => {
  if (!appBridge.onCheck) return res.json({ ok: false, status: 'browser' });
  appBridge.onCheck(); res.json({ ok: true });
});
app.post('/api/app/install-update', (req, res) => {
  if (!appBridge.onInstall || !(appBridge.update?.ready || appBridge.update?.downloading >= 100)) return res.status(400).json({ ok: false });
  res.json({ ok: true }); setTimeout(() => appBridge.onInstall(), 300);
});
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
app.get('/api/state', async (req, res) => res.json({
  version: APP_VERSION, update: appBridge.update, viewers: hub.viewers,
  config: { ...config, apps: undefined },
  status: hub.status, stats: hub.stats, plus: plus.status(),
  accounts: (await accounts.checkBroker(), await accounts.summary(USER)),
  addons: addons.loaded.map(({ name, title, description, enabled, settings, error }) =>
    ({ name, title, description, enabled, settings, error }))
}));

// Find a YouTube channel by name, @handle or link (no login needed)
app.get('/api/youtube/find', async (req, res) => {
  try { res.json({ ok: true, results: await findChannel(String(req.query.q || '')) }); }
  catch (e) { res.json({ ok: false, error: "Couldn't reach YouTube. Check your internet and try again." }); }
});
// Use a channel found above: VaultCast reads its chat from now on
app.post('/api/youtube/use', async (req, res) => {
  const { channelId, handle, title, avatar } = req.body || {};
  if (!/^UC[\w-]{22}$/.test(channelId || '')) return res.status(400).json({ ok: false, error: 'Not a YouTube channel' });
  Object.assign(config.platforms.youtube, { enabled: true, channelId, liveId: '',
    handle: /^@[\w.\-·]+$/.test(handle || '') ? handle : '',
    title: String(title || '').slice(0, 100), avatar: /^https:\/\//.test(avatar || '') ? String(avatar).slice(0, 500) : '' });
  saveConfig(config);
  await startConnectors();
  res.json({ ok: true });
});
// VaultCast+
const plusApi = fn => async (req, res) => { try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message }); } };
app.get('/api/plus', (req, res) => res.json(plus.status()));
// X: sign in once in a VaultCast window; save what the chat looks like (for fixing it if X changes)
app.post('/api/x/login', async (req, res) => {
  try { const { closed } = await openXLogin(); res.json({ ok: true }); closed.then(() => startConnector('x')); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/x/snapshot', async (req, res) => {
  try { res.json({ ok: true, file: await running.x?.snapshot?.() ?? (() => { throw new Error('Add X on the Connections page first.'); })() }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/plus/activate', plusApi(req => plus.activate(req.body?.key)));
app.post('/api/plus/refresh', plusApi(() => plus.refresh()));
app.post('/api/plus/deactivate', plusApi(() => plus.deactivate()));
app.post('/api/usage-ping', (req, res) => { config.usagePing = !!req.body?.on; saveConfig(config); res.json({ ok: true }); });
app.post('/api/platforms', async (req, res) => {
  for (const [name, values] of Object.entries(req.body || {})) {
    if (config.platforms[name]) Object.assign(config.platforms[name], values);
  }
  saveConfig(config);
  await startConnectors();
  res.json({ ok: true });
});

app.post('/api/addons', async (req, res) => {
  for (const [name, values] of Object.entries(req.body || {})) {
    config.addons[name] = { ...(config.addons[name] || {}), ...values };
  }
  await addons.load();
  saveConfig(config);
  res.json({ ok: true });
});
app.post('/api/addon/:name/:action', async (req, res) => {
  try { res.json({ ok: true, result: await addons.runAction(req.params.name, req.params.action, req.body) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/reload-addons', async (req, res) => { await addons.load(); res.json({ ok: true }); });

// ----- accounts -----
app.post('/api/apps', (req, res) => {
  for (const [platform, v] of Object.entries(req.body || {})) {
    if (!config.apps[platform]) continue;
    if (typeof v.clientId === 'string') config.apps[platform].clientId = v.clientId.trim();
    if (v.clientSecret) config.apps[platform].clientSecret = v.clientSecret.trim();   // blank = keep the saved one
  }
  saveConfig(config);
  res.json({ ok: true });
});

// Login runs in a popup (browser) or the system browser (desktop app). It ends on a small
// "you're connected" page that tells the dashboard and closes itself.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function loginResult(res, { ok, platform, name, msg }) {
  const label = PROVIDERS[platform]?.label || platform;
  const payload = JSON.stringify({ vaultcast: 'login', ok, platform, msg: msg || '' }).replace(/</g, '\\u003c');
  res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>VaultCast · ${esc(label)}</title>
<link rel="icon" type="image/png" href="/favicon.png">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#f4efe4;font:16px/1.5 system-ui,sans-serif;text-align:center}
.box{max-width:420px;padding:32px}img{width:84px}h1{font-size:26px;margin:14px 0 6px;color:${ok ? '#F7C948' : '#ff6b6b'}}p{color:#a9a29a;margin:6px 0}
a{color:#F7C948}</style></head><body><div class="box"><img src="/icons/logo.png" alt="">
<h1>${ok ? `✔ ${esc(label)} connected` : `✖ ${esc(label)} login didn't finish`}</h1>
<p>${ok ? `Logged in as <b>${esc(name)}</b>.` : esc(msg)}</p>
<p>${ok ? 'You can close this window and go back to VaultCast.' : 'Close this window and try again from VaultCast.'}</p>
<p><a href="/dashboard.html">Open the dashboard</a></p></div>
<script>try{window.opener&&window.opener.postMessage(${payload},location.origin)}catch(e){}
${ok ? 'setTimeout(()=>{try{window.close()}catch(e){}},2500)' : ''}</script></body></html>`);
}
app.get('/auth/:platform/start', async (req, res) => {
  try { await accounts.checkBroker(); res.redirect(accounts.startLogin(USER, req.params.platform)); }
  catch (e) { loginResult(res, { ok: false, platform: req.params.platform, msg: e.message }); }
});
app.get('/auth/:platform/callback', async (req, res) => {
  const { platform } = req.params;
  try {
    const acc = await accounts.finishLogin(platform, req.query);
    loginResult(res, { ok: true, platform, name: acc.profile?.name || acc.profile?.login || '' });
  } catch (e) {
    loginResult(res, { ok: false, platform, msg: e.message });
  }
});
// One-click login: VaultCast's login server sends you back here with the login in the #fragment
// (the part of a link browsers never send to servers). This page reads it and hands it to VaultCast.
app.get('/auth/:platform/receive', (req, res) => {
  res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html><meta charset="utf-8"><title>VaultCast</title>
<link rel="icon" type="image/png" href="/favicon.png">
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#a9a29a;font:16px system-ui">
<p>Finishing login…</p>
<script>
const h = new URLSearchParams(location.hash.slice(1)); history.replaceState(null, '', location.pathname);
const platform = location.pathname.split('/')[2];
fetch(location.pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ state: h.get('state'), data: h.get('data'), error: h.get('error') }) })
  .then(r => r.json()).catch(() => ({ ok: false, msg: 'VaultCast is not running' }))
  .then(r => location.replace('/auth/' + platform + '/result?' + new URLSearchParams(r.ok ? { ok: 1, name: r.name || '' } : { msg: r.msg || 'unknown error' })));
</script>`);
});
app.post('/auth/:platform/receive', async (req, res) => {
  const { platform } = req.params;
  if (!PROVIDERS[platform]) return res.status(404).json({ ok: false, msg: 'unknown platform' });
  try {
    const acc = await accounts.finishBrokerLogin(platform, { state: req.body?.state, data: req.body?.data, error: req.body?.error });
    res.json({ ok: true, name: acc.profile?.name || acc.profile?.login || '' });
  } catch (e) { res.json({ ok: false, msg: e.message }); }
});
app.get('/auth/:platform/result', (req, res) => {
  const { platform } = req.params;
  if (!PROVIDERS[platform]) return res.status(404).end();
  loginResult(res, { ok: req.query.ok === '1', platform, name: String(req.query.name || '').slice(0, 80), msg: String(req.query.msg || '').slice(0, 300) });
});
app.post('/api/accounts/recheck', async (req, res) => { await accounts.checkBroker(true); res.json({ ok: true }); });
app.post('/api/accounts/:platform/key', async (req, res) => {
  try { await accounts.saveKey(USER, req.params.platform, req.body?.key || ''); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/accounts/:platform/logout', async (req, res) => {
  if (!PROVIDERS[req.params.platform]) return res.status(404).json({ ok: false });
  await accounts.logout(USER, req.params.platform);
  res.json({ ok: true });
});
// Moderation: { action: delete|timeout|ban|unban, platform, messageId, userId, userName, userLogin, seconds, text }
const moderation = new Moderation({ accounts, userId: USER, config, hub });
// ── Spotify / now playing (reads the Spotify app on this PC, no login) ──
const nowPlaying = new NowPlaying({ hub });
app.get('/api/spotify', (req, res) => res.json({ platform: process.platform, current: nowPlaying.current, artError: nowPlaying.artError || null }));
app.post('/api/import-commands', async (req, res) => {
  try { res.json({ ok: true, commands: await importCommands(String(req.body?.source || ''), String(req.body?.channel || '')) }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});
// ── Voice clips & markers (VaultCast+) ──
const wrap = fn => async (req, res) => { try { res.json({ ok: true, result: await fn(req) }); } catch (e) { res.status(400).json({ error: e.message }); } };
app.get('/api/clips', wrap(() => clips.state()));
app.post('/api/clips/settings', wrap(req => clips.saveSettings(req.body || {})));
app.post('/api/clips/trigger', wrap(req => clips.trigger(req.body?.kind, { note: req.body?.note, source: req.body?.source === 'voice' ? 'voice' : 'button' })));
app.post('/api/clips/check', wrap(() => clips.recheck()));
app.post('/api/clips/start-replay', wrap(() => clips.startReplay()));
app.post('/api/clips/note', wrap(req => clips.editNote(req.body?.id, req.body?.note || '')));
app.post('/api/clips/remove', wrap(req => clips.remove(req.body?.id)));
app.post('/api/clips/clear', wrap(() => clips.clear()));
app.post('/api/clips/show-file', wrap(async req => {
  const it = clips.items.find(i => i.id === req.body?.id);
  if (!it?.file) throw new Error('No saved file for this clip');
  const { shell } = await import('electron').catch(() => ({}));
  if (!shell) throw new Error('Open the file from: ' + it.file);
  shell.showItemInFolder(it.file); return true;
}));
// The offline speech model (Vosk, small English, ~40 MB), downloaded once into your data folder
const VOICE_DIR = path.join(DATA_DIR, 'voice');
const VOICE_MODEL = path.join(VOICE_DIR, 'vosk-model-small-en-us-0.15.zip');
const VOICE_TGZ = path.join(VOICE_DIR, 'model.tar.gz');
const VOICE_URL = 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip';
let voiceDl = null;
function voiceModelReady() { try { return fs.statSync(VOICE_TGZ).size > 30e6; } catch { return false; } }
async function downloadVoiceModel() {
  if (voiceModelReady()) return;
  if (voiceDl) return voiceDl;
  voiceDl = (async () => {
    fs.mkdirSync(VOICE_DIR, { recursive: true });
    if (fs.existsSync(VOICE_MODEL) && fs.statSync(VOICE_MODEL).size > 30e6) { zipToTarGz(VOICE_MODEL, VOICE_TGZ); return; }
    const res = await fetch(VOICE_URL).catch(() => null);
    if (!res?.ok || !res.body) throw new Error('Couldn\u2019t download the speech model. Check your internet and turn Listen off and on to try again.');
    const total = Number(res.headers.get('content-length')) || 40e6;
    const tmp = VOICE_MODEL + '.part'; const out = fs.createWriteStream(tmp);
    let got = 0, lastPct = -1;
    for await (const chunk of res.body) {
      got += chunk.length; if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      const pct = Math.floor(got / total * 100); if (pct !== lastPct) { lastPct = pct; hub.broadcast('clips:model', { pct }); }
    }
    await new Promise(r => out.end(r));
    if (got < 30e6) throw new Error('The voice model download was cut short. Try again.');
    fs.renameSync(tmp, VOICE_MODEL);
    hub.broadcast('clips:model', { pct: 100, unpacking: true });
    zipToTarGz(VOICE_MODEL, VOICE_TGZ + '.part'); fs.renameSync(VOICE_TGZ + '.part', VOICE_TGZ);
    fs.rmSync(VOICE_MODEL, { force: true });
  })().finally(() => { voiceDl = null; });
  return voiceDl;
}
app.post('/api/clips/model', wrap(async req => {
  if (req.body?.reset) { for (const f of [VOICE_TGZ, VOICE_MODEL]) fs.rmSync(f, { force: true }); return { reset: true }; }
  await downloadVoiceModel(); return { ready: true };
}));
app.get('/voice/model.tar.gz', (req, res) => voiceModelReady() ? res.sendFile(VOICE_TGZ) : res.status(404).send('not downloaded'));
app.get('/vendor/vosk.js', (req, res) => res.sendFile(path.join(ROOT, 'node_modules', 'vosk-browser', 'dist', 'vosk.js')));

app.post('/api/mod', async (req, res) => {
  const b = req.body || {};
  if (!['delete', 'timeout', 'ban', 'unban'].includes(b.action)) return res.status(400).json({ ok: false, error: 'unknown action' });
  try { await moderation.run(b.action, b); res.json({ ok: true }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});
app.post('/api/chat', async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 500);
  if (!text) return res.status(400).json({ ok: false, error: 'empty message' });
  res.json({ ok: true, results: await accounts.send(USER, req.body?.platform || 'all', text) });
});

// ----- alert sounds: built-in library + your own uploads / links -----
const SOUND_DIR = path.join(ROOT, 'public', 'sounds');
const CUSTOM_DIR = IS_APP ? path.join(DATA_DIR, 'sounds') : path.join(SOUND_DIR, 'custom');
const AUDIO_EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.webm'];
const MAX_SOUND = 15 * 1024 * 1024;
fs.mkdirSync(CUSTOM_DIR, { recursive: true });

function safeSoundName(name, fallbackExt = '.mp3') {
  let base = path.basename(String(name || 'sound')).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  let ext = path.extname(base);
  if (!AUDIO_EXT.includes(ext)) { ext = fallbackExt; base = base.replace(/\.[^.]*$/, ''); } else base = base.slice(0, -ext.length);
  base = (base || 'sound').slice(0, 40);
  let file = base + ext, n = 2;
  while (fs.existsSync(path.join(CUSTOM_DIR, file))) file = `${base}-${n++}${ext}`;
  return file;
}
const listDir = dir => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => AUDIO_EXT.includes(path.extname(f).toLowerCase())).sort() : [];

app.get('/api/sounds', (req, res) => res.json({
  library: listDir(path.join(SOUND_DIR, 'library')).map(f => f.replace(/\.[^.]+$/, '')),
  custom: listDir(CUSTOM_DIR)
}));

// Upload a file from your PC (the dashboard sends the raw file)
app.post('/api/sounds/upload', express.raw({ type: '*/*', limit: MAX_SOUND }), (req, res) => {
  const ext = path.extname(String(req.query.name || '')).toLowerCase();
  if (!AUDIO_EXT.includes(ext)) return res.status(400).json({ ok: false, error: `Use an audio file: ${AUDIO_EXT.join(', ')}` });
  if (!req.body?.length) return res.status(400).json({ ok: false, error: 'The file was empty' });
  const file = safeSoundName(req.query.name, ext);
  fs.writeFileSync(path.join(CUSTOM_DIR, file), req.body);
  res.json({ ok: true, file });
});

// Download a sound from a direct link (.mp3 / .wav / .ogg …) and keep a copy here
app.post('/api/sounds/from-url', async (req, res) => {
  try {
    const url = new URL(String(req.body?.url || ''));
    if (!/^https?:$/.test(url.protocol)) throw new Error('Use an http(s) link');
    const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 VaultCast' } });
    if (!r.ok) throw new Error(`The link answered HTTP ${r.status}`);
    const type = r.headers.get('content-type') || '';
    const extFromUrl = path.extname(url.pathname).toLowerCase();
    const extFromType = { 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav',
      'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/webm': '.webm' }[type.split(';')[0].trim()];
    const ext = AUDIO_EXT.includes(extFromUrl) ? extFromUrl : extFromType;
    if (!ext || (!type.startsWith('audio/') && !type.includes('octet-stream')))
      throw new Error("That link isn't a direct audio file. It needs to end in .mp3, .wav or .ogg (a YouTube or page link won't work)");
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_SOUND) throw new Error('That file is bigger than 15 MB');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_SOUND) throw new Error('That file is bigger than 15 MB');
    const name = req.body?.name ? req.body.name + ext : path.basename(url.pathname) || 'linked' + ext;
    const file = safeSoundName(name, ext);
    fs.writeFileSync(path.join(CUSTOM_DIR, file), buf);
    res.json({ ok: true, file });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/sounds/delete', (req, res) => {
  const file = path.basename(String(req.body?.file || ''));
  const full = path.join(CUSTOM_DIR, file);
  if (!file || !fs.existsSync(full)) return res.status(404).json({ ok: false, error: 'Not found' });
  fs.unlinkSync(full);
  res.json({ ok: true });
});

// ----- your own alert boxes -----
const alertBoxes = new AlertBoxes(ALERTBOX_DIR);
const boxChanged = (id, gone = false) => hub.broadcast('alertboxes', { id, gone });
const boxApi = fn => (req, res) => { try { res.json({ ok: true, ...(fn(req) || {}) }); } catch (e) { res.status(400).json({ ok: false, error: e.message }); } };
app.get('/api/alertboxes', boxApi(() => ({ boxes: alertBoxes.list() })));
app.post('/api/alertboxes/save', boxApi(req => { const box = alertBoxes.save(req.body); boxChanged(box.id); return { box }; }));
app.post('/api/alertboxes/:id/upload', express.raw({ type: '*/*', limit: MAX_MEDIA }),
  boxApi(req => { const box = alertBoxes.upload(req.params.id, String(req.query.slot), String(req.query.name || ''), req.body); boxChanged(box.id); return { box }; }));
app.post('/api/alertboxes/:id/remove-file', boxApi(req => { const box = alertBoxes.removeFile(req.params.id, String(req.body?.slot)); boxChanged(box.id); return { box }; }));
app.post('/api/alertboxes/:id/delete', boxApi(req => { alertBoxes.remove(req.params.id); boxChanged(req.params.id, true); }));

// ----- testing -----
app.post('/api/test', (req, res) => {
  const samples = [
    { platform: 'twitch', user: { name: 'NightOwl', color: '#9b7bff', roles: { sub: true } }, text: 'that last round was insane 🔥' },
    { platform: 'youtube', user: { name: 'Marcus T', roles: { member: true } }, text: 'first time catching the stream live!' },
    { platform: 'kick', user: { name: 'cashout_carl', color: '#53fc18', roles: { mod: true } }, text: 'GG toad, cash out was clean' },
    { platform: 'tiktok', user: { name: 'jess.plays' }, text: 'what sens are you running on controller?' },
    { platform: 'rumble', user: { name: 'RumbleRay', roles: { sub: true } }, text: 'watching from Rumble 👋' },
    { platform: 'x', user: { name: 'Xavier' }, text: 'tuned in from X 🔥' },
    { platform: 'rumble', kind: 'event', user: { name: 'GoldRush' }, text: 'clip that!', event: { type: 'rant', label: 'Rant $10', amount: 10 } },
    { platform: 'tiktok', kind: 'event', user: { name: 'bigdawg' }, text: '', event: { type: 'gift', label: 'sent Rose ×5', amount: 5 } },
    { platform: 'twitch', kind: 'event', user: { name: 'ShadowStep', roles: { sub: true } }, text: 'still here!', event: { type: 'sub', label: 'resubscribed · 7 months' } },
    { platform: 'youtube', kind: 'event', user: { name: 'Dana R' }, text: 'keep it up!', event: { type: 'superchat', label: 'Super Chat $5.00' } }
  ];
  const pick = req.body?.text
    ? { platform: req.body.platform || 'twitch', user: { name: req.body.name || 'Tester' }, text: req.body.text }
    : structuredClone(samples[Math.floor(Math.random() * samples.length)]);
  pick.test = true;     // add-ons won't reply in real chats to test messages
  hub.push(pick);
  res.json({ ok: true });
});
app.post('/api/clear', (req, res) => { hub.history = []; hub.broadcast('clear', {}); res.json({ ok: true }); });

const server = http.createServer(app);

// ---------- websockets ----------
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('error', () => {});   // the HTTP server reports listen errors (like port in use) itself
const send = (ws, type, payload) => ws.readyState === 1 && ws.send(JSON.stringify({ type, payload }));
// Count the real alert boxes (OBS / browser) so the dashboard's preview can stay quiet
// while one is open: otherwise you'd hear every alert twice.
const alertOutputs = () => [...wss.clients].filter(c => c.vc?.widget === 'alerts' && !c.vc.preview).length;
const sendOutputs = () => { const count = alertOutputs(); wss.clients.forEach(c => send(c, 'alerts:outputs', { count })); };
wss.on('connection', ws => {
  ws.on('message', raw => {
    if (raw.length > 512) return;
    try {
      const m = JSON.parse(raw);
      if (m?.type === 'hello' && typeof m.widget === 'string') { ws.vc = { widget: m.widget.slice(0, 20), preview: !!m.preview }; sendOutputs(); }
    } catch {}
  });
  ws.on('close', () => { if (ws.vc?.widget === 'alerts') sendOutputs(); });
  send(ws, 'alerts:outputs', { count: alertOutputs() });
  send(ws, 'history', hub.history);
  send(ws, 'viewers', hub.viewers);
  send(ws, 'nowplaying', nowPlaying.current);
  send(ws, 'status', hub.status);
  send(ws, 'plus', plus.status());
  for (const [name, state] of Object.entries(hub.widgetState)) send(ws, `addon:${name}:state`, state);
});
hub.on('broadcast', ({ type, payload }) => wss.clients.forEach(ws => send(ws, type, payload)));
hub.on('status', () => wss.clients.forEach(ws => send(ws, 'status', hub.status)));

// ---------- go ----------
await addons.load();
saveConfig(config);
// Once, for installs from before "add a platform": platforms that were on but never set up are taken off your list
if (!config.platformsChosen) {
  for (const [p, c] of Object.entries(config.platforms)) {
    if (!c.enabled) continue;
    const set = { twitch: c.channel, kick: c.channel || c.chatroomId, youtube: c.handle || c.channelId || c.liveId, tiktok: c.username, rumble: false, x: c.handle }[p];
    if (!set && !(await accounts.get(USER, p).catch(() => null))) c.enabled = false;
  }
  config.platformsChosen = true; saveConfig(config);
}
await startConnectors();
startViewerPolling({ hub, accounts, userId: USER, config });
nowPlaying.start();
startUsagePing({ config, version: APP_VERSION });
plus.onChange(st => { hub.broadcast('plus', st); clips.onPlusChange(); });
plus.start();

export const ready = new Promise((resolve, reject) => {
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') console.error(`\n  VaultCast is already running (port ${config.port} is in use).\n  Close the other VaultCast window, or quit it from the tray (crown icon), then start this one again.\n  Want both at once? Change "port" in config.json.\n`);
    else console.error(e);
    if (IS_APP) reject(e); else process.exit(1);
  });
  server.on('listening', () => resolve({ port: config.port, dataDir: DATA_DIR }));
});
server.listen(config.port, () => {
  const base = `http://localhost:${config.port}`;
  console.log('\n  ♛  VaultCast is running — Made by ToadFx');
  console.log(`     Dashboard:  ${base}/dashboard.html`);
  console.log(`     Overlay:    ${base}/overlay.html   (add this as an OBS Browser Source)\n`);
});

process.on('SIGINT', async () => {
  await Promise.all(Object.values(running).map(c => c.stop?.()));
  process.exit(0);
});
