import { ytQuota } from './ytquota.js';
// Moderation from VaultCast: delete a message, time someone out, ban or unban them.
// Works on Twitch, Kick and YouTube with the account you're logged in with (it must be the
// broadcaster or a moderator of that channel). TikTok and Rumble have no moderation API.
import { PROVIDERS } from './accounts/index.js';

async function call(url, { method = 'GET', token, headers = {}, body } = {}) {
  const res = await fetch(url, {
    method,
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = {}; try { data = text ? JSON.parse(text) : {}; } catch {}
  if (!res.ok) {
    const msg = data?.error?.message || data.message || data.error || `HTTP ${res.status}`;
    const err = new Error((res.status === 401 || res.status === 403) && !/quota/i.test(msg)
      ? `${msg}. Log out and back in on this platform to allow moderation (and make sure you're a mod there).` : msg);
    err.status = res.status; throw err;
  }
  return data;
}

export class Moderation {
  constructor({ accounts, userId, config, hub }) { Object.assign(this, { accounts, userId, config, hub }); this.idCache = {}; }

  async login(platform) {
    const acc = await this.accounts.get(this.userId, platform);
    if (!acc) throw new Error(`Log in with ${PROVIDERS[platform]?.label || platform} first (Connections page).`);
    return { acc, token: await this.accounts.token(this.userId, platform), app: this.accounts.appFor(acc, platform) };
  }

  /** action: delete | timeout | ban | unban.  target: { platform, messageId, userId, userName, seconds, text } */
  async run(action, t) {
    const fn = { twitch: this.twitch, kick: this.kick, youtube: this.youtube }[t.platform];
    if (!fn) throw new Error(`${t.platform} doesn't let apps moderate chat. Use its own app or website.`);
    const out = await fn.call(this, action, t);
    if (action !== 'unban') this.hub.remove(action === 'delete'
      ? { platform: t.platform, messageId: t.messageId } : { platform: t.platform, userName: t.userLogin || t.userName });
    return out;
  }

  // ── Twitch (Helix) ──
  async twitch(action, t) {
    const { acc, token, app } = await this.login('twitch');
    const H = { 'Client-Id': app.clientId };
    const me = acc.profile.id;
    const channel = (this.config.platforms.twitch?.channel || acc.profile.login || '').toLowerCase();
    let bid = me;
    if (channel && channel !== acc.profile.login?.toLowerCase()) {
      bid = this.idCache['tw:' + channel] ||= (await call(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(channel)}`, { token, headers: H })).data?.[0]?.id;
    }
    const q = `broadcaster_id=${bid}&moderator_id=${me}`;
    if (action === 'delete') return call(`https://api.twitch.tv/helix/moderation/chat?${q}&message_id=${encodeURIComponent(t.messageId)}`, { method: 'DELETE', token, headers: H });
    if (!t.userId) throw new Error('No Twitch user id on this message.');
    if (action === 'unban') return call(`https://api.twitch.tv/helix/moderation/bans?${q}&user_id=${encodeURIComponent(t.userId)}`, { method: 'DELETE', token, headers: H });
    const data = { user_id: String(t.userId), reason: 'VaultCast' };
    if (action === 'timeout') data.duration = Math.min(1209600, Math.max(1, Number(t.seconds) || 600));
    return call(`https://api.twitch.tv/helix/moderation/bans?${q}`, { method: 'POST', token, headers: H, body: { data } });
  }

  // ── Kick (official API) ──
  async kick(action, t) {
    const { acc, token } = await this.login('kick');
    const API = 'https://api.kick.com/public/v1';
    if (action === 'delete') return call(`${API}/chat/${encodeURIComponent(t.messageId)}`, { method: 'DELETE', token });
    if (!t.userId) throw new Error('No Kick user id on this message.');
    const body = { broadcaster_user_id: Number(acc.profile.broadcasterId), user_id: Number(t.userId) };
    if (action === 'unban') return call(`${API}/moderation/bans`, { method: 'DELETE', token, body });
    body.reason = 'VaultCast';
    if (action === 'timeout') body.duration = Math.min(10080, Math.max(1, Math.round((Number(t.seconds) || 600) / 60)));   // minutes
    return call(`${API}/moderation/bans`, { method: 'POST', token, body });
  }

  // ── YouTube (Data API; each action uses some of the daily quota) ──
  async youtube(action, t) {
    return ytQuota.run(() => this.youtubeCall(action, t));
  }
  async youtubeCall(action, t) {
    const { token } = await this.login('youtube');
    const API = 'https://www.googleapis.com/youtube/v3';
    const live = await PROVIDERS.youtube.findLive(token);
    if (!live?.liveChatId) throw new Error("You're not live on YouTube right now.");
    if (action === 'delete') {
      try { return await call(`${API}/liveChat/messages?id=${encodeURIComponent(t.messageId)}`, { method: 'DELETE', token }); }
      catch (e) {
        // The chat reader's message id can differ from the API's: find the message in the API's list instead
        const list = await call(`${API}/liveChat/messages?part=snippet,authorDetails&maxResults=200&liveChatId=${encodeURIComponent(live.liveChatId)}`, { token });
        const hit = [...(list.items || [])].reverse().find(m => m.authorDetails?.channelId === t.userId &&
          (!t.text || (m.snippet?.displayMessage || '').trim() === String(t.text).trim()));
        if (!hit) throw e;
        return call(`${API}/liveChat/messages?id=${encodeURIComponent(hit.id)}`, { method: 'DELETE', token });
      }
    }
    if (!t.userId) throw new Error('No YouTube channel id on this message.');
    if (action === 'unban') throw new Error('Unban YouTube users from YouTube Studio (Settings → Community).');
    const snippet = { liveChatId: live.liveChatId, type: action === 'timeout' ? 'temporary' : 'permanent', bannedUserDetails: { channelId: t.userId } };
    if (action === 'timeout') snippet.banDurationSeconds = Math.max(1, Number(t.seconds) || 600);
    return call(`${API}/liveChat/bans?part=snippet`, { method: 'POST', token, body: { snippet } });
  }
}
