// Event list: recent follows, subs, gifts, raids and tips from every platform.
// Shows in the dashboard and as an OBS widget (/widgets/events.html).
const SAMPLES = [
  { platform: 'twitch', type: 'sub', name: 'ShadowStep', label: 'subscribed · 7 months' },
  { platform: 'kick', type: 'giftsub', name: 'cashout_carl', label: 'gifted 5 subs', amount: 5 },
  { platform: 'youtube', type: 'superchat', name: 'Dana R', label: 'Super Chat $5.00', amount: 5 },
  { platform: 'tiktok', type: 'follow', name: 'jess.plays', label: 'followed' },
  { platform: 'rumble', type: 'rant', name: 'GoldRush', label: 'Rant $10', amount: 10 },
  { platform: 'twitch', type: 'raid', name: 'Nightjar_TV', label: 'raided with 84 viewers', amount: 84 }
];

export default {
  name: 'Event List',
  description: 'Keeps your recent follows, subs, gifts, raids and tips from every platform, for the dashboard and an OBS widget.',
  defaults: {
    keep: 50,
    show: { follow: true, sub: true, member: true, giftsub: true, cheer: true, superchat: true, rant: true, gift: true, raid: true, like: false },
    style: 'list',               // list · cards · ticker
    max: 6                       // how many the OBS widget shows
  },

  setup(ctx) {
    const s = ctx.settings;
    const data = ctx.store.get();
    data.events ??= [];
    // Every kind is kept (except likes, which can flood); `show` decides what the dashboard and OBS widget display
    const publish = () => ctx.setState({ events: data.events.slice(0, s.keep), style: s.style, max: s.max, show: s.show });
    const add = e => {
      data.events.unshift({ id: e.id || Math.random().toString(36).slice(2), ts: Date.now(), ...e });
      data.events.length = Math.min(data.events.length, s.keep);
      ctx.store.save(data); publish();
    };

    ctx.onFinal(msg => {
      if (msg.kind !== 'event' || !msg.event || msg.test || msg.platform === 'system') return;
      const type = msg.event.type;
      if (type === 'join' || (type === 'like' && !s.show.like)) return;
      add({ id: msg.id, platform: msg.platform, type, name: msg.user?.name || 'someone', avatar: msg.user?.avatar || null,
        label: msg.event.label || type, amount: msg.event.amount ?? null, text: msg.text || '' });
    });
    ctx.action('test', () => { add({ ...SAMPLES[Math.floor(Math.random() * SAMPLES.length)], test: true }); });
    ctx.action('clear', () => { data.events = []; ctx.store.save(data); publish(); });
    publish();
  }
};
