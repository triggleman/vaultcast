// Anonymous usage count: once a day while VaultCast is open, tell the VaultCast server
// "a copy is open, this version, this kind of computer". Nothing else is sent: no names,
// channels, chat, logins or settings. The id is a random number made on this computer,
// so the same copy is counted once a day. Turn it off in Settings → General.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, IS_APP, BUILTIN_AUTH_SERVER } from './config.js';

const DAY = 24 * 60 * 60 * 1000;

export function installId() {
  const file = path.join(DATA_DIR, 'install-id');
  try {
    const id = fs.readFileSync(file, 'utf8').trim();
    if (/^[a-f0-9]{32}$/.test(id)) return id;
  } catch {}
  const id = crypto.randomBytes(16).toString('hex');
  try { fs.writeFileSync(file, id); } catch {}
  return id;
}

export function startUsagePing({ config, version }) {
  // Only the installed app counts (not copies run from source while developing)
  if (!IS_APP && !process.env.VAULTCAST_PING) return () => {};
  const id = installId();
  const os = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform] || 'other';
  const url = (process.env.VAULTCAST_PING || BUILTIN_AUTH_SERVER) + '/ping';
  const send = async () => {
    if (config.usagePing === false) return;
    try {
      await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, v: version, os }), signal: AbortSignal.timeout(10000)
      });
    } catch {}
  };
  const first = setTimeout(send, 60 * 1000);
  const every = setInterval(send, DAY);
  return () => { clearTimeout(first); clearInterval(every); };
}
