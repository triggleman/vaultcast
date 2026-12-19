// VaultCast+ · Giveaways across every chat. Viewers type the keyword to enter, you can add names yourself
// (as many as you like), and VaultCast draws a winner with a wheel, a slot reel, a name shuffle or a classic reveal.
export const DRAWS = ['wheel', 'slots', 'shuffle', 'reveal'];
export const LOOKS = ['vault', 'clean', 'light', 'minimal'];
const DRAW_TIME = { wheel: 6500, slots: 5000, shuffle: 4200, reveal: 3000 };

export default {
  name: 'Giveaway',
  description: 'VaultCast+: run a giveaway in every chat at once. Viewers type !join or you add names; VaultCast draws a random winner.',
  enabledByDefault: true,
  defaults: {
    keyword: '!join',
    who: 'everyone',          // everyone · subs (subs, members, VIPs and mods)
    draw: 'wheel',            // wheel · slots · shuffle · reveal
    style: 'vault',           // vault · clean · light · minimal
    announce: true            // post the start and the winner in your chats
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('giveaway');
    let g = null;             // { prize, keyword, who, open, entries: Map(key -> {name, platform}), winner, past:Set, rolling }
    let rollT = null;
    const keyOf = (platform, name) => `${platform}:${String(name).trim().toLowerCase()}`;

    const view = () => g && {
      prize: g.prize, keyword: g.keyword, who: g.who, open: g.open, count: g.entries.size,
      recent: [...g.entries.values()].slice(-5).reverse(), winner: g.winner, rolling: g.rolling || null, draw: g.draw
    };
    const publish = () => ctx.setState(has() ? { giveaway: view(), style: LOOKS.includes(s.style) ? s.style : 'vault', locked: false } : { giveaway: null, locked: true });
    const allowed = roles => g.who !== 'subs' || roles?.sub || roles?.member || roles?.vip || roles?.mod || roles?.owner;
    const need = () => { if (!has()) throw new Error('Giveaways are part of VaultCast+.'); };

    function start({ prize, keyword, who, draw } = {}) {
      need();
      clearTimeout(rollT);
      const kw = String(keyword || s.keyword || '!join').trim().toLowerCase().split(/\s+/)[0];
      // Names you added before starting carry over
      const carried = g?.open === false && g.winner ? new Map() : new Map([...(g?.entries || [])].filter(([k]) => k.startsWith('manual:')));
      g = { prize: String(prize || '').trim().slice(0, 80) || 'Giveaway', keyword: kw, who: who === 'subs' ? 'subs' : who === 'everyone' ? 'everyone' : s.who,
        draw: DRAWS.includes(draw) ? draw : DRAWS.includes(s.draw) ? s.draw : 'wheel', open: true, entries: carried, winner: null, past: new Set(), rolling: null };
      publish();
      if (s.announce) ctx.sendChat('all', `🎁 GIVEAWAY: ${g.prize}! Type ${kw} to enter${g.who === 'subs' ? ' (subs only)' : ''}. Every platform counts!`);
      return view();
    }
    function ensure() { if (!g) { g = { prize: 'Giveaway', keyword: s.keyword || '!join', who: s.who, draw: s.draw || 'wheel', open: false, entries: new Map(), winner: null, past: new Set(), rolling: null }; } }

    // Add names yourself: one per line or comma-separated, no limit (up to 10,000 in all)
    function add({ names } = {}) {
      need(); ensure();
      const list = (Array.isArray(names) ? names : String(names || '').split(/[\n,]/)).map(n => String(n).trim().replace(/^@/, '').slice(0, 40)).filter(Boolean);
      let added = 0;
      for (const n of list) {
        if (g.entries.size >= 10000) break;
        const k = keyOf('manual', n);
        if (!g.entries.has(k)) { g.entries.set(k, { name: n, platform: 'manual' }); added++; }
      }
      publish();
      return { added, count: g.entries.size };
    }
    function remove({ name } = {}) {
      need(); if (!g) return { count: 0 };
      for (const [k, v] of g.entries) if (v.name.toLowerCase() === String(name || '').trim().replace(/^@/, '').toLowerCase()) g.entries.delete(k);
      publish(); return { count: g.entries.size };
    }
    function clearManual() { need(); if (g) for (const k of [...g.entries.keys()]) if (k.startsWith('manual:')) g.entries.delete(k); publish(); return { count: g?.entries.size || 0 }; }
    function close() { if (g) { g.open = false; publish(); } return view(); }

    function draw({ style } = {}) {
      need();
      if (!g) throw new Error('Start a giveaway or add names first.');
      if (g.rolling) return { busy: true };
      g.open = false;
      const pool = [...g.entries.entries()].filter(([k]) => !g.past.has(k));
      if (!pool.length) throw new Error(g.entries.size ? 'Everyone who entered has already won. Start a new giveaway.' : 'Nobody has entered yet.');
      const [key, who] = pool[Math.floor(Math.random() * pool.length)];
      g.past.add(key);
      const kind = DRAWS.includes(style) ? style : g.draw;
      // What the animation shows: a sample of the entries with the winner in it (the wheel holds up to 16)
      const max = kind === 'wheel' ? 16 : 40;
      const others = pool.filter(([k]) => k !== key).sort(() => Math.random() - .5).slice(0, max - 1).map(([, v]) => v.name);
      const names = [...others]; const at = Math.floor(Math.random() * (names.length + 1)); names.splice(at, 0, who.name);
      g.winner = null; g.rolling = { style: kind, names, index: at, id: Date.now() };
      publish();
      rollT = setTimeout(() => {
        if (!g) return;
        g.rolling = null; g.winner = who; publish();
        if (s.announce) ctx.sendChat('all', `🎉 The winner of ${g.prize} is ${who.name}${who.platform !== 'manual' ? ` (${who.platform})` : ''}! Congrats!`);
      }, DRAW_TIME[kind]);
      return { winner: who, entries: g.entries.size };
    }
    function hide() { clearTimeout(rollT); g = null; publish(); }

    ctx.onIncoming(msg => {
      if (!g?.open || msg.kind !== 'chat' || !has()) return;
      if ((msg.text || '').trim().toLowerCase().split(/\s+/)[0] !== g.keyword) return;
      if (!allowed(msg.user?.roles)) return;
      const key = keyOf(msg.platform, msg.user.login || msg.user.name || '');
      if (g.entries.has(key)) return;
      g.entries.set(key, { name: msg.user.name, platform: msg.platform });
      clearTimeout(g.pubT); g.pubT = setTimeout(publish, 300);
    });

    ctx.action('start', start);
    ctx.action('close', close);
    ctx.action('draw', draw);
    ctx.action('hide', hide);
    ctx.action('add', add);
    ctx.action('remove', remove);
    ctx.action('clearmanual', clearManual);
    ctx.action('entries', () => g ? [...g.entries.values()] : []);
    ctx.action('settings', patch => {
      const ok = {};
      if (DRAWS.includes(patch?.draw)) ok.draw = patch.draw;
      if (LOOKS.includes(patch?.style)) ok.style = patch.style;
      if (patch?.who === 'subs' || patch?.who === 'everyone') ok.who = patch.who;
      ctx.saveSettings(ok); if (g && ok.draw) g.draw = ok.draw; if (g && ok.who) g.who = ok.who; publish(); return { ok: true };
    });
    ctx.action('test', () => {
      need();
      if (!g?.open) start({ prize: 'Steam gift card', keyword: '!join' });
      const names = [['Kai_Plays', 'twitch'], ['luna.tv', 'tiktok'], ['MrBlaze', 'youtube'], ['ZeroCool', 'kick'], ['pixelpete', 'twitch'], ['RumbleRay', 'rumble'], ['nova', 'tiktok'], ['GG_Gary', 'twitch']];
      names.forEach(([name, platform]) => g.entries.set(keyOf(platform, name), { name, platform }));
      publish(); return view();
    });

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(rollT); off?.(); };
  }
};
