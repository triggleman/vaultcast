// Live viewer counts for Twitch and Kick (TikTok, Rumble and YouTube report their own from their connectors).
// Twitch and Kick only share viewer numbers with a logged-in account, so these need you logged in.
import { PROVIDERS } from './accounts/index.js';

export function startViewerPolling({ hub, accounts, userId, config }) {
  async function twitch() {
    if (hub.status.twitch?.state !== 'connected') return hub.setViewers('twitch', null);
    const acc = await accounts.get(userId, 'twitch'); if (!acc) return hub.setViewers('twitch', null);
    const channel = config.platforms.twitch?.channel || acc.profile?.login; if (!channel) return;
    const token = await accounts.token(userId, 'twitch');
    const res = await fetch(`https://api.twitch.tv/helix/streams?user_login=${encodeURIComponent(channel)}`,
      { headers: { Authorization: `Bearer ${token}`, 'Client-Id': accounts.appFor(acc, 'twitch').clientId } });
    if (!res.ok) throw new Error('twitch viewers HTTP ' + res.status);
    const s = (await res.json()).data?.[0];
    hub.liveInfo = { ...(hub.liveInfo || {}), twitch: s ? { title: s.title, game: s.game_name, login: s.user_login } : null };   // for go-live posts
    hub.setViewers('twitch', s ? s.viewer_count : null);
  }
  async function kick() {
    if (hub.status.kick?.state !== 'connected') return hub.setViewers('kick', null);
    const acc = await accounts.get(userId, 'kick'); if (!acc?.profile?.broadcasterId) return hub.setViewers('kick', null);
    const token = await accounts.token(userId, 'kick');
    const res = await fetch(`https://api.kick.com/public/v1/livestreams?broadcaster_user_id=${encodeURIComponent(acc.profile.broadcasterId)}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (!res.ok) throw new Error('kick viewers HTTP ' + res.status);
    const s = (await res.json()).data?.[0];
    hub.liveInfo = { ...(hub.liveInfo || {}), kick: s ? { title: s.stream_title, game: s.category?.name, login: s.slug } : null };
    hub.setViewers('kick', s ? s.viewer_count : null);
  }
  const tick = () => {
    twitch().catch(e => console.log('[viewers] ' + e.message));
    kick().catch(e => console.log('[viewers] ' + e.message));
  };
  setTimeout(tick, 5000);
  return setInterval(tick, 60_000);
}
