// VaultCast+ · TikTok overlays: gift combo counter, like battery, battle bar, gift wheel and gift actions.
// (The top gifter throne is a style of the Top gifters widget; the vertical layout is widgets/vertical.html.)
export const EFFECTS = ['flash', 'lightning', 'confetti', 'hearts', 'rumble', 'boing', 'whoosh', 'airhorn', 'coins'];

export default {
  name: 'TikTok Overlays',
  description: 'VaultCast+: gift combo counter, like battery, battle bar, gift wheel and gift actions.',
  enabledByDefault: true,
  defaults: {
    batteryLikes: 1000,                 // likes to fill the battery once
    batteryStyle: 'vault',              // vault · clean · light · minimal
    battle: { team1: 'Team 1', team2: 'Team 2', seconds: 180, chatVotes: true },
    wheel: {
      segments: ['10 push-ups', 'Sing a song', 'Talk in an accent', 'Dance break', 'Spin again', 'Chat picks the game'],
      gift: 'Rose',                     // this gift spins the wheel ('' = off)
      minCoins: 0,                      // or any single gift worth at least this many coins (0 = off)
      announce: true
    },
    // What each gift does on stream. Effects: flash, lightning, confetti, hearts, rumble · sounds: boing, whoosh, airhorn, coins
    actions: [
      { gift: 'Rose', effects: ['hearts', 'boing'] },
      { gift: 'Donut', effects: ['rumble', 'whoosh'] },
      { gift: 'Lion', effects: ['lightning', 'flash', 'airhorn'] },
      { gift: 'Universe', effects: ['confetti', 'lightning', 'airhorn'] }
    ]
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('tiktok-overlays');
    const norm = n => String(n || '').trim().toLowerCase().replace(/s$/, '');
    let charge = 0, battle = null, battleT = null, spinning = false;
    const team = new Map();               // viewer -> 1 or 2 (from what they typed last)

    const view = () => ({
      locked: !has(),
      battery: { charge, target: Math.max(10, Number(s.batteryLikes) || 1000), style: s.batteryStyle || 'vault' },
      battle: battle && { ...battle, team: undefined },
      wheel: { segments: (s.wheel?.segments || []).slice(0, 12), gift: s.wheel?.gift || '' },
      actions: (s.actions || []).filter(a => a?.gift && a.effects?.length).slice(0, 20).map(a => ({ gift: a.gift, effects: a.effects }))   // for the dashboard preview
    });
    const publish = () => ctx.setState(view());

    // ── Battle ──
    function startBattle({ team1, team2, seconds } = {}) {
      if (!has()) throw new Error('TikTok overlays are part of VaultCast+.');
      const b = s.battle || {};
      clearTimeout(battleT); team.clear();
      const secs = Math.min(Math.max(Number(seconds) || b.seconds || 180, 15), 3600);
      battle = { team1: String(team1 || b.team1 || 'Team 1').slice(0, 30), team2: String(team2 || b.team2 || 'Team 2').slice(0, 30),
        score1: 0, score2: 0, endsAt: Date.now() + secs * 1000, open: true, winner: null };
      battleT = setTimeout(endBattle, secs * 1000);
      publish();
      ctx.sendChat('all', `⚔️ BATTLE: ${battle.team1} vs ${battle.team2}! Type 1 or 2 to join a side. Gifts on TikTok count extra for your side!`);
      return battle;
    }
    function endBattle() {
      if (!battle?.open) return battle;
      clearTimeout(battleT); battle.open = false;
      battle.winner = battle.score1 === battle.score2 ? 0 : battle.score1 > battle.score2 ? 1 : 2;
      publish();
      ctx.sendChat('all', battle.winner ? `🏆 ${battle['team' + battle.winner]} wins the battle, ${Math.max(battle.score1, battle.score2)} to ${Math.min(battle.score1, battle.score2)}!` : `🤝 The battle is a tie!`);
      setTimeout(() => { if (battle && !battle.open) { battle = null; publish(); } }, 20000);
      return battle;
    }
    const add = (side, pts) => { if (!battle?.open || !pts) return; battle['score' + side] += pts; publish(); };

    // ── Wheel ──
    function spin(by = 'You') {
      if (!has()) throw new Error('The gift wheel is part of VaultCast+.');
      const segs = (s.wheel?.segments || []).filter(Boolean).slice(0, 12);
      if (segs.length < 2) throw new Error('Add at least 2 wheel slices first.');
      if (spinning) return { busy: true };
      spinning = true;
      const index = Math.floor(Math.random() * segs.length);
      ctx.broadcast('spin', { index, segments: segs, by, id: Date.now() });
      setTimeout(() => {
        spinning = false;
        if (s.wheel?.announce !== false) ctx.sendChat('all', `🎡 ${by} spun the wheel: ${segs[index]}!`);
      }, 6500);
      return { index, result: segs[index] };
    }

    // ── Gift actions ──
    function giftFx(giftName, user) {
      const a = (s.actions || []).find(x => norm(x.gift) === norm(giftName));
      if (a?.effects?.length) ctx.broadcast('fx', { effects: a.effects.filter(e => EFFECTS.includes(e)), gift: giftName, name: user?.name || '' });
    }

    const onTikTok = e => {
      if (!has()) return;
      if (e.type === 'combo') ctx.broadcast('combo', { name: e.user?.name, avatar: e.user?.avatar, gift: e.giftName, image: e.image, count: e.count, done: e.done });
      if (e.type === 'like') {
        const target = Math.max(10, Number(s.batteryLikes) || 1000);
        charge += e.count || 1;
        if (charge >= target) { charge = 0; ctx.broadcast('full', {}); }
        if (!onTikTok.t) onTikTok.t = setTimeout(() => { onTikTok.t = null; publish(); }, 250);   // at most 4 updates a second
      }
      if (e.type === 'gift') {
        giftFx(e.giftName, e.user);
        const side = team.get(`tiktok:${(e.user?.name || '').toLowerCase()}`);
        if (side) add(side, Math.max(1, Math.round(e.coins || 1)));
        const w = s.wheel || {};
        if ((w.gift && norm(e.giftName) === norm(w.gift)) || (w.minCoins > 0 && e.coins >= w.minCoins)) { try { spin(e.user?.name || 'Someone'); } catch {} }
      }
    };
    ctx.hub.on('tiktok', onTikTok);

    // Chat: "1" or "2" joins a side in a battle (every platform), mods can type !spin
    ctx.onIncoming(msg => {
      if (msg.kind !== 'chat' || !has()) return;
      const text = (msg.text || '').trim();
      if (battle?.open && s.battle?.chatVotes !== false && (text === '1' || text === '2')) {
        const key = `${msg.platform}:${(msg.user?.name || '').toLowerCase()}`;
        const now = Date.now(), last = team.get(key + ':t') || 0;
        team.set(key, Number(text));
        if (now - last > 5000) { team.set(key + ':t', now); add(Number(text), 1); }   // one chat point per person every 5s
      }
      if (text.toLowerCase() === '!spin' && (msg.user?.roles?.mod || msg.user?.roles?.owner)) { try { spin(msg.user.name); } catch {} }
    });

    ctx.action('battle', startBattle);
    ctx.action('endbattle', endBattle);
    ctx.action('spin', () => spin('You'));
    ctx.action('save', patch => {
      const ok = {};
      for (const k of ['batteryLikes', 'batteryStyle', 'battle', 'wheel', 'actions']) if (patch?.[k] !== undefined) ok[k] = patch[k];
      if (ok.actions) ok.actions = ok.actions.map(a => ({ gift: String(a.gift || '').slice(0, 40), effects: (a.effects || []).filter(e => EFFECTS.includes(e)) })).filter(a => a.gift);
      ctx.saveSettings(ok); publish(); return view();
    });
    // Tests
    ctx.action('testcombo', () => {
      if (!has()) throw new Error('TikTok overlays are part of VaultCast+.');
      let n = 0; const t = setInterval(() => { n++; ctx.broadcast('combo', { name: 'luna.tv', gift: 'Rose', count: n, done: n >= 25 }); if (n >= 25) clearInterval(t); }, 180);
      return { ok: true };
    });
    ctx.action('testbattery', () => { if (!has()) throw new Error('TikTok overlays are part of VaultCast+.'); const target = Math.max(10, Number(s.batteryLikes) || 1000); let i = 0;
      const t = setInterval(() => onTikTok({ type: 'like', count: Math.ceil(target / 20) }) || (++i >= 21 && clearInterval(t)), 120); return { ok: true }; });
    ctx.action('testfx', ({ gift } = {}) => {
      if (!has()) throw new Error('TikTok overlays are part of VaultCast+.');
      const a = (s.actions || []).find(x => !gift || norm(x.gift) === norm(gift)) || { gift: 'Lion', effects: ['lightning', 'flash'] };
      ctx.broadcast('fx', { effects: a.effects, gift: a.gift, name: 'luna.tv' }); return { ok: true };
    });
    ctx.action('testbattle', () => {
      if (!battle?.open) startBattle({ team1: 'Warzone', team2: 'Fortnite', seconds: 60 });
      for (let i = 0; i < 12; i++) setTimeout(() => add(1 + (Math.random() < .5), Math.ceil(Math.random() * 40)), i * 400);
      return { ok: true };
    });

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(battleT); ctx.hub.off('tiktok', onTikTok); off?.(); };
  }
};
