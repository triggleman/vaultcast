// VaultCast+ · Show on stream: click any chat message or gift and it pops up big over your gameplay for a few seconds.
export default {
  name: 'Show on Stream',
  description: 'VaultCast+: click a chat message or gift to pop it up on stream for a few seconds.',
  enabledByDefault: true,
  defaults: {
    seconds: 10               // how long it stays up (0 = until you hide it)
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('spotlight');
    let current = null, hideT = null;
    const publish = () => ctx.setState(has() ? { shown: current, locked: false } : { shown: null, locked: true });

    function show(m) {
      if (!has()) throw new Error('Show on stream is part of VaultCast+.');
      current = { id: m.id, platform: m.platform, user: { name: m.user?.name, avatar: m.user?.avatar, color: m.user?.color },
        parts: m.parts, text: m.text, kind: m.kind, event: m.event, gifter: m.gifter || null, at: Date.now() };
      publish();
      clearTimeout(hideT);
      const secs = Number(s.seconds);
      if (secs > 0) hideT = setTimeout(hide, secs * 1000);
      return current;
    }
    function hide() { clearTimeout(hideT); current = null; publish(); }

    ctx.action('show', ({ id, text, name, platform }) => {
      if (id) {
        const m = ctx.hub.history.find(x => x.id === id);
        if (!m) throw new Error('That message is too old. Pick a newer one.');
        return show(m);
      }
      if (text) return show({ id: 'custom-' + Date.now(), platform: platform || 'system', kind: 'chat', user: { name: name || 'You' },
        parts: [{ type: 'text', text }], text });
      throw new Error('Nothing to show');
    });
    ctx.action('hide', hide);
    ctx.action('test', () => show({ id: 'test-' + Date.now(), platform: 'tiktok', kind: 'chat', user: { name: 'luna.tv' },
      parts: [{ type: 'text', text: 'that clutch was INSANE 🔥🔥 clip it!!' }], text: 'that clutch was INSANE 🔥🔥 clip it!!' }));

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(hideT); off?.(); };
  }
};
