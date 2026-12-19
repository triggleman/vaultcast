// VaultCast+ · A hype train that counts support from every platform together.
// A few supporters close together start it; every sub, gift, bit, tip or TikTok gift adds fuel and
// resets the clock. When the clock runs out, it thanks the top 3 supporters in chat.
export default {
  name: 'Hype Train',
  description: 'VaultCast+: one hype train for every platform. Subs, gifts, bits, tips and TikTok gifts fill it.',
  enabledByDefault: true,
  defaults: {
    startAfter: 3,            // supporters needed to start it…
    withinMinutes: 5,         // …within this many minutes
    seconds: 120,             // time left on the clock after each contribution
    pointsPerLevel: 20,       // fuel needed for each level ($1 ≈ 1 point)
    thank: true,              // thank the top 3 in chat when it ends
    style: 'vault'            // vault · clean · light · minimal
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('hypetrain');
    let recent = [];          // support before the train starts: [time, ...]
    let train = null;         // { points, endsAt, by: Map(name -> {name, platform, points}), best }
    let endT = null, hideT = null, last = null;

    // Roughly in dollars, so a sub and a $5 Super Chat count about the same
    const points = e => {
      switch (e.type) {
        case 'sub': case 'member': return 5;
        case 'giftsub': return 5 * (Number(e.amount) || 1);
        case 'cheer': return (Number(e.amount) || 0) / 100;
        case 'superchat': case 'rant': {
          const n = typeof e.amount === 'number' ? e.amount : parseFloat(String(e.amount ?? e.label).replace(/[^0-9.]/g, ''));
          return Number.isFinite(n) ? n : 1;
        }
        case 'raid': return 5;
        case 'gift': return 0;             // TikTok gifts are counted by coins below
        case 'follow': case 'like': case 'join': case 'system': return 0;
        default: return 1;
      }
    };

    const level = p => 1 + Math.floor(p / (Number(s.pointsPerLevel) || 20));
    const view = () => {
      if (!train) return null;
      const per = Number(s.pointsPerLevel) || 20;
      const lv = level(train.points);
      return {
        active: !train.ended, level: lv, progress: (train.points % per) / per,
        points: Math.round(train.points), endsAt: train.endsAt, seconds: Number(s.seconds) || 120,
        top: [...train.by.values()].sort((a, b) => b.points - a.points).slice(0, 3).map(x => ({ ...x, points: Math.round(x.points) })),
        last, ended: !!train.ended
      };
    };
    const publish = () => ctx.setState(has() ? { train: view(), style: s.style || 'vault', locked: false } : { train: null, locked: true });

    function finish() {
      if (!train || train.ended) return;
      train.ended = true;
      const v = view();
      publish();
      if (s.thank && v.top.length) {
        const names = v.top.map((t, i) => `${['🥇', '🥈', '🥉'][i]} ${t.name}`).join('  ');
        ctx.sendChat('all', `🚂 Hype train ended at LEVEL ${v.level}! Thank you ${names} and everyone who helped! 💛`);
      }
      ctx.toast({ title: `HYPE TRAIN · LEVEL ${v.level}`, text: 'Thank you all! 🚂', duration: 8 });
      hideT = setTimeout(() => { train = null; publish(); }, 12000);
    }

    function add(user, platform, pts) {
      if (!has() || pts <= 0) return;
      const now = Date.now();
      last = { name: user?.name || 'Someone', platform, points: Math.round(pts * 10) / 10 };
      const credit = (u, pl, p) => {
        train.points += p;
        const key = `${pl}:${(u?.name || '').toLowerCase()}`;
        const who = train.by.get(key) || { name: u?.name || 'Someone', platform: pl, points: 0 };
        who.points += p; train.by.set(key, who);
      };
      let before;
      if (!train || train.ended) {
        clearTimeout(hideT);
        recent = recent.filter(r => now - r.t < (Number(s.withinMinutes) || 5) * 60000);
        recent.push({ t: now, user, platform, pts });
        if (recent.length < (Number(s.startAfter) || 3)) return;
        train = { points: 0, by: new Map(), endsAt: 0 };
        before = 1;
        recent.forEach(r => credit(r.user, r.platform, r.pts));   // the support that started it counts too
        recent = [];
        ctx.toast({ title: 'HYPE TRAIN', text: 'All aboard! 🚂 Keep the support coming!', duration: 6 });
      } else {
        before = level(train.points);
        credit(user, platform, pts);
      }
      train.endsAt = now + (Number(s.seconds) || 120) * 1000;
      clearTimeout(endT); endT = setTimeout(finish, (Number(s.seconds) || 120) * 1000);
      if (level(train.points) > before) ctx.toast({ title: `HYPE TRAIN · LEVEL ${level(train.points)}`, text: 'Level up! 🚂🔥', duration: 5 });
      publish();
    }

    ctx.onFinal(msg => {
      if (msg.kind !== 'event' || !msg.event || (msg.test && !msg.hypeTest)) return;
      add(msg.user, msg.platform, points(msg.event));
    });
    const onTikTok = e => { if (e.type === 'gift' && e.coins > 0) add(e.user, 'tiktok', e.coins / 100); };
    ctx.hub.on('tiktok', onTikTok);

    ctx.action('end', () => { clearTimeout(endT); finish(); });
    ctx.action('style', ({ style } = {}) => { ctx.saveSettings({ style: ['vault', 'clean', 'light', 'minimal'].includes(style) ? style : 'vault' }); publish(); return { ok: true }; });
    ctx.action('test', () => {
      if (!has()) throw new Error('The hype train is part of VaultCast+.');
      const fake = [['Kai_Plays', 'twitch', 5], ['luna.tv', 'tiktok', 12], ['MrBlaze', 'youtube', 10], ['Kai_Plays', 'twitch', 5], ['ZeroCool', 'kick', 8], ['luna.tv', 'tiktok', 6]];
      fake.forEach(([name, platform, p], i) => setTimeout(() => add({ name }, platform, p), i * 700));
      return { ok: true };
    });

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(endT); clearTimeout(hideT); ctx.hub.off('tiktok', onTikTok); off?.(); };
  }
};
