// TikTok LIVE extras: "X joined" in chat, top gifters / top likes boards,
// a like goal, a gift goal and floating hearts. Counts reset each new LIVE.
export default {
  name: 'TikTok LIVE',
  description: 'Joins in chat, top gifters and likes, like and gift goals, and floating hearts for TikTok.',
  enabledByDefault: true,

  defaults: {
    joins: true,               // "X joined" lines in the VaultCast chat
    gifterGlow: true,          // effect + 🎁 badge on chat messages from people who sent a gift this LIVE
    gifterFx: 'lightning',     // lightning · fire · flash · glow
    panelBurst: true,          // the whole chat panel bursts with the effect the moment a gift lands
    joinsOnOverlay: false,     // also show them on the OBS chat overlay
    topCount: 5,               // how many people the boards show
    boardStyle: 'list',        // list · cards · minimal · throne (VaultCast+)
    boardColor: '',
    boardTitle: true,
    resetEachStream: true,     // start the boards and goals from 0 each new LIVE

    likeTitle: 'LIKE GOAL', likeTarget: 10000, likeNext: 0, likeStyle: 'vault', likeColor: '',
    giftTitle: 'GIFT GOAL', giftTarget: 1000, giftGift: '', giftNext: 0, giftStyle: 'vault', giftColor: '',
    celebrate: true,           // banner when a goal is hit

    heartColor: ''             // '' = mixed pinks and reds
  },

  setup(ctx) {
    const s = ctx.settings;
    const data = ctx.store.get();
    const fresh = () => Object.assign(data, { likes: 0, coins: 0, giftCount: 0, gifters: {}, likers: {} });
    if (data.likes == null) fresh();
    // A new target from the dashboard starts that goal over at its own number
    if (data.baseLike !== Number(s.likeTarget)) { data.baseLike = Number(s.likeTarget); delete data.likeTarget; }
    if (data.baseGift !== Number(s.giftTarget) || data.baseGiftName !== s.giftGift) { data.baseGift = Number(s.giftTarget); data.baseGiftName = s.giftGift; delete data.giftTarget; data.giftCount = 0; }

    const likeTarget = () => Number(data.likeTarget ?? s.likeTarget) || 1;
    const giftTarget = () => Number(data.giftTarget ?? s.giftTarget) || 1;
    const giftCurrent = () => s.giftGift ? data.giftCount : data.coins;
    const giftUnit = () => s.giftGift ? s.giftGift.replace(/s$/i, '') + 's' : 'coins';

    const top = (map, key) => Object.values(map).sort((a, b) => b[key] - a[key]).slice(0, Math.max(1, Math.min(20, Number(s.topCount) || 5)))
      .map(u => ({ name: u.name, avatar: u.avatar || null, [key]: u[key] }));
    const goal = (title, current, target, unit, style, color) => ({ title, unit, target, current, money: false, style, color,
      showTitle: true, showCount: true, showPercent: true, confetti: true });

    let pubT = null, saveT = null;
    const publishNow = () => {
      clearTimeout(pubT); pubT = null;
      ctx.setState({
        gifters: top(data.gifters, 'coins'), likers: top(data.likers, 'likes'),
        totals: { likes: data.likes, coins: data.coins },
        board: { style: s.boardStyle, color: s.boardColor, title: s.boardTitle !== false, count: Number(s.topCount) || 5 },
        likeGoal: goal(s.likeTitle, data.likes, likeTarget(), 'likes', s.likeStyle, s.likeColor),
        giftGoal: goal(s.giftTitle, giftCurrent(), giftTarget(), giftUnit(), s.giftStyle, s.giftColor),
        heartColor: s.heartColor
      });
    };
    // Likes arrive many times a second: send at most ~4 updates a second and save every few seconds
    const publish = () => { pubT ??= setTimeout(publishNow, 250); clearTimeout(saveT); saveT = setTimeout(() => ctx.store.save(data), 3000); };

    const raised = {};
    const checkGoal = (which, before, now, target, title, unit, step) => {
      if (!(before < target && now >= target)) return;
      if (s.celebrate) ctx.toast({ title: 'GOAL REACHED', text: `${title} — ${target.toLocaleString()} ${unit} 🎉`, duration: 10 });
      if ((Number(step) || 0) > 0) {
        clearTimeout(raised[which]);
        raised[which] = setTimeout(() => {
          const key = which === 'like' ? 'likeTarget' : 'giftTarget', cur = which === 'like' ? data.likes : giftCurrent();
          let t = which === 'like' ? likeTarget() : giftTarget();
          while (cur >= t) t += Number(step);
          data[key] = t; publishNow(); ctx.store.save(data);
        }, 8000);
      }
    };

    const who = u => u?.id || u?.login || u?.name || 'someone';
    const remember = (map, u) => (map[who(u)] ||= { name: u?.name || 'someone', avatar: u?.avatar || null, coins: 0, likes: 0 });

    // "X joined": batched so a busy LIVE doesn't flood the chat
    let joinBuf = [], joinT = null;
    const flushJoins = () => {
      joinT = null;
      const list = joinBuf; joinBuf = [];
      if (!list.length) return;
      const label = list.length === 1 ? 'joined' : `and ${list.length - 1} other${list.length > 2 ? 's' : ''} joined`;
      ctx.hub.push({ platform: 'tiktok', kind: 'event', user: list[0], text: '', chatOnly: !s.joinsOnOverlay,
        event: { type: 'join', label } });
    };

    const onTikTok = e => {
      if (e.type === 'live') {
        if (s.resetEachStream && e.roomId && data.roomId && e.roomId !== data.roomId) {
          fresh(); delete data.likeTarget; delete data.giftTarget;
        }
        if (e.roomId) data.roomId = e.roomId;
        ctx.store.save(data); publishNow();
      } else if (e.type === 'join') {
        if (!s.joins) return;
        joinBuf.push(e.user);
        joinT ??= setTimeout(flushJoins, 3000);
      } else if (e.type === 'like') {
        const before = data.likes;
        // TikTok sometimes sends the LIVE's running total: never count below it
        data.likes = Math.max(data.likes + e.count, s.resetEachStream && e.total ? e.total : 0);
        remember(data.likers, e.user).likes += e.count;
        ctx.broadcast('likes', { count: e.count, color: s.heartColor });
        checkGoal('like', before, data.likes, likeTarget(), s.likeTitle, 'likes', s.likeNext);
        publish();
      } else if (e.type === 'gift') {
        const before = giftCurrent();
        data.coins += e.coins || 0;
        if (s.giftGift && String(e.giftName).toLowerCase().replace(/s$/, '') === s.giftGift.toLowerCase().replace(/s$/, '')) data.giftCount += e.count || 1;
        const g = remember(data.gifters, e.user); g.coins += e.coins || 0;
        checkGoal('gift', before, giftCurrent(), giftTarget(), s.giftTitle, giftUnit(), s.giftNext);
        publish();
      }
    };
    ctx.hub.on('tiktok', onTikTok);

    // Joins are chat-only: keep them out of the event list, goals and highlights.
    // Chat from someone who gifted this LIVE gets a glow: pink, then purple at 100 coins, gold at 1,000.
    ctx.onMessage(msg => {
      if (msg.event?.type === 'join') msg.highlight = false;
      else if (s.gifterGlow !== false && msg.platform === 'tiktok' && (msg.kind !== 'event' || msg.event?.type === 'gift')) {
        const g = data.gifters[who(msg.user)];
        if (g?.coins > 0) {
          const fx = ['lightning', 'fire', 'flash', 'glow'].includes(s.gifterFx) ? s.gifterFx : 'lightning';
          msg.gifter = { coins: g.coins, tier: g.coins >= 1000 ? 'gold' : g.coins >= 100 ? 'purple' : 'pink', fx };
          if (msg.kind === 'event' && s.panelBurst !== false) msg.gifter.burst = true;   // the gift itself: burst the whole panel
        }
      }
      return msg;
    });

    ctx.action('reset', () => { fresh(); delete data.likeTarget; delete data.giftTarget; ctx.store.save(data); publishNow(); });
    // Test: a fake gift (with the panel burst) and a chat message from that gifter
    ctx.action('testgift', ({ tier } = {}) => {
      const t = ['pink', 'purple', 'gold'].includes(tier) ? tier : 'gold';
      const coins = { pink: 5, purple: 300, gold: 1250 }[t];
      const fx = ['lightning', 'fire', 'flash', 'glow'].includes(s.gifterFx) ? s.gifterFx : 'lightning';
      const user = { id: 'vc-test-' + t, name: { pink: 'luna.gg', purple: 'NovaBlaze', gold: 'PixelDrifter' }[t] + ' (test)', roles: {} };
      ctx.hub.push({ platform: 'tiktok', kind: 'event', user, text: '', event: { type: 'gift', label: t === 'gold' ? 'sent Lion ×1' : 'sent Rose ×5' },
        gifter: { coins, tier: t, fx, burst: s.panelBurst !== false } });
      setTimeout(() => ctx.hub.push({ platform: 'tiktok', kind: 'chat', user, text: 'LETS GOOO 🔥 love the stream!', gifter: { coins, tier: t, fx } }), 1200);
    });
    ctx.action('hearts', () => { ctx.broadcast('likes', { count: 15, color: s.heartColor }); });

    publishNow();
    return () => { ctx.hub.off('tiktok', onTikTok); clearTimeout(pubT); clearTimeout(saveT); clearTimeout(joinT); Object.values(raised).forEach(clearTimeout); ctx.store.save(data); };
  }
};
