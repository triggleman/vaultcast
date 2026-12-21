import WebSocket from 'ws';

// Kick chat runs on Pusher. Reading it needs no login — just the channel's numeric chatroom id.
// Kick emotes arrive inline as [emote:12345:emoteName]
const EMOTE_RE = /\[emote:(\d+):([^\]]+)\]/g;

function buildParts(content) {
  const parts = [];
  let last = 0;
  for (const m of content.matchAll(EMOTE_RE)) {
    if (m.index > last) parts.push({ type: 'text', text: content.slice(last, m.index) });
    parts.push({ type: 'emote', url: `https://files.kick.com/emotes/${m[1]}/fullsize`, name: m[2] });
    last = m.index + m[0].length;
  }
  if (last < content.length) parts.push({ type: 'text', text: content.slice(last) });
  return parts;
}

async function lookupChatroomId(channel) {
  // Kick sits behind Cloudflare, so this sometimes gets blocked. If it does,
  // paste the id into the dashboard yourself (see README → Kick).
  const res = await fetch(`https://kick.com/api/v2/channels/${channel}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 VaultCast', Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`Kick lookup blocked (HTTP ${res.status}) — set chatroomId manually`);
  const data = await res.json();
  return { chatroomId: data?.chatroom?.id, channelId: data?.id };
}

// Kick rotates its Pusher key now and then (Oct 2026: 32cbd69e… was retired). When Pusher refuses the
// key (error 4000-4099), ask Kick for the current one, the same way kick.com's own chat does.
const RETIRED_KEYS = new Set(['32cbd69e4b950bf97679', 'eb1d5f283081a78b932c']);
const CURRENT_KEY = { key: '34bf7a0ff419a2a775b9', cluster: 'us2' };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function findPusher(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return null;
  const key = obj.app_key || obj.appKey || obj.key, cluster = obj.cluster;
  if (typeof key === 'string' && typeof cluster === 'string') return { key, cluster };
  for (const v of Object.values(obj)) { const f = findPusher(v, depth + 1); if (f) return f; }
  return null;
}
async function discoverPusher() {
  const res = await fetch('https://web.kick.com/api/v1/realtime/connection', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA, Origin: 'https://kick.com', Referer: 'https://kick.com/' },
    body: JSON.stringify({ client: { id: 'vaultcast', type: 'web' }, capabilities: { accepted_providers: [{ provider: 'pusher' }] } })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const found = findPusher(await res.json());
  // these end up in the websocket address, so only accept plain values
  if (!found || !/^[a-z0-9]{10,40}$/i.test(found.key) || !/^[a-z0-9-]{2,12}$/i.test(found.cluster)) throw new Error('no pusher key in reply');
  return found;
}

export default function kick(hub, cfg) {
  let pusher = RETIRED_KEYS.has(cfg.pusherKey) || !cfg.pusherKey ? { ...CURRENT_KEY } : { key: cfg.pusherKey, cluster: cfg.pusherCluster || 'us2' };
  let lastDiscover = 0;
  const remember = () => {
    if (pusher.key === cfg.pusherKey && pusher.cluster === cfg.pusherCluster) return;
    cfg.pusherKey = pusher.key; cfg.pusherCluster = pusher.cluster;
    hub.emit('config-learned', { platform: 'kick', pusherKey: pusher.key, pusherCluster: pusher.cluster });
  };
  let ws = null;
  let stopped = false;
  let retry = null;
  let backoff = 2;

  async function connect() {
    if (stopped) return;
    if (!cfg.channel && !cfg.chatroomId) return hub.setStatus('kick', 'disabled', 'no channel set');
    hub.setStatus('kick', 'connecting', cfg.channel);

    let chatroomId = cfg.chatroomId, channelId = cfg.channelId;
    if (!chatroomId) {
      try { ({ chatroomId, channelId } = await lookupChatroomId(cfg.channel)); }
      catch (e) {
        hub.setStatus('kick', 'error', `${/blocked/.test(e.message) ? e.message : 'Kick lookup failed'} — paste your Chatroom ID, retrying in 60s`);
        retry = setTimeout(connect, 60_000);
        return;
      }
      if (!chatroomId) return hub.setStatus('kick', 'error', 'could not find chatroom id');
      cfg.chatroomId = String(chatroomId);   // remember it for next time (saved by the server)
      if (channelId) cfg.channelId = String(channelId);
      hub.emit('config-learned', { platform: 'kick', chatroomId: cfg.chatroomId, ...(channelId ? { channelId: cfg.channelId } : {}) });
    } else if (!channelId && cfg.channel) {
      // KICKs arrive on the channel's own feed, which needs the channel id (older setups only saved the chatroom id)
      try {
        ({ channelId } = await lookupChatroomId(cfg.channel));
        if (channelId) { cfg.channelId = String(channelId); hub.emit('config-learned', { platform: 'kick', channelId: cfg.channelId }); }
      } catch {}
    }

    const url = `wss://ws-${pusher.cluster}.pusher.com/app/${pusher.key}?protocol=7&client=js&version=8.4.0&flash=false`;
    // Look like the kick.com website (Kick's Pusher app may only accept its own origin)
    ws = new WebSocket(url, { headers: { Origin: 'https://kick.com', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 VaultCast' } });
    let lastClose = '';
    // Keep-alive: quiet chats otherwise get dropped
    const keepAlive = setInterval(() => { try { ws?.readyState === 1 && ws.send(JSON.stringify({ event: 'pusher:ping', data: {} })); } catch {} }, 60_000);

    // Short memory of events already shown, since some arrive on two feeds
    const recentKeys = new Map();
    const seen = key => {
      const now = Date.now();
      for (const [k, t] of recentKeys) if (now - t > 15_000) recentKeys.delete(k);
      if (recentKeys.has(key)) return true;
      recentKeys.set(key, now); return false;
    };

    ws.on('message', raw => {
      let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
      const data = typeof msg.data === 'string' ? safeJSON(msg.data) : msg.data;

      switch (msg.event) {
        case 'pusher:connection_established':
          // Chat, subs and bans come on chatrooms.<id>.v2, gifted subs on chatroom_<id>, KICKs on channel_<channel id>
          for (const channel of [`chatrooms.${chatroomId}.v2`, `chatroom_${chatroomId}`, ...(channelId ? [`channel_${channelId}`] : [])])
            ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel } }));
          break;
        case 'pusher_internal:subscription_succeeded':
          backoff = 2;
          remember();
          hub.setStatus('kick', 'connected', `${cfg.channel} (room ${chatroomId})`);
          break;
        case 'pusher:ping':
          ws.send(JSON.stringify({ event: 'pusher:pong', data: {} }));
          break;
        case 'pusher:error':
          lastClose = `${data?.code || ''} ${data?.message || 'pusher error'}`.trim();
          hub.setStatus('kick', 'error', lastClose);
          break;
        case 'App\\Events\\ChatMessageEvent': {
          if (msg.channel && !msg.channel.endsWith('.v2')) break;   // chat only comes on the .v2 feed
          const s = data.sender || {};
          const badges = (s.identity?.badges || []).map(b => b.type);
          hub.push({
            platform: 'kick',
            sourceId: data.id,
            user: {
              id: s.id, login: s.slug, name: s.username, color: s.identity?.color || null, badges,
              roles: {
                owner: badges.includes('broadcaster'), mod: badges.includes('moderator'),
                vip: badges.includes('vip') || badges.includes('og'), sub: badges.includes('subscriber') || badges.includes('founder')
              }
            },
            parts: buildParts(data.content || ''),
            ts: data.created_at ? Date.parse(data.created_at) : Date.now()
          });
          break;
        }
        case 'App\\Events\\MessageDeletedEvent':
          hub.remove({ platform: 'kick', messageId: data?.message?.id });
          break;
        case 'App\\Events\\UserBannedEvent':
          hub.remove({ platform: 'kick', userName: data?.user?.slug || data?.user?.username });
          break;
        case 'App\\Events\\SubscriptionEvent':
          if (seen(`sub|${data.username}|${data.months || 1}`)) break;
          hub.push({ platform: 'kick', kind: 'event', user: { name: data.username },
            text: '', event: { type: 'sub', label: `subscribed · ${data.months || 1} months` } });
          break;
        case 'App\\Events\\GiftedSubscriptionsEvent': {
          // It can arrive on more than one feed; count it once
          const key = `${data.gifter_username}|${(data.gifted_usernames || []).join(',')}`;
          if (seen(key)) break;
          hub.push({ platform: 'kick', kind: 'event', user: { name: data.gifter_username },
            text: '', event: { type: 'giftsub', label: `gifted ${data.gifted_usernames?.length || 1} subs`, amount: data.gifted_usernames?.length || 1 } });
          break;
        }
        case 'KicksGifted': {
          // KICKs: Kick's tips, about a cent each, so they count like bits (alerts, hype train, credits, revenue)
          const amount = Number(data?.gift?.amount) || 0;
          if (!amount || seen(`kicks|${data?.gift?.gift_id || ''}|${data?.sender?.username || ''}|${amount}|${data?.created_at || ''}`)) break;
          hub.push({ platform: 'kick', kind: 'event', user: { name: data?.sender?.username || 'someone', color: data?.sender?.identity?.color || null },
            text: String(data?.message || ''), event: { type: 'cheer', label: `sent ${amount.toLocaleString('en-US')} KICKs${data?.gift?.name ? ' · ' + data.gift.name : ''}`, amount, kicks: true } });
          break;
        }
      }
    });

    ws.on('close', (code, reason) => {
      clearInterval(keepAlive);
      ws = null;
      if (stopped) return;
      const why = lastClose || [code, reason?.toString()].filter(Boolean).join(' ');
      // Key refused (Kick rotated it): ask Kick for the current one, at most once a minute
      if (/^40\d\d\b/.test(why) && Date.now() - lastDiscover > 60_000) {
        lastDiscover = Date.now();
        hub.setStatus('kick', 'connecting', 'Kick changed its chat key, getting the new one…');
        discoverPusher()
          .then(p => { console.log(`[kick] new chat key ${p.key} (${p.cluster})`); pusher = p; })
          .catch(e => { console.log(`[kick] couldn't get the new key (${e.message}), using the built-in one`); if (pusher.key !== CURRENT_KEY.key) pusher = { ...CURRENT_KEY }; })
          .finally(() => { if (!stopped) retry = setTimeout(connect, 500); });
        return;
      }
      console.log(`[kick] connection closed${why ? ' (' + why + ')' : ''}`);
      hub.setStatus('kick', 'connecting', `reconnecting in ${backoff}s${why ? ' · last close: ' + why : ''}`);
      retry = setTimeout(connect, backoff * 1000);
      backoff = Math.min(backoff * 2, 60);
    });
    ws.on('unexpected-response', (req, res) => { lastClose = `HTTP ${res.statusCode} from Kick chat server`; });
    ws.on('error', e => { lastClose = lastClose || e.message; hub.setStatus('kick', 'error', e.message); });
  }

  return {
    start() { stopped = false; return connect(); },
    stop() { stopped = true; clearTimeout(retry); try { ws?.close(); } catch {} ws = null; }
  };
}

function safeJSON(s) { try { return JSON.parse(s); } catch { return {}; } }
