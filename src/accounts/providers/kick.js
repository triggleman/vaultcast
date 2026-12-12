import { form, json, qs } from './http.js';

const API = 'https://api.kick.com/public/v1';

export default {
  id: 'kick',
  label: 'Kick',
  kind: 'oauth',
  setupUrl: 'https://kick.com/settings/developer',
  scopes: ['user:read', 'channel:read', 'chat:write', 'moderation:ban', 'moderation:chat_message:manage'],
  usePkce: true,      // Kick requires PKCE (OAuth 2.1)

  authorizeUrl({ clientId, redirectUri, state, challenge }) {
    return 'https://id.kick.com/oauth/authorize?' + qs({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: this.scopes.join(' '),
      state, code_challenge: challenge, code_challenge_method: 'S256'
    });
  },
  exchange({ clientId, clientSecret, code, redirectUri, verifier }) {
    return form('https://id.kick.com/oauth/token', {
      client_id: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code',
      redirect_uri: redirectUri, code_verifier: verifier
    });
  },
  refresh({ clientId, clientSecret, refreshToken }) {
    return form('https://id.kick.com/oauth/token', {
      client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token'
    });
  },
  async profile(token) {
    const users = await json(`${API}/users`, { token });
    const u = users.data?.[0] || {};
    let channel = null;
    try { channel = (await json(`${API}/channels`, { token })).data?.[0]; } catch {}
    return { id: String(u.user_id ?? channel?.broadcaster_user_id ?? ''), login: channel?.slug || u.name,
      name: u.name, avatar: u.profile_picture, channel: channel?.slug || '',
      broadcasterId: channel?.broadcaster_user_id ?? u.user_id };
  },
  async send(account, text, token) {
    const out = await json(`${API}/chat`, {
      method: 'POST', token, body: { type: 'user', content: text, broadcaster_user_id: Number(account.profile.broadcasterId) }
    });
    if (out.data && out.data.is_sent === false) throw new Error('Kick did not send the message');
  },
  async revoke(token, app) {
    await form('https://id.kick.com/oauth/revoke', { token, client_id: app.clientId }).catch(() => {});
  }
};
