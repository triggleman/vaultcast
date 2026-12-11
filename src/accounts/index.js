import crypto from 'node:crypto';
import twitch from './providers/twitch.js';
import youtube from './providers/youtube.js';
import kick from './providers/kick.js';
import rumble from './providers/rumble.js';

export const PROVIDERS = { twitch, youtube, kick, rumble };

const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Connected accounts: log in, keep tokens fresh, send chat as you.
 *
 * Built for one user today (userId "local"). For the public app later, every
 * method already takes a userId — plug in real sign-in + a database store.
 */
export class AccountManager {
  constructor({ store, config, baseUrl }) {
    this.store = store;
    this.config = config;          // config.apps.{twitch|youtube|kick} = { clientId, clientSecret }
    this.baseUrl = baseUrl;        // e.g. http://localhost:3000
    this.pending = new Map();      // state -> { userId, platform, verifier, at }
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); }
  #changed(userId, platform) { for (const fn of this.listeners) fn(userId, platform); }

  app(platform) { return this.config.apps?.[platform] || {}; }
  redirectUri(platform) { return `${this.baseUrl}/auth/${platform}/callback`; }

  /** Step 1: build the platform's login page URL. */
  startLogin(userId, platform) {
    const p = PROVIDERS[platform];
    if (!p || p.kind !== 'oauth') throw new Error(`${platform} doesn't use a login page`);
    const app = this.app(platform);
    if (!app.clientId || !app.clientSecret) throw new Error(`Add your ${p.label} app Client ID and Secret first (Accounts → Developer app keys)`);

    const state = b64url(crypto.randomBytes(24));
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    this.pending.set(state, { userId, platform, verifier, at: Date.now() });
    for (const [s, v] of this.pending) if (Date.now() - v.at > 10 * 60_000) this.pending.delete(s);

    return p.authorizeUrl({ clientId: app.clientId, redirectUri: this.redirectUri(platform), state, challenge });
  }

  /** Step 2: the platform sends the user back here with a code. */
  async finishLogin(platform, { code, state, error, error_description }) {
    if (error) throw new Error(error_description || error);
    const pend = this.pending.get(state);
    if (!pend || pend.platform !== platform) throw new Error('Login expired or was started somewhere else — try again');
    this.pending.delete(state);

    const p = PROVIDERS[platform];
    const app = this.app(platform);
    const tok = await p.exchange({ clientId: app.clientId, clientSecret: app.clientSecret, code,
      redirectUri: this.redirectUri(platform), verifier: pend.verifier });
    const profile = await p.profile(tok.access_token, app);
    const account = {
      platform, kind: 'oauth', profile,
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token || null,
      expiresAt: tok.expires_in ? Date.now() + tok.expires_in * 1000 : null,
      scopes: tok.scope || p.scopes,
      connectedAt: Date.now()
    };
    await this.store.set(pend.userId, platform, account);
    this.#changed(pend.userId, platform);
    return account;
  }

  /** Key-based platforms (Rumble). */
  async saveKey(userId, platform, key) {
    const p = PROVIDERS[platform];
    if (!p || p.kind !== 'key') throw new Error(`${platform} doesn't use a key`);
    const profile = await p.verify(key.trim());
    const account = { platform, kind: 'key', profile, key: key.trim(), connectedAt: Date.now() };
    await this.store.set(userId, platform, account);
    this.#changed(userId, platform);
    return account;
  }

  async get(userId, platform) { return this.store.get(userId, platform); }

  /** A working access token, refreshed automatically when it's about to expire. */
  async token(userId, platform) {
    const acc = await this.store.get(userId, platform);
    if (!acc || acc.kind !== 'oauth') return null;
    if (acc.expiresAt && acc.expiresAt - Date.now() < 120_000) {
      if (!acc.refreshToken) throw new Error(`${platform} login expired — log in again`);
      const app = this.app(platform);
      const tok = await PROVIDERS[platform].refresh({ clientId: app.clientId, clientSecret: app.clientSecret, refreshToken: acc.refreshToken });
      acc.accessToken = tok.access_token;
      if (tok.refresh_token) acc.refreshToken = tok.refresh_token;
      acc.expiresAt = tok.expires_in ? Date.now() + tok.expires_in * 1000 : null;
      await this.store.set(userId, platform, acc);
    }
    return acc.accessToken;
  }

  async logout(userId, platform) {
    const acc = await this.store.get(userId, platform);
    if (acc?.kind === 'oauth') await PROVIDERS[platform].revoke?.(acc.accessToken, this.app(platform));
    await this.store.remove(userId, platform);
    this.#changed(userId, platform);
  }

  /** Safe summary for the dashboard (never includes tokens or keys). */
  async summary(userId) {
    const all = await this.store.list(userId);
    const out = {};
    for (const [id, p] of Object.entries(PROVIDERS)) {
      const acc = all[id];
      const app = this.app(id);
      out[id] = {
        label: p.label, kind: p.kind, setupUrl: p.setupUrl, keyLabel: p.keyLabel,
        redirectUri: p.kind === 'oauth' ? this.redirectUri(id) : null,
        appReady: p.kind === 'key' || !!(app.clientId && app.clientSecret),
        clientId: app.clientId || '', hasSecret: !!app.clientSecret,
        connected: !!acc,
        profile: acc ? { name: acc.profile.name, login: acc.profile.login, avatar: acc.profile.avatar } : null,
        canSend: !!acc && typeof p.send === 'function'
      };
    }
    return out;
  }

  /** Post a chat message as the logged-in account. platform = one id or 'all'. */
  async send(userId, platform, text) {
    const targets = platform === 'all' ? Object.keys(PROVIDERS) : [platform];
    const results = {};
    for (const id of targets) {
      const p = PROVIDERS[id];
      const acc = await this.store.get(userId, id);
      if (!acc || typeof p.send !== 'function') { if (platform !== 'all') results[id] = 'not logged in'; continue; }
      try { await p.send(acc, text, await this.token(userId, id), this.app(id)); results[id] = 'sent'; }
      catch (e) { results[id] = e.message; }
    }
    return results;
  }
}
