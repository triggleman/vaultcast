import { form, json, qs } from './http.js';

export default {
  id: 'twitch',
  label: 'Twitch',
  kind: 'oauth',
  setupUrl: 'https://dev.twitch.tv/console/apps',
  scopes: ['user:read:chat', 'user:write:chat', 'moderator:manage:chat_messages', 'moderator:manage:banned_users', 'clips:edit', 'channel:manage:broadcast'],
  usePkce: false,

  authorizeUrl({ clientId, redirectUri, state }) {
    return 'https://id.twitch.tv/oauth2/authorize?' + qs({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
      scope: this.scopes.join(' '), state, force_verify: 'true'
    });
  },
  exchange({ clientId, clientSecret, code, redirectUri }) {
    return form('https://id.twitch.tv/oauth2/token', {
      client_id: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri
    });
  },
  refresh({ clientId, clientSecret, refreshToken }) {
    return form('https://id.twitch.tv/oauth2/token', {
      client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token'
    });
  },
  async profile(token, app) {
    const { data } = await json('https://api.twitch.tv/helix/users', { token, headers: { 'Client-Id': app.clientId } });
    const u = data[0];
    return { id: u.id, login: u.login, name: u.display_name, avatar: u.profile_image_url, channel: u.login };
  },
  async send(account, text, token, app) {
    const out = await json('https://api.twitch.tv/helix/chat/messages', {
      method: 'POST', token, headers: { 'Client-Id': app.clientId },
      body: { broadcaster_id: account.profile.id, sender_id: account.profile.id, message: text }
    });
    const r = out.data?.[0];
    if (r && !r.is_sent) throw new Error(r.drop_reason?.message || 'Twitch dropped the message');
  },
  async revoke(token, app) {
    await form('https://id.twitch.tv/oauth2/revoke', { client_id: app.clientId, token }).catch(() => {});
  }
};
