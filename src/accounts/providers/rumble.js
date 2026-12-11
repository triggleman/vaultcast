// Rumble has no OAuth. Its "login" is your personal Live Stream API URL
// (rumble.com/account/livestream-api). Treat it like a password.
export default {
  id: 'rumble',
  label: 'Rumble',
  kind: 'key',
  setupUrl: 'https://rumble.com/account/livestream-api',
  keyLabel: 'Live Stream API URL (with key)',

  async verify(url) {
    if (!/^https:\/\/([a-z0-9-]+\.)*rumble\.com\//i.test(url)) throw new Error('That doesn\'t look like a rumble.com API URL');
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Rumble said HTTP ${res.status} — check the URL`);
    const data = await res.json();
    return {
      id: String(data.channel_id || data.user_id || ''),
      login: data.username || data.channel_name || 'rumble',
      name: data.username || data.channel_name || 'Rumble account',
      avatar: null, channel: data.username || ''
    };
  }
};
