import { form, json, qs } from './http.js';
import { ytQuota } from '../../ytquota.js';

const API = 'https://www.googleapis.com/youtube/v3';
let liveCache = { at: 0, value: null };

export default {
  id: 'youtube',
  label: 'YouTube',
  kind: 'oauth',
  setupUrl: 'https://console.cloud.google.com/apis/credentials',
  scopes: ['https://www.googleapis.com/auth/youtube.force-ssl'],
  usePkce: true,

  authorizeUrl({ clientId, redirectUri, state, challenge }) {
    return 'https://accounts.google.com/o/oauth2/v2/auth?' + qs({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: this.scopes.join(' '),
      state, access_type: 'offline', prompt: 'consent', code_challenge: challenge, code_challenge_method: 'S256'
    });
  },
  exchange({ clientId, clientSecret, code, redirectUri, verifier }) {
    return form('https://oauth2.googleapis.com/token', {
      client_id: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code',
      redirect_uri: redirectUri, code_verifier: verifier
    });
  },
  refresh({ clientId, clientSecret, refreshToken }) {
    return form('https://oauth2.googleapis.com/token', {
      client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token'
    });
  },
  async profile(token) {
    const { items = [] } = await json(`${API}/channels?part=snippet&mine=true`, { token });
    const c = items[0];
    if (!c) throw new Error('This Google account has no YouTube channel');
    return { id: c.id, login: c.snippet.customUrl || c.id, name: c.snippet.title,
      avatar: c.snippet.thumbnails?.default?.url, channel: c.snippet.customUrl || '', channelId: c.id };
  },

  /** Your current live broadcast (video id + chat id), or null. Cached for a minute to save API quota. */
  async findLive(token) {
    if (Date.now() - liveCache.at < 60_000) return liveCache.value;
    const { items = [] } = await json(`${API}/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=1`, { token });
    const b = items[0];
    liveCache = { at: Date.now(), value: b ? { videoId: b.id, liveChatId: b.snippet.liveChatId } : null };
    return liveCache.value;
  },
  async send(account, text, token) {
    ytQuota.check();
    const live = await ytQuota.run(() => this.findLive(token));
    if (!live?.liveChatId) throw new Error('No active YouTube live stream');
    await ytQuota.run(() => json(`${API}/liveChat/messages?part=snippet`, {
      method: 'POST', token,
      body: { snippet: { liveChatId: live.liveChatId, type: 'textMessageEvent', textMessageDetails: { messageText: text } } }
    }));
  },
  async revoke(token) {
    await form('https://oauth2.googleapis.com/revoke', { token }).catch(() => {});
  }
};
