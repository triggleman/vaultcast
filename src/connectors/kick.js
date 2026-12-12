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

// Pusher clusters to try if Kick moves its chat (error 4001 = "app key not in this cluster")
const CLUSTERS = ['us2', 'mt1', 'us3', 'eu', 'ap1', 'ap2', 'ap3', 'ap4', 'sa1'];

export default function kick(hub, cfg) {
  let cluster = cfg.pusherCluster || 'us2';
  const tried = new Set();
  let ws = null;
  let stopped = false;
  let retry = null;
  let backoff = 2;

  async function connect() {
    if (stopped) return;
    if (!cfg.channel && !cfg.chatroomId) return hub.setStatus('kick', 'disabled', 'no channel set');
    hub.setStatus('kick', 'connecting', cfg.channel);

    let chatroomId = cfg.chatroomId;
    if (!chatroomId) {
      try { ({ chatroomId } = await lookupChatroomId(cfg.channel)); }
      catch (e) {
        hub.setStatus('kick', 'error', `${/blocked/.test(e.message) ? e.message : 'Kick lookup failed'} — paste your Chatroom ID, retrying in 60s`);
        retry = setTimeout(connect, 60_000);
        return;
      }
      if (!chatroomId) return hub.setStatus('kick', 'error', 'could not find chatroom id');
      cfg.chatroomId = String(chatroomId);   // remember it for next time (saved by the server)
      hub.emit('config-learned', { platform: 'kick', chatroomId: cfg.chatroomId });
    }

    const url = `wss://ws-${cluster}.pusher.com/app/${cfg.pusherKey}?protocol=7&client=js&version=8.4.0&flash=false`;
    // Look like the kick.com website (Kick's Pusher app may only accept its own origin)
    ws = new WebSocket(url, { headers: { Origin: 'https://kick.com', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 VaultCast' } });
    let lastClose = '';
    // Keep-alive: quiet chats otherwise get dropped
    const keepAlive = setInterval(() => { try { ws?.readyState === 1 && ws.send(JSON.stringify({ event: 'pusher:ping', data: {} })); } catch {} }, 60_000);

    ws.on('message', raw => {
      let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
      const data = typeof msg.data === 'string' ? safeJSON(msg.data) : msg.data;

      switch (msg.event) {
        case 'pusher:connection_established':
          ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: `chatrooms.${chatroomId}.v2` } }));
          break;
        case 'pusher_internal:subscription_succeeded':
          backoff = 2; tried.clear();
          if (cluster !== cfg.pusherCluster) {             // found Kick's new home: remember it
            cfg.pusherCluster = cluster;
            hub.emit('config-learned', { platform: 'kick', pusherCluster: cluster });
          }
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
          hub.push({ platform: 'kick', kind: 'event', user: { name: data.username },
            text: '', event: { type: 'sub', label: `subscribed · ${data.months || 1} months` } });
          break;
        case 'App\\Events\\GiftedSubscriptionsEvent':
          hub.push({ platform: 'kick', kind: 'event', user: { name: data.gifter_username },
            text: '', event: { type: 'giftsub', label: `gifted ${data.gifted_usernames?.length || 1} subs`, amount: data.gifted_usernames?.length || 1 } });
          break;
      }
    });

    ws.on('close', (code, reason) => {
      clearInterval(keepAlive);
      ws = null;
      if (stopped) return;
      const why = lastClose || [code, reason?.toString()].filter(Boolean).join(' ');
      // Wrong cluster: hop straight to the next one instead of waiting
      if (/^4001\b/.test(why) || code === 4001) {
        tried.add(cluster);
        const next = CLUSTERS.find(c => !tried.has(c));
        if (next) {
          console.log(`[kick] not on cluster ${cluster}, trying ${next}`);
          hub.setStatus('kick', 'connecting', `finding Kick's chat server (trying ${next})…`);
          cluster = next; retry = setTimeout(connect, 300); return;
        }
        tried.clear();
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
