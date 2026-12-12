// Import chat commands from other bots, using their public command lists (no login needed).
//   Nightbot:        api.nightbot.tv  (the data behind nightbot.tv/t/<channel>/commands)
//   StreamElements:  api.streamelements.com (the data behind streamelements.com/<channel>/commands)
// Anything else (Fossabot, Streamlabs, Moobot…) can be pasted in the dashboard as a list.

const UA = { 'User-Agent': 'VaultCast (command import)', Accept: 'application/json' };
async function getJSON(url, headers = {}) {
  const res = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(10000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data?.message || `HTTP ${res.status}`); e.status = res.status; throw e; }
  return data;
}

// Turn each bot's variables into VaultCast's ({user}, {platform}). Anything else is reported as unsupported.
export function convertReply(text) {
  let t = String(text || '');
  t = t.replace(/\$\((?:user|touser|user\.name|sender)\)/gi, '{user}')          // Nightbot
       .replace(/\$\{(?:user|sender|source|touser|user\.name)\}/gi, '{user}');   // StreamElements
  const unsupported = [...new Set(t.match(/\$\([^)]*\)?|\$\{[^}]*\}/g) || [])].map(v => v.length > 30 ? v.slice(0, 30) + '…' : v);
  return { text: t, unsupported };
}
const clean = name => { let n = String(name || '').trim().toLowerCase().replace(/\s+/g, ''); if (n && !n.startsWith('!')) n = '!' + n; return n; };
function make(name, reply, cooldown, modOnly, enabled = true) {
  const { text, unsupported } = convertReply(reply);
  return { cmd: clean(name), response: text, cooldown: Math.max(0, Math.round(Number(cooldown) || 0)), modOnly: !!modOnly,
    enabled: enabled && !unsupported.length,                 // commands that need a feature VaultCast lacks come in switched off
    note: unsupported.length ? `uses ${unsupported.join(', ')} which VaultCast doesn't support yet` : '' };
}

async function nightbot(channel) {
  const name = channel.trim().replace(/^@/, '').toLowerCase();
  let chan, reached = false;
  for (const p of ['t', 'y', 'k']) {                 // Twitch, YouTube, Kick channels on Nightbot
    try { chan = (await getJSON(`https://api.nightbot.tv/1/channels/${p}/${encodeURIComponent(name)}`)).channel; reached = true; if (chan?._id) break; }
    catch (e) { if (e.status) reached = true; }
  }
  if (!reached) throw new Error("Couldn't reach Nightbot. Check your internet connection and try again.");
  if (!chan?._id) throw new Error(`Couldn't find "${name}" on Nightbot. Check the name, or use Paste a list.`);
  const data = await getJSON('https://api.nightbot.tv/1/commands', { 'Nightbot-Channel': chan._id });
  return (data.commands || []).map(c => make(c.name, c.message, c.coolDown, ['moderator', 'owner'].includes(c.userLevel)));
}

async function streamelements(channel) {
  const name = channel.trim().replace(/^@/, '');
  let chan;
  try { chan = await getJSON(`https://api.streamelements.com/kappa/v2/channels/${encodeURIComponent(name)}`); }
  catch (e) { throw new Error(e.status ? `Couldn't find "${name}" on StreamElements. Check the name, or use Paste a list.` : "Couldn't reach StreamElements. Check your internet connection and try again."); }
  let list;
  try { list = await getJSON(`https://api.streamelements.com/kappa/v2/bot/commands/${chan._id}/public`); }
  catch (e) { throw new Error(`StreamElements didn't share the command list (${e.message}). Use Paste a list instead: copy them from streamelements.com/${name}/commands.`); }
  return (Array.isArray(list) ? list : list.commands || []).map(c =>
    make(c.command, c.reply, c.cooldown?.global ?? c.cooldown, Number(c.accessLevel) >= 500, c.enabled !== false));
}

export async function importCommands(source, channel) {
  if (!channel?.trim()) throw new Error('Type the channel name you use on that bot.');
  const out = source === 'nightbot' ? await nightbot(channel) : source === 'streamelements' ? await streamelements(channel) : null;
  if (!out) throw new Error('Unknown source');
  return out.filter(c => c.cmd.length > 1 && c.response);
}
