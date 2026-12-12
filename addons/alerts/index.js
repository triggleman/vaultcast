// One alert box for every platform: subs, gifts, Rants, Super Chats, cheers, raids, follows.
const SAMPLE = {
  sub:       { platform: 'twitch',  name: 'ShadowStep', label: 'subscribed · 7 months', text: 'still here!' },
  giftsub:   { platform: 'kick',    name: 'cashout_carl', label: 'gifted 5 subs', amount: 5 },
  member:    { platform: 'youtube', name: 'Marcus T', label: 'became a member' },
  follow:    { platform: 'tiktok',  name: 'jess.plays', label: 'followed' },
  gift:      { platform: 'tiktok',  name: 'bigdawg', label: 'sent Rose ×5', amount: 5 },
  cheer:     { platform: 'twitch',  name: 'NightOwl', label: 'cheered 500 bits', amount: 500, text: 'GG!' },
  superchat: { platform: 'youtube', name: 'Dana R', label: 'Super Chat $5.00', amount: 5, text: 'keep it up!' },
  rant:      { platform: 'rumble',  name: 'GoldRush', label: 'Rant $10', amount: 10, text: 'clip that!' },
  raid:      { platform: 'twitch',  name: 'BigStreamer', label: 'raided with 42 viewers', amount: 42 }
};

export default {
  name: 'Alert Box',
  description: 'Big on-screen alerts with sound for subs, gifts, Rants, Super Chats, cheers, raids and follows from every platform.',
  defaults: {
    theme: 'card',              // card · glass · neon · pill · esports · pop, or custom:<id> for one you uploaded
    // Sound per alert type: a library name (chime · levelup · giftshower · coins · raidhorn · chaching · bubblepop),
    // 'custom:<file>' for one you uploaded or linked (public/sounds/custom), or 'none'.
    // The pick here always wins; public/sounds/<type>.mp3 is only a fallback.
    volume: 70,                 // master alert volume, 0–100
    soundVolumes: {},           // per alert type, 0–100 (missing = 100)
    sounds: { follow: 'chime', sub: 'levelup', member: 'levelup', giftsub: 'giftshower', cheer: 'coins',
              raid: 'raidhorn', superchat: 'chaching', rant: 'chaching', gift: 'bubblepop', like: 'none' },
    show: { sub: true, giftsub: true, member: true, follow: true, gift: true, cheer: true, superchat: true, rant: true, raid: true, like: false },
    minimumBits: 1,
    minimumDollars: 0,          // Super Chats / Rants smaller than this are skipped
    showMessage: true,
    durationSeconds: 7
  },

  setup(ctx) {
    const s = ctx.settings;
    const soundFor = type => {
      const pick = (s.sounds || {})[type];
      if (!pick || pick === 'none') return null;
      return pick.startsWith('custom:') ? `/sounds/custom/${encodeURIComponent(pick.slice(7))}` : `/sounds/library/${pick}.mp3`;
    };
    const volumeFor = type => Math.max(0, Math.min(1, (Number(s.volume ?? 70) / 100) * (Number((s.soundVolumes || {})[type] ?? 100) / 100)));
    const send = msg => ctx.broadcast('alert', {
      sound: soundFor(msg.event.type), soundVolume: volumeFor(msg.event.type),
      typeVolume: Math.max(0, Math.min(1, Number((s.soundVolumes || {})[msg.event.type] ?? 100) / 100)),
      id: msg.id, platform: msg.platform, type: msg.event.type,
      name: msg.user.name, avatar: msg.user.avatar || null,
      label: msg.event.label, amount: msg.event.amount ?? null,
      parts: s.showMessage ? msg.parts : [], text: s.showMessage ? msg.text : '',
      duration: s.durationSeconds
    });

    ctx.onFinal(msg => {
      if (msg.kind !== 'event' || !msg.event || msg.test) return;
      const t = msg.event.type;
      if (!s.show[t]) return;
      if (t === 'cheer' && Number(msg.event.amount) < s.minimumBits) return;
      if ((t === 'superchat' || t === 'rant') && parseFloat(String(msg.event.amount ?? msg.event.label).replace(/[^0-9.]/g, '')) < s.minimumDollars) return;
      send(msg);
    });

    const THEMES = ['card', 'glass', 'neon', 'pill', 'esports', 'pop'];
    ctx.setState({ theme: THEMES.includes(s.theme) || /^custom:[a-z0-9-]{4,40}$/.test(s.theme || '') ? s.theme : 'card', sounds: s.sounds || {},
      volume: Number(s.volume ?? 70), soundVolumes: s.soundVolumes || {} });

    ctx.action('test', ({ type }) => {
      const keys = Object.keys(SAMPLE);
      const t = SAMPLE[type] ? type : keys[Math.floor(Math.random() * keys.length)];
      const x = SAMPLE[t];
      send({ id: 'test-' + Date.now(), platform: x.platform, user: { name: x.name },
        event: { type: t, label: x.label, amount: x.amount }, text: x.text || '', parts: [{ type: 'text', text: x.text || '' }] });
      return t;
    });
  }
};
