// VaultCast+ · End credits: a scrolling thank-you to everyone from this stream, from every platform.
// Counts start fresh when VaultCast has been quiet for a few hours (a new stream), or when you click Reset.
export default {
  name: 'End Credits',
  description: 'VaultCast+: scrolling end credits thanking this stream\'s chatters, subs, gifters, raiders and tippers.',
  enabledByDefault: true,
  defaults: {
    title: 'Thanks for watching!',
    subtitle: '',
    speed: 60,                // pixels per second
    showChatters: true, showSubs: true, showGifters: true, showTips: true, showRaids: true, showFollows: true, showMods: true,
    newStreamAfterHours: 4    // quiet this long = the next message starts a new list
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('credits');
    const data = ctx.store.get();
    const LISTS = ['chatters', 'subs', 'gifters', 'tips', 'raids', 'follows', 'mods'];
    const fresh = () => { for (const k of LISTS) data[k] = {}; data.last = Date.now(); };
    if (!data.chatters) fresh();
    let saveT = null, pubT = null;

    const sorted = k => Object.values(data[k] || {}).sort((a, b) => (b.n || 0) - (a.n || 0)).map(x => ({ name: x.name, platform: x.platform }));
    const view = () => ({
      title: s.title, subtitle: s.subtitle, speed: Number(s.speed) || 60,
      sections: [
        s.showSubs && ['New subs & members', sorted('subs')],
        s.showGifters && ['Gifters', sorted('gifters')],
        s.showTips && ['Bits, Super Chats & tips', sorted('tips')],
        s.showRaids && ['Raiders', sorted('raids')],
        s.showFollows && ['New followers', sorted('follows')],
        s.showMods && ['Mods', sorted('mods')],
        s.showChatters && ['Chat', sorted('chatters')]
      ].filter(Boolean).filter(([, list]) => list.length).map(([title, names]) => ({ title, names }))
    });
    const publish = () => ctx.setState(has() ? { credits: view(), locked: false } : { credits: null, locked: true });
    const changed = () => {
      clearTimeout(saveT); saveT = setTimeout(() => ctx.store.save(data), 2000);
      clearTimeout(pubT); pubT = setTimeout(publish, 1500);
    };
    const add = (list, user, platform, n = 1) => {
      if (!user?.name) return;
      const key = `${platform}:${user.name.toLowerCase()}`;
      const e = data[list][key] || { name: user.name, platform, n: 0 };
      e.n += n; data[list][key] = e;
    };

    ctx.onFinal(msg => {
      if (msg.test || msg.platform === 'system' || !msg.user?.name) return;
      const now = Date.now();
      if (now - (data.last || 0) > (Number(s.newStreamAfterHours) || 4) * 3600000) fresh();
      data.last = now;
      if (msg.kind === 'chat') {
        add('chatters', msg.user, msg.platform);
        if (msg.user.roles?.mod) add('mods', msg.user, msg.platform);
      } else if (msg.kind === 'event' && msg.event) {
        const t = msg.event.type;
        if (t === 'sub' || t === 'member') add('subs', msg.user, msg.platform);
        else if (t === 'giftsub' || t === 'gift') add('gifters', msg.user, msg.platform, Number(msg.event.amount) || 1);
        else if (t === 'cheer' || t === 'superchat' || t === 'rant') add('tips', msg.user, msg.platform);
        else if (t === 'raid') add('raids', msg.user, msg.platform);
        else if (t === 'follow') add('follows', msg.user, msg.platform);
        else return;
      } else return;
      changed();
    });

    ctx.action('roll', () => { if (!has()) throw new Error('End credits are part of VaultCast+.'); publish(); ctx.broadcast('roll', {}); return { ok: true }; });
    ctx.action('reset', () => { fresh(); ctx.store.save(data); publish(); return { ok: true }; });
    ctx.action('get', () => view());
    ctx.action('test', () => {
      const fake = { twitch: ['Kai_Plays', 'pixelpete', 'GG_Gary'], tiktok: ['luna.tv', 'nova', 'sk8rboi'], youtube: ['MrBlaze', 'Ava Lin'], kick: ['ZeroCool'], rumble: ['RumbleRay'] };
      for (const [platform, names] of Object.entries(fake)) names.forEach(name => add('chatters', { name }, platform));
      add('subs', { name: 'Kai_Plays' }, 'twitch'); add('subs', { name: 'MrBlaze' }, 'youtube');
      add('gifters', { name: 'luna.tv' }, 'tiktok', 30); add('gifters', { name: 'ZeroCool' }, 'kick', 5);
      add('tips', { name: 'Ava Lin' }, 'youtube'); add('raids', { name: 'GG_Gary' }, 'twitch'); add('follows', { name: 'sk8rboi' }, 'tiktok');
      add('mods', { name: 'pixelpete' }, 'twitch');
      ctx.store.save(data); publish(); ctx.broadcast('roll', {}); return { ok: true };
    });

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(saveT); clearTimeout(pubT); ctx.store.save(data); off?.(); };
  }
};
