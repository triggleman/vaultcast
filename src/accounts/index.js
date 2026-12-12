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
  constructor({ store, config, baseUrl, authServer }) {
    this.store = store;
    this.authServer = authServer && authServer !== 'off' ? authServer.replace(/\/+$/, '') : null;
    this.broker = { checked: 0, platforms: {}, error: null };
    this.config = config;          // config.apps.{twitch|youtube|kick} = { clientId, clientSecret }
    this.baseUrl = baseUrl;        // e.g. http://localhost:3000
    this.pending = new Map();      // state -> { userId, platform, verifier, at }
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); }
  #changed(userId, platform) { for (const fn of this.listeners) fn(userId, platform); }

  app(platform) { return this.config.apps?.[platform] || {}; }
  ownKeys(platform) { const a = this.app(platform); return !!(a.clientId && a.clientSecret); }
  /** Keys used for an account's API calls: VaultCast's (login server) or your own. */
  appFor(acc, platform) { return acc?.via === 'broker' ? { clientId: acc.clientId } : this.app(platform); }
  useBroker(platform) { return !this.ownKeys(platform) && !!this.broker.platforms[platform]; }

  /** Ask the VaultCast login server which one-click logins are switched on. */
  async checkBroker(force = false) {
    if (!this.authServer) return this.broker;
    if (!force && Date.now() - this.broker.checked < 10 * 60_000) return this.broker;
    try {
      const res = await fetch(`${this.authServer}/config`, { signal: AbortSignal.timeout(6000) });
      const data = await res.json();
      this.broker = { checked: Date.now(), platforms: data.platforms || {}, error: null };
    } catch (e) {
      this.broker = { checked: Date.now() - 9 * 60_000, platforms: this.broker.platforms, error: 'login server unreachable' };   // retry in a minute
    }
    return this.broker;
  }
  redirectUri(platform) { return `${this.baseUrl}/auth/${platform}/callback`; }

  /** Step 1: build the platform's login page URL. */
  startLogin(userId, platform) {
    const p = PROVIDERS[platform];
    if (!p || p.kind !== 'oauth') throw new Error(`${platform} doesn't use a login page`);
    const state = b64url(crypto.randomBytes(24));
    for (const [s, v] of this.pending) if (Date.now() - v.at > 15 * 60_000) this.pending.delete(s);

    // One-click: VaultCast's login server does the platform part and hands the login back to this PC.
    if (this.useBroker(platform)) {
      this.pending.set(state, { userId, platform, via: 'broker', at: Date.now() });
      const port = new URL(this.baseUrl).port || 80;
      return `${this.authServer}/start/${platform}?port=${port}&state=${state}`;
    }
    const app = this.app(platform);
    if (!app.clientId || !app.clientSecret) throw new Error(`${p.label} login isn't available yet. Add your own app keys in the ${p.label} card (app keys).`);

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

  /** Step 2 (one-click): the login server sent the tokens back to this PC. */
  async finishBrokerLogin(platform, { state, data, error }) {
    const pend = this.pending.get(state);
    if (!pend || pend.platform !== platform || pend.via !== 'broker') throw new Error('Login expired or was started somewhere else. Try again.');
    this.pending.delete(state);
    if (error) throw new Error(error);
    let tok;
    try { tok = JSON.parse(Buffer.from(String(data), 'base64url').toString()); } catch { throw new Error('The login came back damaged. Try again.'); }
    if (!tok?.access_token || !tok.client_id) throw new Error('The login came back without a token. Try again.');
    const p = PROVIDERS[platform];
    const profile = await p.profile(tok.access_token, { clientId: tok.client_id });
    const account = {
      platform, kind: 'oauth', via: 'broker', clientId: tok.client_id, profile,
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
      let tok;
      if (acc.via === 'broker') {
        if (!this.authServer) throw new Error(`${platform} login expired — log in again`);
        const res = await fetch(`${this.authServer}/refresh/${platform}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: acc.refreshToken }), signal: AbortSignal.timeout(10000) });
        tok = await res.json().catch(() => ({}));
        if (!res.ok || !tok.access_token) throw new Error(`${platform} login expired — log in again (${tok.error || res.status})`);
      } else {
        const app = this.app(platform);
        tok = await PROVIDERS[platform].refresh({ clientId: app.clientId, clientSecret: app.clientSecret, refreshToken: acc.refreshToken });
      }
      acc.accessToken = tok.access_token;
      if (tok.refresh_token) acc.refreshToken = tok.refresh_token;
      acc.expiresAt = tok.expires_in ? Date.now() + tok.expires_in * 1000 : null;
      await this.store.set(userId, platform, acc);
    }
    return acc.accessToken;
  }

  async logout(userId, platform) {
    const acc = await this.store.get(userId, platform);
    if (acc?.kind === 'oauth') await PROVIDERS[platform].revoke?.(acc.accessToken, this.appFor(acc, platform));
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
        appReady: p.kind === 'key' || this.ownKeys(id) || this.useBroker(id),
        oneClick: p.kind === 'oauth' && this.useBroker(id),
        ownKeys: this.ownKeys(id), via: acc?.via || null,
        clientId: app.clientId || '', hasSecret: !!app.clientSecret,
        connected: !!acc,
        profile: acc ? { name: acc.profile.name, login: acc.profile.login, avatar: acc.profile.avatar, channelId: acc.profile.channelId || null } : null,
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
      try { await p.send(acc, text, await this.token(userId, id), this.appFor(acc, id)); results[id] = 'sent'; }
      catch (e) { results[id] = e.message; }
    }
    return results;
  }
}
