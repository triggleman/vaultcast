// Rumble: reads your official Live Stream API URL (Connections → Rumble).
// Rumble only exposes this as one JSON snapshot, so we poll it and keep track of what we've shown.
const FAST = 3, SLOW = 15;

export default function rumble(hub, cfg, { accounts, userId }) {
  let timer = null;
  let stopped = false;
  let primed = false;                // first read only records what's already there (no flood)
  const seen = new Set();
  const last = { follower: null, subscriber: null, gifted: null };
  let owner = '';

  const key = m => `${m.created_on}|${m.username}|${m.text}`;
  const remember = k => { seen.add(k); if (seen.size > 2000) seen.delete(seen.values().next().value); };

  function userFrom(m) {
    const badges = m.badges || [];
    return {
      name: m.username, login: m.username?.toLowerCase(), badges,
      roles: {
        owner: m.username?.toLowerCase() === owner || badges.includes('admin'),
        mod: badges.includes('moderator'),
        sub: badges.includes('premium') || badges.includes('locals') || badges.includes('recurring_subscription')
      }
    };
  }

  async function poll() {
    if (stopped) return;
    let next = SLOW;
    try {
      const acc = await accounts.get(userId, 'rumble');
      if (!acc?.key) { hub.setStatus('rumble', 'disabled', 'connect your Live Stream API URL above'); return; }
      owner = (acc.profile?.login || '').toLowerCase();

      const res = await fetch(acc.key, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const live = (data.livestreams || []).find(l => l.is_live);

      if (!live) {
        hub.setStatus('rumble', 'offline', `not live — checking every ${SLOW}s`);
        hub.setViewers('rumble', null);
        primed = false;
      } else {
        next = FAST;
        if (hub.status.rumble?.state !== 'connected') hub.setStatus('rumble', 'connected', live.title || `stream ${live.id}`);
        hub.setViewers('rumble', live.watching_now ?? null);
        const chat = live.chat || {};
        const msgs = [...(chat.recent_messages || [])].sort((a, b) => Date.parse(a.created_on) - Date.parse(b.created_on));
        const rants = [...(chat.recent_rants || [])];
        const rantKeys = new Set(rants.map(key));

        for (const m of msgs) {
          const k = key(m);
          if (seen.has(k)) continue;
          remember(k);
          if (!primed || rantKeys.has(k)) continue;     // rants are posted below as events
          hub.push({ platform: 'rumble', user: userFrom(m), text: m.text || '', ts: Date.parse(m.created_on) || Date.now() });
        }
        for (const r of rants) {
          const k = 'rant|' + key(r);
          if (seen.has(k)) continue;
          remember(k);
          if (!primed) continue;
          hub.push({ platform: 'rumble', kind: 'event', user: userFrom(r), text: r.text || '',
            event: { type: 'rant', label: `Rant $${r.amount_dollars ?? (r.amount_cents / 100).toFixed(2)}`, amount: r.amount_dollars } });
        }
        primed = true;
      }

      // follows / subs / gifted subs (channel-wide, live or not)
      const f = data.followers?.latest_follower, s = data.subscribers?.latest_subscriber, g = data.gifted_subs?.latest_gifted_sub;
      const fk = f && `${f.username}|${f.followed_on}`, sk = s && `${s.username}|${s.subscribed_on}`, gk = g && JSON.stringify(g);
      if (last.follower !== null && fk && fk !== last.follower)
        hub.push({ platform: 'rumble', kind: 'event', user: { name: f.username }, text: '', event: { type: 'follow', label: 'followed' } });
      if (last.subscriber !== null && sk && sk !== last.subscriber)
        hub.push({ platform: 'rumble', kind: 'event', user: { name: s.username }, text: '', event: { type: 'sub', label: 'subscribed' } });
      if (last.gifted !== null && gk && gk !== last.gifted)
        hub.push({ platform: 'rumble', kind: 'event', user: { name: g.purchased_by || 'someone' }, text: '',
          event: { type: 'giftsub', label: `gifted ${g.total_gifts || ''} subs`.replace('  ', ' '), amount: Number(g.total_gifts) || 1 } });
      last.follower = fk || ''; last.subscriber = sk || ''; last.gifted = gk || '';
    } catch (e) {
      hub.setStatus('rumble', 'error', `${e.message} — retrying`);
    }
    if (!stopped) timer = setTimeout(poll, next * 1000);
  }

  return {
    start() { stopped = false; hub.setStatus('rumble', 'connecting', 'reading Live Stream API'); return poll(); },
    stop() { stopped = true; clearTimeout(timer); }
  };
}
