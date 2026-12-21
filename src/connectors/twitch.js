import tmi from 'tmi.js';

const EMOTE_URL = id => `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0`;

// Twitch gives emote positions as code-point ranges: { "25": ["0-4", "12-16"] }
function buildParts(text, emotes) {
  if (!emotes) return [{ type: 'text', text }];
  const chars = Array.from(text);
  const ranges = [];
  for (const [id, spots] of Object.entries(emotes)) {
    for (const s of spots) {
      const [a, b] = s.split('-').map(Number);
      ranges.push({ a, b, id });
    }
  }
  ranges.sort((x, y) => x.a - y.a);
  const parts = [];
  let i = 0;
  for (const r of ranges) {
    if (r.a > i) parts.push({ type: 'text', text: chars.slice(i, r.a).join('') });
    parts.push({ type: 'emote', url: EMOTE_URL(r.id), name: chars.slice(r.a, r.b + 1).join('') });
    i = r.b + 1;
  }
  if (i < chars.length) parts.push({ type: 'text', text: chars.slice(i).join('') });
  return parts;
}

function userFrom(tags) {
  const badges = Object.keys(tags.badges || {});
  return {
    id: tags['user-id'],
    login: tags.username,
    name: tags['display-name'] || tags.username,
    color: tags.color || null,
    badges,
    roles: {
      owner: badges.includes('broadcaster'),
      mod: !!tags.mod || badges.includes('moderator'),
      vip: badges.includes('vip'),
      sub: !!tags.subscriber || badges.includes('subscriber') || badges.includes('founder')
    }
  };
}

export default function twitch(hub, cfg) {
  let client = null;

  async function start() {
    if (!cfg.channel) return hub.setStatus('twitch', 'disabled', 'no channel set');
    hub.setStatus('twitch', 'connecting', cfg.channel);
    // Anonymous, read-only login: no token needed to read chat.
    client = new tmi.Client({
      connection: { secure: true, reconnect: true },
      logger: { info() {}, warn() {}, error() {} },   // keep the console clean; status shows on the dashboard
      channels: [cfg.channel]
    });

    client.on('connected', () => hub.setStatus('twitch', 'connected', `#${cfg.channel}`));
    client.on('disconnected', reason => hub.setStatus('twitch', 'error', reason));
    client.on('reconnect', () => hub.setStatus('twitch', 'connecting', 'reconnecting'));

    client.on('message', (channel, tags, text) => {
      hub.push({
        platform: 'twitch', sourceId: tags.id, user: userFrom(tags),
        parts: buildParts(text, tags.emotes), text,
        action: tags['message-type'] === 'action',
        firstMessage: tags['first-msg'] === true || tags['first-msg'] === '1'
      });
    });

    client.on('cheer', (channel, tags, text) => {
      hub.push({
        platform: 'twitch', kind: 'event', sourceId: tags.id, user: userFrom(tags),
        parts: buildParts(text, tags.emotes), text,
        event: { type: 'cheer', label: `cheered ${tags.bits} bits`, amount: Number(tags.bits) }
      });
    });

    const subEvent = (tags, label, text = '', amount = 1, type = 'sub') => hub.push({
      platform: 'twitch', kind: 'event', user: userFrom(tags), text: text || '',
      parts: buildParts(text || '', tags.emotes), event: { type, label, amount, ...subPlan(tags) }
    });
    // Sub tier, for the revenue estimate: 'Prime', '1000', '2000' or '3000'
    const subPlan = tags => {
      const plan = String(tags['msg-param-sub-plan'] || '');
      return plan === 'Prime' ? { prime: true, tier: 1 } : { tier: plan === '3000' ? 3 : plan === '2000' ? 2 : 1 };
    };
    client.on('subscription', (ch, user, method, text, tags) =>
      subEvent(tags, `subscribed${method?.prime ? ' with Prime' : ''}`, text));
    client.on('resub', (ch, user, months, text, tags) =>
      subEvent(tags, `resubscribed · ${tags['msg-param-cumulative-months'] || months} months`, text));
    client.on('subgift', (ch, user, streak, recipient, methods, tags) =>
      { if (!tags['msg-param-community-gift-id']) subEvent(tags, `gifted a sub to ${recipient}`, '', 1, 'giftsub'); });
    client.on('submysterygift', (ch, user, count, methods, tags) =>
      subEvent(tags, `gifted ${count} subs to the community`, '', Number(count) || 1, 'giftsub'));
    client.on('raided', (ch, user, viewers) => hub.push({
      platform: 'twitch', kind: 'event', user: { name: user },
      text: '', event: { type: 'raid', label: `raided with ${viewers} viewers`, amount: viewers }
    }));

    // Mod actions: pull deleted / banned messages off the overlay
    client.on('messagedeleted', (ch, user, msg, tags) =>
      hub.remove({ platform: 'twitch', messageId: tags['target-msg-id'] }));
    client.on('ban', (ch, user) => hub.remove({ platform: 'twitch', userName: user }));
    client.on('timeout', (ch, user) => hub.remove({ platform: 'twitch', userName: user }));

    try { await client.connect(); }
    catch (e) { hub.setStatus('twitch', 'error', String(e)); }
  }

  async function stop() {
    if (client) { try { await client.disconnect(); } catch {} client = null; }
  }

  return { start, stop };
}
