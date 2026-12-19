// VaultCast+ · Giveaways across every chat. Viewers type the keyword to enter; VaultCast picks a random winner.
export default {
  name: 'Giveaway',
  description: 'VaultCast+: run a giveaway in every chat at once. Viewers type !join, VaultCast picks a random winner.',
  enabledByDefault: true,
  defaults: {
    keyword: '!join',
    who: 'everyone',          // everyone · subs (subs, members, VIPs and mods)
    announce: true            // post the start and the winner in your chats
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('giveaway');
    let g = null;             // { prize, keyword, who, open, entries: Map(key -> {name, platform}), winner, past:Set }
    let hideT = null;

    const view = () => g && {
      prize: g.prize, keyword: g.keyword, who: g.who, open: g.open, count: g.entries.size,
      recent: [...g.entries.values()].slice(-5).reverse(), winner: g.winner, rolling: !!g.rolling
    };
    const publish = () => ctx.setState(has() ? { giveaway: view(), locked: false } : { giveaway: null, locked: true });
    const allowed = roles => g.who !== 'subs' || roles?.sub || roles?.member || roles?.vip || roles?.mod || roles?.owner;

    function start({ prize, keyword, who }) {
      if (!has()) throw new Error('Giveaways are part of VaultCast+.');
      clearTimeout(hideT);
      const kw = String(keyword || s.keyword || '!join').trim().toLowerCase().split(/\s+/)[0];
      g = { prize: String(prize || '').trim().slice(0, 80) || 'Giveaway', keyword: kw, who: who === 'subs' ? 'subs' : (who || s.who),
        open: true, entries: new Map(), winner: null, past: new Set() };
      publish();
      if (s.announce) ctx.sendChat('all', `🎁 GIVEAWAY: ${g.prize}! Type ${kw} to enter${g.who === 'subs' ? ' (subs only)' : ''}. Every platform counts!`);
      return view();
    }
    function close() { if (g) { g.open = false; publish(); } return view(); }
    function draw() {
      if (!g) throw new Error('Start a giveaway first.');
      g.open = false;
      const pool = [...g.entries.entries()].filter(([k]) => !g.past.has(k));
      if (!pool.length) throw new Error(g.entries.size ? 'Everyone who entered has already won. Start a new giveaway.' : 'Nobody has entered yet.');
      const [key, who] = pool[Math.floor(Math.random() * pool.length)];
      g.past.add(key);
      g.rolling = true; g.winner = null; publish();
      setTimeout(() => {               // a short drumroll on stream, then the reveal
        if (!g) return;
        g.rolling = false; g.winner = who; publish();
        if (s.announce) ctx.sendChat('all', `🎉 The winner of ${g.prize} is ${who.name} (${who.platform})! Congrats!`);
      }, 3000);
      return { winner: who, entries: g.entries.size };
    }
    function hide() { clearTimeout(hideT); g = null; publish(); }

    ctx.onIncoming(msg => {
      if (!g?.open || msg.kind !== 'chat' || !has()) return;
      if ((msg.text || '').trim().toLowerCase().split(/\s+/)[0] !== g.keyword) return;
      if (!allowed(msg.user?.roles)) return;
      const key = `${msg.platform}:${(msg.user.login || msg.user.name || '').toLowerCase()}`;
      if (g.entries.has(key)) return;
      g.entries.set(key, { name: msg.user.name, platform: msg.platform });
      clearTimeout(g.pubT); g.pubT = setTimeout(publish, 300);
    });

    ctx.action('start', start);
    ctx.action('close', close);
    ctx.action('draw', draw);
    ctx.action('hide', hide);
    ctx.action('entries', () => g ? [...g.entries.values()] : []);
    ctx.action('test', () => {
      if (!g?.open) start({ prize: 'Steam gift card', keyword: '!join' });
      const names = [['Kai_Plays', 'twitch'], ['luna.tv', 'tiktok'], ['MrBlaze', 'youtube'], ['ZeroCool', 'kick'], ['pixelpete', 'twitch'], ['RumbleRay', 'rumble'], ['nova', 'tiktok']];
      names.forEach(([name, platform]) => g.entries.set(`${platform}:${name.toLowerCase()}`, { name, platform }));
      publish(); return view();
    });

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(hideT); off?.(); };
  }
};
