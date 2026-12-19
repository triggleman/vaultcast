import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Where your settings, logins and sounds are saved.
// Running from the folder: right here. Installed desktop app: your user folder (e.g. %APPDATA%/VaultCast),
// because the install folder is read-only and updates replace it.
export const DATA_DIR = process.env.VAULTCAST_DATA || ROOT;
export const IS_APP = !!process.env.VAULTCAST_DATA;
fs.mkdirSync(DATA_DIR, { recursive: true });
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

// VaultCast's login server (see auth-server/). It lets people log in with one click and no developer keys.
export const BUILTIN_AUTH_SERVER = 'https://vaultcast-auth.netlify.app';

export const DEFAULT_CONFIG = {
  port: 3000,
  authServer: '',           // blank = the built-in VaultCast login server. "off" = only use your own app keys.
  allowLan: false,          // true = other devices on your network can open the dashboard/overlay
  // Your developer app keys (Accounts → Developer app keys). Kept on this PC only.
  apps: {
    twitch: { clientId: '', clientSecret: '' },
    youtube: { clientId: '', clientSecret: '' },
    kick: { clientId: '', clientSecret: '' }
  },
  platforms: {
    // New installs start with no platforms added: the setup guide and Connections add the ones you use
    twitch: { enabled: false, channel: '' },
    youtube: { enabled: false, handle: '', channelId: '', liveId: '', retrySeconds: 60 },
    kick: {
      enabled: false,
      channel: '',
      chatroomId: '',
      pusherKey: '34bf7a0ff419a2a775b9',
      pusherCluster: 'us2'
    },
    tiktok: { enabled: false, username: '', retrySeconds: 60, showLikes: false, apiKey: '' },
    rumble: { enabled: false },
    x: { enabled: false, handle: '', url: '' }
  },
  addons: {}
};

function merge(base, extra) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = (typeof v === 'object' && v !== null && !Array.isArray(v) && typeof base[k] === 'object')
      ? merge(base[k], v)
      : v;
  }
  return out;
}

export function loadConfig() {
  let saved = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try { saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
    catch (e) { console.error('[config] config.json is not valid JSON, using defaults:', e.message); }
  }
  const cfg = merge(DEFAULT_CONFIG, saved);
  if (!fs.existsSync(CONFIG_PATH)) saveConfig(cfg);
  return cfg;
}

export function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}
