// Voice clips & markers (VaultCast+).
// "Clip that" → a Twitch clip and/or an OBS replay of the last moments.
// "Mark that, <note>" → a Twitch stream marker plus a note with the stream time, to find it later.
// The voice part runs in the app window (public/clips.js); this file does the work when a phrase is heard.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { plus } from './plus.js';

const FILE = path.join(DATA_DIR, 'clips.json');
const KEEP = 500;
export const CLIP_DEFAULTS = {
  voice: false, mic: '', clipPhrase: 'clip that', markPhrase: 'mark that',
  twitchClip: true, obsReplay: true, twitchMarker: true, sound: true,
  obs: { host: '127.0.0.1', port: 4455, password: '' }, autoStartReplay: true
};
export const TWITCH_CLIP_SCOPES = ['clips:edit', 'channel:manage:broadcast'];

async function helix(url, { method = 'GET', token, clientId, body } = {}) {
  const res = await fetch('https://api.twitch.tv/helix/' + url, {
    method, headers: { Authorization: `Bearer ${token}`, 'Client-Id': clientId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.message || `Twitch said ${res.status}`); e.status = res.status; throw e; }
  return data;
}
const hms = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 3600)}h${String(Math.floor(s / 60) % 60).padStart(2, '0')}m${String(s % 60).padStart(2, '0')}s`; };

export class Clips {
  constructor({ hub, accounts, userId, config, saveConfig, obs }) {
    Object.assign(this, { hub, accounts, userId, config, saveConfig, obs });
    config.clips = { ...CLIP_DEFAULTS, ...(config.clips || {}), obs: { ...CLIP_DEFAULTS.obs, ...(config.clips?.obs || {}) } };
    this.items = this.read();
    this.last = {};               // kind → time of last trigger (stops double triggers)
    this.replay = 'unknown';
    this.streamCache = null;      // { at, startedAt, videoUrl }
    obs.onEvent(async t => {
      if (t === 'status' || t === 'ReplayBufferStateChanged' || t === 'StreamStateChanged') {
        await this.checkReplay();
        if (t === 'status' && this.obs.connected && this.replay === 'stopped' && this.s.autoStartReplay && plus.has('clips')) {
          try { await this.obs.startReplay(); await new Promise(r => setTimeout(r, 600)); await this.checkReplay(); } catch {}
        }
        this.push();
      }
    });
    if (this.wantObs()) obs.connect(this.s.obs);
  }

  get s() { return this.config.clips; }
  wantObs() { return this.s.obsReplay && plus.has('clips'); }
  read() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).items || []; } catch { return []; } }
  write() { try { fs.writeFileSync(FILE, JSON.stringify({ items: this.items.slice(0, KEEP) }, null, 2)); } catch {} }

  async checkReplay() { this.replay = this.obs.connected ? await this.obs.replayState() : 'unknown'; return this.replay; }

  async twitchInfo() {
    const acc = await this.accounts.get(this.userId, 'twitch').catch(() => null);
    if (!acc || acc.kind !== 'oauth') return { acc: null };
    const scopes = Array.isArray(acc.scopes) ? acc.scopes : String(acc.scopes || '').split(' ');
    return { acc, missing: TWITCH_CLIP_SCOPES.filter(s => !scopes.includes(s)) };
  }

  async state() {
    const tw = await this.twitchInfo();
    return {
      plus: plus.has('clips'), settings: { ...this.s, obs: { ...this.s.obs, password: this.s.obs.password ? '••••••••' : '' } },
      obs: { ...this.obs.status(), replay: this.replay },
      twitch: { loggedIn: !!tw.acc, name: tw.acc?.profile?.name || '', needsRelogin: !!tw.acc && tw.missing.length > 0 },
      items: this.items.slice(0, 200)
    };
  }
  async push() { this.hub.broadcast('clips', await this.state()); }

  async saveSettings(next = {}) {
    const s = this.s;
    for (const k of ['voice', 'twitchClip', 'obsReplay', 'twitchMarker', 'sound', 'autoStartReplay']) if (k in next) s[k] = !!next[k];
    for (const k of ['mic', 'clipPhrase', 'markPhrase']) if (typeof next[k] === 'string') s[k] = next[k].trim().toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '').replace(/\s+/g, ' ').slice(0, 40);
    if (!s.clipPhrase) s.clipPhrase = CLIP_DEFAULTS.clipPhrase;
    if (!s.markPhrase) s.markPhrase = CLIP_DEFAULTS.markPhrase;
    if (s.clipPhrase === s.markPhrase) throw new Error('The clip and mark phrases need to be different.');
    let reconnect = 'obsReplay' in next;
    if (next.obs) {
      const o = next.obs;
      if (o.host != null) s.obs.host = String(o.host).trim() || '127.0.0.1';
      if (o.port != null) s.obs.port = Math.min(65535, Math.max(1, parseInt(o.port, 10) || 4455));
      if (o.password != null && o.password !== '••••••••') s.obs.password = String(o.password);
      reconnect = true;
    }
    this.saveConfig(this.config);
    if (reconnect) { if (this.wantObs()) this.obs.connect(s.obs); else { this.obs.stop(); this.replay = 'unknown'; } }
    await this.push();
  }

  /** Re-check OBS now (the "Check again" button). */
  async recheck() {
    if (this.wantObs() && !this.obs.connected) { this.obs.connect(this.s.obs); await new Promise(r => setTimeout(r, 1500)); }
    await this.checkReplay(); await this.push(); return this.state();
  }
  async startReplay() { await this.obs.startReplay(); await new Promise(r => setTimeout(r, 700)); await this.checkReplay(); await this.push(); }

  /** How far into the stream we are, and the VOD to link to (Twitch). Cached for a minute. */
  async streamTime(tw) {
    const obsMs = await this.obs.streamMs();
    let info = this.streamCache;
    if (tw?.acc && (!info || Date.now() - info.at > 60_000)) {
      info = { at: Date.now() };
      try {
        const token = await this.accounts.token(this.userId, 'twitch'), clientId = this.accounts.appFor(tw.acc, 'twitch').clientId, id = tw.acc.profile.id;
        const live = (await helix(`streams?user_id=${id}`, { token, clientId })).data?.[0];
        if (live) {
          info.startedAt = Date.parse(live.started_at);
          const vod = (await helix(`videos?user_id=${id}&type=archive&first=1`, { token, clientId })).data?.[0];
          if (vod && Date.parse(vod.created_at) >= info.startedAt - 10 * 60_000) info.videoUrl = vod.url;
        }
      } catch {}
      this.streamCache = info;
    }
    const sec = info?.startedAt ? (Date.now() - info.startedAt) / 1000 : obsMs != null ? obsMs / 1000 : null;
    return { sec, vod: info?.videoUrl || null };
  }

  /** kind: 'clip' | 'mark'. source: 'voice' | 'button'. */
  async trigger(kind, { note = '', source = 'button' } = {}) {
    if (!plus.has('clips')) throw new Error('Voice clips & markers are part of VaultCast+.');
    if (kind !== 'clip' && kind !== 'mark') throw new Error('Unknown action');
    const now = Date.now();
    if (now - (this.last[kind] || 0) < 6000) return { skipped: true };
    this.last[kind] = now;

    const tw = await this.twitchInfo();
    const item = { id: now.toString(36), kind, at: now, note: String(note).slice(0, 140), source, done: [], problems: [] };
    const t = await this.streamTime(tw);
    item.streamSec = t.sec; const vodBase = t.vod;
    this.items.unshift(item);
    this.hub.broadcast('clip', { ...item, pending: true });

    const jobs = [];
    const twitchOk = tw.acc && !tw.missing.length;
    if (kind === 'clip' && this.s.twitchClip && tw.acc) jobs.push(twitchOk ? this.twitchClip(tw, item) : Promise.resolve(item.problems.push('Twitch clip: log in to Twitch again to allow clips')));
    if (kind === 'clip' && this.s.obsReplay) jobs.push(this.obsReplay(item));
    if (kind === 'mark' && this.s.twitchMarker && tw.acc) jobs.push(twitchOk ? this.twitchMarker(tw, item) : Promise.resolve(item.problems.push('Twitch marker: log in to Twitch again to allow markers')));
    await Promise.all(jobs);
    if (kind === 'clip' && !item.done.length && !item.problems.length) item.problems.push('Nothing to clip with yet. Log in to Twitch or set up the OBS Replay Buffer below.');

    // VOD link a little before the moment (a clip covers the last ~30 s)
    if (vodBase && item.streamSec != null) item.vod = `${vodBase}?t=${hms(item.streamSec - (kind === 'clip' ? 30 : 10))}`;
    this.write();
    this.hub.broadcast('clip', item);
    await this.push();
    return item;
  }

  async twitchClip(tw, item) {
    try {
      const token = await this.accounts.token(this.userId, 'twitch'), clientId = this.accounts.appFor(tw.acc, 'twitch').clientId;
      const r = (await helix(`clips?broadcaster_id=${tw.acc.profile.id}`, { method: 'POST', token, clientId })).data?.[0];
      item.twitchClip = `https://clips.twitch.tv/${r.id}`; item.twitchEdit = r.edit_url; item.done.push('Twitch clip');
    } catch (e) {
      item.problems.push(e.status === 404 ? 'Twitch clip: Twitch only makes clips while you\u2019re live' : e.status === 401 || e.status === 403 ? 'Twitch clip: log in to Twitch again to allow clips' : 'Twitch clip: ' + e.message);
    }
  }

  async twitchMarker(tw, item) {
    try {
      const token = await this.accounts.token(this.userId, 'twitch'), clientId = this.accounts.appFor(tw.acc, 'twitch').clientId;
      const r = (await helix('streams/markers', { method: 'POST', token, clientId, body: { user_id: tw.acc.profile.id, description: item.note || 'VaultCast mark' } })).data?.[0];
      if (r?.position_seconds != null) item.streamSec = r.position_seconds;
      item.done.push('Twitch marker');
    } catch (e) {
      item.problems.push(e.status === 404 ? 'Twitch marker: you need to be live (with past broadcasts turned on)' : e.status === 401 || e.status === 403 ? 'Twitch marker: log in to Twitch again to allow markers' : 'Twitch marker: ' + e.message);
    }
  }

  async obsReplay(item) {
    if (!this.obs.connected) { item.problems.push('OBS replay: not connected to OBS'); return; }
    const st = await this.checkReplay();
    if (st === 'unavailable') { item.problems.push('OBS replay: turn on the Replay Buffer in OBS Settings → Output'); return; }
    if (st === 'stopped') { item.problems.push('OBS replay: the Replay Buffer isn\u2019t running. Click Start Replay Buffer in OBS'); return; }
    try { item.file = await this.obs.saveReplay(); item.done.push('OBS replay'); }
    catch (e) { item.problems.push('OBS replay: ' + e.message); }
  }

  editNote(id, note) { const it = this.items.find(i => i.id === id); if (!it) throw new Error('Not found'); it.note = String(note).slice(0, 140); this.write(); return this.push(); }
  remove(id) { this.items = this.items.filter(i => i.id !== id); this.write(); return this.push(); }
  clear() { this.items = []; this.write(); return this.push(); }

  onPlusChange() { if (this.wantObs()) { if (!this.obs.wanted) this.obs.connect(this.s.obs); } else this.obs.stop(); this.push(); }
}
