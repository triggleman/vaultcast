import { LiveChat } from 'youtube-chat';
import { createRequire } from 'module';
import { PROVIDERS } from '../accounts/index.js';

// No API key needed: youtube-chat reads the same live-chat feed the YouTube website uses.
// When you're not live it waits and checks again every `retrySeconds`.
// Viewer count: read from the public watch page (no API quota). Logged in? The API is the backup.
// youtube-chat drops gifted-membership announcements, so read them from the raw chat data it fetches.
// Its request code looks parseChatData up on the parser module each time, so wrapping it here is enough.
let onGiftPurchase = null;
try {
  const parser = createRequire(import.meta.url)('youtube-chat/dist/parser.js');
  if (typeof parser.parseChatData === 'function' && !parser.parseChatData.__vc) {
    const orig = parser.parseChatData;
    const wrapped = data => {
      try {
        for (const a of data?.continuationContents?.liveChatContinuation?.actions || []) {
          const r = a?.addChatItemAction?.item?.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
          if (r) onGiftPurchase?.(r);
        }
      } catch (e) { console.warn('[youtube] gift parse:', e.message); }
      return orig(data);
    };
    wrapped.__vc = true;
    parser.parseChatData = wrapped;
  }
} catch (e) { console.warn('[youtube] gifted memberships not available:', e.message); }

/** A "Gifted 5 memberships" announcement → { id, name, avatar, channelId, count } */
export function parseGiftPurchase(r) {
  const h = r?.header?.liveChatSponsorshipsHeaderRenderer || {};
  const text = (h.primaryText?.runs || []).map(x => x.text || '').join('') || h.primaryText?.simpleText || '';
  const count = Number((text.replace(/[,.\s](?=\d{3}\b)/g, '').match(/\d+/) || [])[0]) || 1;
  const thumbs = h.authorPhoto?.thumbnails || [];
  return { id: r.id, name: (h.authorName?.simpleText || 'someone').replace(/^@/, ''), avatar: thumbs[thumbs.length - 1]?.url || null,
    channelId: r.authorExternalChannelId || null, count, ts: r.timestampUsec ? Number(r.timestampUsec) / 1000 : Date.now() };
}

async function youtubeViewers(videoId, accounts, userId) {
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' } });
    const html = await res.text();
    const m = html.match(/"originalViewCount":"(\d+)"/) || html.match(/"concurrentViewers":"(\d+)"/);
    if (m) return Number(m[1]);
  } catch {}
  try {
    const token = await accounts?.token(userId, 'youtube');
    if (!token) return null;
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`, { headers: { Authorization: `Bearer ${token}` } });
    const d = await r.json();
    const n = d.items?.[0]?.liveStreamingDetails?.concurrentViewers;
    return n != null ? Number(n) : null;
  } catch { return null; }
}

export default function youtube(hub, cfg, { accounts, userId } = {}) {
  let chat = null;
  let viewTimer = null;
  let retryTimer = null;
  let stopped = false;

  function target() {
    if (cfg.liveId) return { liveId: cfg.liveId };
    if (cfg.channelId) return { channelId: cfg.channelId };
    if (cfg.handle) return { handle: cfg.handle.startsWith('@') ? cfg.handle : '@' + cfg.handle };
    return null;
  }

  function scheduleRetry(reason) {
    if (stopped) return;
    const secs = cfg.retrySeconds || 60;
    hub.setStatus('youtube', 'offline', `${reason} — checking again in ${secs}s`);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, secs * 1000);
  }

  async function connect() {
    if (stopped) return;
    let id = target();

    // Finding your stream uses your handle / channel (no API quota). Logging in fills in your channel
    // automatically. The YouTube API is only used to SEND chat, because Google's daily quota is shared
    // by everyone using VaultCast.
    if (!id) return hub.setStatus('youtube', 'disabled', 'no handle / channel set');
    hub.setStatus('youtube', 'connecting', Object.values(id)[0]);

    chat = new LiveChat(id, 1500);
    chat.on('start', liveId => {
      hub.setStatus('youtube', 'connected', `live ${liveId}`);
      hub.ytLiveId = liveId;
      const poll = async () => hub.setViewers('youtube', await youtubeViewers(liveId, accounts, userId));
      clearInterval(viewTimer); poll(); viewTimer = setInterval(poll, 90_000);
    });
    chat.on('end', () => { chat = null; clearInterval(viewTimer); hub.setViewers('youtube', null); hub.ytLiveId = null; scheduleRetry('stream ended'); });
    chat.on('error', err => {
      const text = String(err?.message || err);
      // youtube-chat emits errors per poll; only surface them, don't spam reconnects
      if (hub.status.youtube?.state !== 'connected') return;
      console.warn('[youtube]', text);
    });

    const seenGifts = new Set();
    onGiftPurchase = r => {
      const g = parseGiftPurchase(r);
      if (!g.id || seenGifts.has(g.id)) return;
      seenGifts.add(g.id); if (seenGifts.size > 500) seenGifts.clear();
      hub.push({ platform: 'youtube', kind: 'event', sourceId: g.id, ts: g.ts,
        user: { id: g.channelId, name: g.name, avatar: g.avatar, roles: { member: true, sub: true } },
        text: '', event: { type: 'giftsub', label: `gifted ${g.count} membership${g.count === 1 ? '' : 's'}`, amount: g.count } });
    };

    chat.on('chat', item => {
      const parts = item.message.map(m => 'text' in m
        ? { type: 'text', text: m.text }
        : { type: 'emote', url: m.url, name: m.emojiText || m.alt });
      const base = {
        platform: 'youtube',
        sourceId: item.id,
        user: {
          id: item.author.channelId,
          name: item.author.name?.replace(/^@/, ''),
          avatar: item.author.thumbnail?.url,
          badges: item.author.badge ? [item.author.badge.label] : [],
          roles: { owner: item.isOwner, mod: item.isModerator, member: item.isMembership, sub: item.isMembership }
        },
        parts,
        ts: new Date(item.timestamp).getTime()
      };
      if (item.superchat) {
        hub.push({ ...base, kind: 'event', event: {
          type: 'superchat', label: `Super Chat ${item.superchat.amount}`,
          amount: item.superchat.amount, color: item.superchat.color
        }});
      } else if (item.isMembership && !parts.length) {
        hub.push({ ...base, kind: 'event', event: { type: 'member', label: 'became a member' } });
      } else {
        hub.push(base);
      }
    });

    try {
      const ok = await chat.start();
      if (!ok) { chat = null; scheduleRetry('not live'); }
    } catch (e) {
      chat = null; scheduleRetry(String(e?.message || e));
    }
  }

  return {
    start() { stopped = false; return connect(); },
    stop() { stopped = true; clearTimeout(retryTimer); clearInterval(viewTimer); hub.setViewers('youtube', null); try { chat?.stop(); } catch {} chat = null; }
  };
}
