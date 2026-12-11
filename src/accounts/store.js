import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';

/**
 * Where logins (tokens) are kept.
 *
 * Today: one person, one file (data/accounts.json) on your own PC.
 * Later, for a public app: write a DatabaseStore with the same four methods
 * (get / set / remove / list) keyed by each signed-in user's id, and pass it to
 * AccountManager instead. Nothing else has to change.
 */
export class FileStore {
  constructor(file = path.join(DATA_DIR, 'data', 'accounts.json')) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8') || '{}') : {};
  }
  #save() { fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), { mode: 0o600 }); }
  async get(userId, platform) { return this.data[userId]?.[platform] || null; }
  async set(userId, platform, account) { (this.data[userId] ??= {})[platform] = account; this.#save(); }
  async remove(userId, platform) { if (this.data[userId]) { delete this.data[userId][platform]; this.#save(); } }
  async list(userId) { return { ...(this.data[userId] || {}) }; }
}
