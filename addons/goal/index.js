// One goal bar that counts across every platform.
const TYPES = {
  subs:    { unit: 'subs',      match: e => ['sub', 'member', 'giftsub'].includes(e.type), value: e => Number(e.amount) > 0 && e.type === 'giftsub' ? Number(e.amount) : 1 },
  follows: { unit: 'follows',   match: e => e.type === 'follow', value: () => 1 },
  tips:    { unit: 'dollars',   match: e => ['superchat', 'rant', 'cheer'].includes(e.type), value: e => dollars(e) },
  events:  { unit: 'supporters', match: e => !['like', 'system', 'join'].includes(e.type), value: () => 1 },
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
    celebrate: true,         // banner on the chat overlay when the goal is hit
    // Look (changes live in OBS)
    style: 'vault',          // bars: vault · clean · glass · neon · pill · minimal · segmented | no bar: text · badge · ring · counter · thermo
    color: '',               // bar color, e.g. "#ff4d8d" (blank = the style's own color)
    showTitle: true, showCount: true, showPercent: true,
    confetti: true,          // confetti on the bar when the goal is hit
    nextGoal: 0              // when hit, raise the target by this much (0 = off)
  },

  setup(ctx) {
    const s = ctx.settings;
    const kind = TYPES[s.type] || TYPES.subs;
    const data = ctx.store.get();
    data.current ??= 0;
    // "Next goal" raises the target on its own; a new target saved from the dashboard starts fresh
    if (data.baseTarget !== Number(s.target)) { data.baseTarget = Number(s.target); delete data.target; ctx.store.save(data); }
    const target = () => Number(data.target ?? s.target) || 1;
    let raiseTimer = null;

    const publish = () => ctx.setState({
      title: s.title, type: s.type, unit: kind.unit, target: target(),
      current: Math.round(data.current * 100) / 100, money: s.type === 'tips',
      style: s.style, color: s.color, showTitle: s.showTitle !== false, showCount: s.showCount !== false,
      showPercent: s.showPercent !== false, confetti: s.confetti !== false
    });
    const change = (to, why) => {
      const before = data.current;
      data.current = Math.max(0, to);
      ctx.store.save(data);
      publish();
      const t = target();
      if (before < t && data.current >= t) {
        if (s.celebrate) ctx.toast({ title: 'GOAL REACHED', text: `${s.title} — ${t} ${kind.unit} 🎉`, duration: 10 });
        const step = Number(s.nextGoal) || 0;
        if (step > 0) {                         // let the celebration play, then set the next goal
          clearTimeout(raiseTimer);
          raiseTimer = setTimeout(() => {
            while (data.current >= target()) data.target = target() + step;
            ctx.store.save(data); publish();
          }, 8000);
        }
      }
      if (why) ctx.log(`${why}: ${before} → ${data.current}`);
    };

    ctx.onFinal(msg => {
      if (msg.test || msg.kind !== 'event' || !msg.event) return;
      if (kind.match(msg.event)) change(data.current + kind.value(msg.event));
    });

    ctx.action('add', ({ n = 1 }) => change(data.current + Number(n)));
    ctx.action('set', ({ value }) => change(Number(value) || 0));
    ctx.action('reset', () => { clearTimeout(raiseTimer); delete data.target; change(0, 'reset'); });

    publish();
  }
};
