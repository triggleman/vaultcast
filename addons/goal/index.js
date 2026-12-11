// One goal bar that counts across every platform.
const TYPES = {
  subs:    { unit: 'subs',      match: e => ['sub', 'member', 'giftsub'].includes(e.type), value: e => Number(e.amount) > 0 && e.type === 'giftsub' ? Number(e.amount) : 1 },
  follows: { unit: 'follows',   match: e => e.type === 'follow', value: () => 1 },
  tips:    { unit: 'dollars',   match: e => ['superchat', 'rant', 'cheer'].includes(e.type), value: e => dollars(e) },
  events:  { unit: 'supporters', match: e => !['like', 'system'].includes(e.type), value: () => 1 },
  manual:  { unit: '',          match: () => false, value: () => 0 }
};

function dollars(e) {
  if (e.type === 'cheer') return (Number(e.amount) || 0) / 100;          // 100 bits ≈ $1
  const n = typeof e.amount === 'number' ? e.amount : parseFloat(String(e.amount ?? e.label).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export default {
  name: 'Goal Bar',
  description: 'A goal bar that counts subs, follows, tips or supporters from every platform combined.',
  defaults: {
    title: 'SUB GOAL',
    type: 'subs',            // subs · follows · tips · events · manual
    target: 25,
    celebrate: true          // banner on the chat overlay when the goal is hit
  },

  setup(ctx) {
    const s = ctx.settings;
    const kind = TYPES[s.type] || TYPES.subs;
    const data = ctx.store.get();
    data.current ??= 0;

    const publish = () => ctx.setState({
      title: s.title, type: s.type, unit: kind.unit, target: Number(s.target) || 1,
      current: Math.round(data.current * 100) / 100, money: s.type === 'tips'
    });
    const change = (to, why) => {
      const before = data.current;
      data.current = Math.max(0, to);
      ctx.store.save(data);
      publish();
      if (s.celebrate && before < s.target && data.current >= s.target)
        ctx.toast({ title: 'GOAL REACHED', text: `${s.title} — ${s.target} ${kind.unit} 🎉`, duration: 10 });
      if (why) ctx.log(`${why}: ${before} → ${data.current}`);
    };

    ctx.onFinal(msg => {
      if (msg.test || msg.kind !== 'event' || !msg.event) return;
      if (kind.match(msg.event)) change(data.current + kind.value(msg.event));
    });

    ctx.action('add', ({ n = 1 }) => change(data.current + Number(n)));
    ctx.action('set', ({ value }) => change(Number(value) || 0));
    ctx.action('reset', () => change(0, 'reset'));

    publish();
  }
};
