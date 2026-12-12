import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';

/**
 * The hub is the middle of everything:
 *   connectors  -> hub.push(message) -> addon pipeline -> overlays + dashboard
 *
 * Unified message shape (what every connector produces):
 * {
 *   id, platform: 'twitch'|'youtube'|'kick'|'tiktok'|'test',
 *   kind: 'chat' | 'event',
 *   user: { id, name, color, avatar, badges: [string], roles: { owner, mod, vip, sub, member } },
 *   parts: [ { type: 'text', text } | { type: 'emote', url, name } ],
 *   text,                      // plain-text version of parts
 *   event: { type, label, amount }   // only when kind === 'event' (sub, gift, cheer, superchat, raid, follow…)
 *   tags: [string],            // little labels addons can add, e.g. 'FIRST'
 *   highlight: false,          // addons can set this to make the message pop
 *   ts
 * }
 */
export class Hub extends EventEmitter {
  constructor() {
    super();
    this.middleware = [];          // addon message handlers, run in order
    this.status = {};              // platform -> { state, detail, since }
    this.history = [];             // recent messages, replayed to new overlays
    this.historyLimit = 60;
    this.stats = { total: 0, byPlatform: {} };
    this.widgetState = {};         // addon name -> latest state, replayed to widgets when they connect
    this.viewers = {};             // platform -> live viewer count (null = not live / unknown)
  }

  static id() { return crypto.randomUUID(); }

  setStatus(platform, state, detail = '') {
    this.status[platform] = { state, detail, since: Date.now() };
    this.emit('status', { platform, ...this.status[platform] });
    const tag = { connected: '✔', connecting: '…', error: '✖', offline: '○', disabled: '-' }[state] || '?';
    console.log(`[${platform}] ${tag} ${state}${detail ? ' — ' + detail : ''}`);
  }

  /** Live viewer count for a platform (null when offline or unknown). */
  setViewers(platform, n) {
    const v = Number.isFinite(Number(n)) && n !== null ? Number(n) : null;
    if (this.viewers[platform] === v) return;
    this.viewers[platform] = v;
    this.broadcast('viewers', this.viewers);
  }

  use(fn) { this.middleware.push(fn); }

  async push(msg) {
    msg.id ??= Hub.id();
    msg.ts ??= Date.now();
    msg.kind ??= 'chat';
    msg.tags ??= [];
    msg.parts ??= [{ type: 'text', text: msg.text || '' }];
    msg.text ??= msg.parts.map(p => p.type === 'text' ? p.text : p.name).join('');
    msg.user ??= { name: 'unknown' };
    msg.user.roles ??= {};
    msg.user.badges ??= [];
    this.emit('incoming', msg);    // raw message, before any add-on can hide it (used for mod commands)

    for (const fn of this.middleware) {
      try {
        const out = await fn(msg);
        if (out === null || out === false) return;   // addon dropped it
        if (out && typeof out === 'object') msg = out;
      } catch (e) {
        console.error('[addon] message handler crashed:', e);
      }
    }

    this.stats.total++;
    this.stats.byPlatform[msg.platform] = (this.stats.byPlatform[msg.platform] || 0) + 1;
    this.history.push(msg);
    if (this.history.length > this.historyLimit) this.history.shift();
    this.emit('message', msg);
    this.broadcast('message', msg);
  }

  /** Remove messages from the overlay (mod deletes, bans, timeouts). */
  remove({ platform, messageId, userName }) {
    const match = m => m.platform === platform &&
      ((messageId && m.sourceId === messageId) ||
       (userName && (m.user.login || m.user.name || '').toLowerCase() === userName.toLowerCase()));
    const ids = this.history.filter(match).map(m => m.id);
    if (!ids.length) return;
    this.history = this.history.filter(m => !ids.includes(m.id));
    this.broadcast('remove', { ids });
  }

  /** Send anything to every overlay (addons use this for custom widgets / toasts). */
  broadcast(type, payload) {
    this.emit('broadcast', { type, payload });
  }
}
