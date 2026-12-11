import { LiveChat } from 'youtube-chat';
import { PROVIDERS } from '../accounts/index.js';

// No API key needed: youtube-chat reads the same live-chat feed the YouTube website uses.
// When you're not live it waits and checks again every `retrySeconds`.
export default function youtube(hub, cfg, { accounts, userId } = {}) {
  let chat = null;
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

    // Logged in? Ask YouTube directly whether you're live — faster and more reliable than guessing from your handle.
    if (!cfg.liveId && accounts) {
      try {
        const token = await accounts.token(userId, 'youtube');
        if (token) {
          const live = await PROVIDERS.youtube.findLive(token);
          if (!live) return scheduleRetry('not live (checked your account)');
          id = { liveId: live.videoId };
        }
      } catch (e) {
        console.warn('[youtube] account check failed, falling back to handle:', e.message);
      }
    }

    if (!id) return hub.setStatus('youtube', 'disabled', 'no handle / channel set');
    hub.setStatus('youtube', 'connecting', Object.values(id)[0]);

    chat = new LiveChat(id, 1500);
    chat.on('start', liveId => hub.setStatus('youtube', 'connected', `live ${liveId}`));
    chat.on('end', () => { chat = null; scheduleRetry('stream ended'); });
    chat.on('error', err => {
      const text = String(err?.message || err);
      // youtube-chat emits errors per poll; only surface them, don't spam reconnects
      if (hub.status.youtube?.state !== 'connected') return;
      console.warn('[youtube]', text);
    });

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
    stop() { stopped = true; clearTimeout(retryTimer); try { chat?.stop(); } catch {} chat = null; }
  };
}
