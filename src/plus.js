// VaultCast+ on this computer.
//
// Holds the key the streamer typed and the signed "pass" from the VaultCast server. The pass is checked
// with PUBLIC_KEY below, so editing plus.json by hand doesn't unlock anything. Passes last 7 days and
// are renewed twice a day, so VaultCast+ keeps working through a week without internet.
//
// Until PUBLIC_KEY is filled in (at launch), VaultCast+ is switched off and hidden in the app.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, BUILTIN_AUTH_SERVER } from './config.js';
import { installId } from './usage.js';

// Filled in at launch from https://vaultcast-auth.netlify.app/plus/pubkey
const PUBLIC_KEY = process.env.VAULTCAST_PLUS_PUBKEY ||
  '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAjE72bEsZ8i2w7+uxCMKplizuypvjsnHs6DdQVB5mdT0=\n-----END PUBLIC KEY-----\n';
// Polar checkout link, filled in at launch
export const CHECKOUT_URL = process.env.VAULTCAST_PLUS_CHECKOUT || 'https://buy.polar.sh/polar_cl_vhvRepmviFZrugFsL15WVHcqPmaAWflah6Bth41wZfD';
// Optional separate checkout link for the yearly plan (empty = the same link offers both plans)
export const CHECKOUT_YEARLY = process.env.VAULTCAST_PLUS_CHECKOUT_YEARLY || 'https://buy.polar.sh/polar_cl_pVVx4I1Z1zAWyL5GRZkwgYTaA6WExqnXsqNAN3FcVMc';
export const PRICES = { monthly: '$2.99', yearly: '$24.99', yearlyPerMonth: '$2.08', save: '30%' };
const SERVER = () => process.env.VAULTCAST_PLUS_SERVER || BUILTIN_AUTH_SERVER;
const FILE = path.join(DATA_DIR, 'plus.json');
const REFRESH_EVERY = 12 * 60 * 60 * 1000;

// What VaultCast+ includes. "soon" items show on the VaultCast+ page as coming next.
// To lock a feature: add it here, then check plus.has('<id>') where the feature runs.
export const PLUS_FEATURES = [
  { id: 'polls', title: 'Polls', desc: 'One poll counted across every chat, live on stream.' },
  { id: 'giveaway', title: 'Giveaways', desc: 'Viewers enter from any platform; a random winner with confetti.' },
  { id: 'hypetrain', title: 'Hype train', desc: 'Support from every platform fuels one train, with a top 3.' },
  { id: 'credits', title: 'End credits', desc: 'Scrolling thank-you to everyone from this stream.' },
  { id: 'spotlight', title: 'Show on stream', desc: 'Click any message or gift to pop it up over gameplay.' },
  { id: 'webcam', title: 'Webcam borders', desc: '9 border styles in 4:3 or 16:9: simple colors, glow, neon, tactical, reactive, hype and a name plate.' },
  { id: 'clips', title: 'Voice clips & markers', desc: 'Say “clip that” for a Twitch clip and an OBS replay, or “mark that” to note a moment and jump back to it later.' },
  { id: 'packs', title: 'Theme packs', desc: '11 one-click looks for chat, alerts, goals, polls and more: 4 clean ones and 7 styled ones, with new seasonal packs.' },
  { id: 'tiktok-overlays', title: 'TikTok overlays', desc: 'Gift combo counter, like battery, battle bar, gift wheel, gift actions, top gifter throne and a vertical 9:16 layout.' }
];

class Plus {
  constructor() {
    this.data = this.read();
    this.listeners = new Set();
    this.timer = null;
  }
  read() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } }
  write() { try { fs.writeFileSync(FILE, JSON.stringify(this.data, null, 2)); } catch {} }
  get ready() { return !!PUBLIC_KEY; }

  // Checks the pass: right signature, made for this computer, not expired
  check(pass = this.data.pass) {
    if (!PUBLIC_KEY || !pass) return null;
    try {
      const [payload, sig] = String(pass).split('.');
      const ok = crypto.verify(null, Buffer.from(payload), crypto.createPublicKey(PUBLIC_KEY), Buffer.from(sig, 'base64url'));
      if (!ok) return null;
      const body = JSON.parse(Buffer.from(payload, 'base64url').toString());
      if (body.device !== installId()) return null;
      if (body.exp * 1000 < Date.now()) return null;
      return body;
    } catch { return null; }
  }
  has(feature) { return !!this.check(); }
  status() {
    const p = this.check();
    return {
      ready: this.ready, active: !!p, plan: p?.plan || null, until: p ? p.exp * 1000 : null,
      hasKey: !!this.data.key, keyEnd: this.data.key ? this.data.key.slice(-4) : null,
      message: this.data.message || null, checkout: CHECKOUT_URL, checkoutYearly: CHECKOUT_YEARLY || CHECKOUT_URL, prices: PRICES, features: PLUS_FEATURES
    };
  }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { const s = this.status(); for (const fn of this.listeners) try { fn(s); } catch {} }

  async call(action, body) {
    const r = await fetch(`${SERVER()}/plus/${action}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, device: installId() }), signal: AbortSignal.timeout(15000)
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  }

  async activate(key) {
    if (!this.ready) throw new Error('VaultCast+ isn\'t available yet.');
    key = String(key || '').trim();
    if (!key) throw new Error('Paste your VaultCast+ key first.');
    let r;
    try { r = await this.call('activate', { key }); }
    catch { throw new Error('Couldn\'t reach the VaultCast server. Check your internet and try again.'); }
    if (!r.ok || !this.check(r.data.pass)) throw new Error(r.data.error || 'That key didn\'t work.');
    this.data = { key, activation: r.data.activation, pass: r.data.pass, message: null, checked: Date.now() };
    this.write(); this.changed();
    return this.status();
  }

  async refresh() {
    if (!this.ready || !this.data.key) return this.status();
    try {
      const r = await this.call('refresh', { key: this.data.key, activation: this.data.activation });
      if (r.ok && this.check(r.data.pass)) { this.data.pass = r.data.pass; this.data.message = null; }
      else if (r.data.ended) { delete this.data.pass; this.data.message = r.data.error; }
      // Server trouble or no internet: keep the current pass until it runs out
      this.data.checked = Date.now(); this.write(); this.changed();
    } catch {}
    return this.status();
  }

  async deactivate() {
    const { key, activation } = this.data;
    if (key) await this.call('deactivate', { key, activation }).catch(() => {});
    this.data = {}; this.write(); this.changed();
    return this.status();
  }

  start() {
    if (!this.ready) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), REFRESH_EVERY);
  }
}

export const plus = new Plus();
