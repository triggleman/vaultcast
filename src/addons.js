import { plus } from './plus.js';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, DATA_DIR, IS_APP } from './config.js';

// Built-in add-ons ship with the app; in the desktop app you can also drop your own into <your data folder>/addons
const ADDON_DIRS = [path.join(ROOT, 'addons'), ...(IS_APP ? [path.join(DATA_DIR, 'addons')] : [])];
if (IS_APP) fs.mkdirSync(path.join(DATA_DIR, 'addons'), { recursive: true });

/**
 * Loads every folder in /addons that has an index.js.
 * Re-running load() (e.g. after saving settings in the dashboard) reloads them fresh,
 * so you can edit an add-on and hit "Reload add-ons" without restarting the server.
 */
export class AddonManager {
  constructor(hub, config) {
    this.hub = hub;
    this.config = config;
    this.loaded = [];      // { name, title, description, enabled, settings, error }
    this.teardowns = [];
    this.actions = {};     // addon -> { actionName: fn }  (called from the dashboard)
  }

  async load() {
    for (const t of this.teardowns) { try { await t(); } catch {} }
    this.teardowns = [];
    this.hub.middleware = [];
    this.hub.widgetState = {};
    this.actions = {};
    this.loaded = [];

    const found = new Map();   // folder name -> full path (your own add-on with the same name overrides the built-in)
    for (const dir of ADDON_DIRS) {
      if (!fs.existsSync(dir)) continue;
      for (const d of fs.readdirSync(dir, { withFileTypes: true }))
        if (d.isDirectory() && !d.name.startsWith('_') && fs.existsSync(path.join(dir, d.name, 'index.js'))) found.set(d.name, path.join(dir, d.name));
    }
    const folders = [...found.keys()].sort();

    for (const folder of folders) {
      const entry = { name: folder, title: folder, description: '', enabled: false, settings: {}, error: null };
      this.loaded.push(entry);
      try {
        const url = pathToFileURL(path.join(found.get(folder), 'index.js')).href + `?v=${Date.now()}`;
        const mod = (await import(url)).default;
        if (!mod || typeof mod.setup !== 'function') throw new Error('index.js must export default { setup(ctx) }');

        const saved = this.config.addons[folder] || {};
        entry.title = mod.name || folder;
        entry.description = mod.description || '';
        entry.enabled = saved.enabled ?? (mod.enabledByDefault !== false);
        entry.settings = { ...(mod.defaults || {}), ...(saved.settings || {}) };
        this.config.addons[folder] = { enabled: entry.enabled, settings: entry.settings };
        if (!entry.enabled) continue;

        const ctx = this.makeContext(folder, entry.settings);
        const teardown = await mod.setup(ctx);
        if (typeof teardown === 'function') this.teardowns.push(teardown);
        console.log(`[addons] loaded ${entry.title}`);
      } catch (e) {
        entry.error = e.message;
        console.error(`[addons] ${folder} failed:`, e.message);
      }
    }
  }

  async runAction(name, action, body) {
    const fn = this.actions[name]?.[action];
    if (!fn) throw new Error(`No action "${action}" on add-on "${name}" (is it turned on?)`);
    return fn(body || {});
  }

  makeContext(name, settings) {
    const hub = this.hub;
    const storeFile = path.join(DATA_DIR, 'data', 'addons', `${name}.json`);
    let stored = null;
    const actions = this.actions[name] = {};
    return {
      name,
      settings,
      /** Change some settings and save them, without reloading every add-on (live tweaks from the dashboard). */
      saveSettings: patch => { Object.assign(settings, patch); this.onSave?.(); },
      /** Run on every message before it hits the overlay. Return the message, or null to hide it. */
      onMessage: fn => hub.use(fn),
      /** See every message first, even ones another add-on will hide (e.g. "!pin" mod commands). */
      onIncoming: fn => { hub.on('incoming', fn); this.teardowns.push(() => hub.off('incoming', fn)); },
      /** Let the dashboard call this add-on: POST /api/addon/<name>/<action> */
      action: (actionName, fn) => { actions[actionName] = fn; },
      /** Widget state: saved in memory and sent to widget pages now and whenever they (re)connect. */
      setState: state => { hub.widgetState[name] = state; hub.broadcast(`addon:${name}:state`, state); },
      /** Small persistent storage that survives restarts (data/addons/<name>.json). */
      store: {
        get() {
          if (stored === null) {
            try { stored = JSON.parse(fs.readFileSync(storeFile, 'utf8')); } catch { stored = {}; }
          }
          return stored;
        },
        save(data) {
          stored = data;
          fs.mkdirSync(path.dirname(storeFile), { recursive: true });
          fs.writeFileSync(storeFile, JSON.stringify(data, null, 2));
        }
      },
      /** Listen to finished messages (after all add-ons ran) — good for stats, logging, sounds. */
      onFinal: fn => { hub.on('message', fn); this.teardowns.push(() => hub.off('message', fn)); },
      /** Pop a banner on the overlay. */
      toast: ({ title = '', text = '', duration = 6, style = 'gold' } = {}) =>
        hub.broadcast('toast', { title, text, duration, style }),
      /** Send any custom event to overlays (handle it in your own overlay page). */
      broadcast: (type, payload) => hub.broadcast(`addon:${name}:${type}`, payload),
      /** Put a system message straight into the chat feed. */
      say: (text, extra = {}) => hub.push({ platform: 'system', kind: 'event', user: { name: extra.from || 'VaultCast' },
        text, event: { type: 'system', label: extra.label || '' }, ...extra }),
      /** Reply in the chat a message came from (needs that account logged in under Connections). */
      reply: (msg, text) => hub.sendChat ? hub.sendChat(msg.platform, text) : Promise.resolve({}),
      /** Post to one platform's chat, or 'all' logged-in platforms. */
      sendChat: (platform, text) => hub.sendChat ? hub.sendChat(platform, text) : Promise.resolve({}),
      log: (...a) => console.log(`[${name}]`, ...a),
      /** VaultCast's settings (read-only use: platform channels and handles). */
      config: this.config,
      plus,
      hub
    };
  }
}
