// Pin one chat message on screen — from any platform.
// Pin it from the dashboard (Recent chat → Pin), or mods type "!pin username" in any chat.
export default {
  name: 'Pinned Message',
  description: 'Pin a chat message from any platform to its own on-screen widget. Mods can use !pin username / !unpin.',
  defaults: {
    modsCanPin: true,
    pinCommand: '!pin',
    unpinCommand: '!unpin',
    autoUnpinMinutes: 0          // 0 = stays until you unpin
  },

  setup(ctx) {
    const s = ctx.settings;
    const latestByUser = new Map();      // "name" -> last message they sent (any platform)
    let timer = null;

    const publish = () => ctx.setState(ctx.store.get().pinned ? ctx.store.get() : { pinned: null });

    function pin(message, by = 'you') {
      const clean = {
        id: message.id, platform: message.platform, user: message.user,
        parts: message.parts, text: message.text, kind: message.kind, event: message.event
      };
      ctx.store.save({ pinned: clean, by, at: Date.now() });
      publish();
      clearTimeout(timer);
      if (s.autoUnpinMinutes > 0) timer = setTimeout(unpin, s.autoUnpinMinutes * 60_000);
      return clean;
    }
    function unpin() { clearTimeout(timer); ctx.store.save({ pinned: null }); publish(); }

    ctx.onFinal(msg => {
      if (msg.test && msg.text.startsWith('!')) return;
      if (msg.kind === 'chat') latestByUser.set((msg.user.name || '').toLowerCase(), msg);
    });

    ctx.onIncoming(msg => {
      if (!s.modsCanPin || msg.kind !== 'chat') return;
      const isStaff = msg.user.roles.owner || msg.user.roles.mod;
      if (!isStaff) return;
      const [cmd, ...rest] = msg.text.trim().split(/\s+/);
      if (cmd.toLowerCase() === s.unpinCommand) return unpin();
      if (cmd.toLowerCase() !== s.pinCommand) return;
      const who = (rest[0] || '').replace(/^@/, '').toLowerCase();
      if (who && latestByUser.has(who)) return pin(latestByUser.get(who), msg.user.name);
      // "!pin some text" with no matching user → pin the text itself, credited to the mod
      if (rest.length) pin({ ...msg, id: msg.id, parts: [{ type: 'text', text: rest.join(' ') }], text: rest.join(' ') }, msg.user.name);
    });

    // Dashboard buttons
    ctx.action('pin', ({ id, text, name, platform }) => {
      if (id) {
        const m = ctx.hub.history.find(x => x.id === id);
        if (!m) throw new Error('That message is too old to pin — pick a newer one');
        return pin(m);
      }
      if (text) return pin({ id: 'custom-' + Date.now(), platform: platform || 'system', kind: 'chat',
        user: { name: name || 'ToadFx', roles: { owner: true } }, parts: [{ type: 'text', text }], text });
      throw new Error('Nothing to pin');
    });
    ctx.action('unpin', () => unpin());
    ctx.action('get', () => ctx.store.get());

    publish();
    if (s.autoUnpinMinutes > 0 && ctx.store.get().pinned) {
      const left = ctx.store.get().at + s.autoUnpinMinutes * 60_000 - Date.now();
      timer = setTimeout(unpin, Math.max(0, left));
    }
    return () => clearTimeout(timer);
  }
};
