// Keeps the overlay clean: hides bots and commands, masks blocked words, drops link spam.
export default {
  name: 'Chat Filter',
  description: 'Hides bot accounts and !commands, masks blocked words, and can hide links.',
  defaults: {
    hideBots: ['nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'botrix', 'kickbot', 'sery_bot'],
    hideCommands: true,          // messages starting with "!" (the Commands add-on still sees them first)
    blockedWords: [],            // e.g. ["badword1", "badword2"] — replaced with ****
    hideLinks: false,            // hide messages containing links from non-mods
    maxLength: 300               // cut very long messages
  },

  setup(ctx) {
    const s = ctx.settings;
    const bots = new Set(s.hideBots.map(b => b.toLowerCase()));
    const blocked = s.blockedWords.filter(Boolean).map(w =>
      new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'));
    const linkRe = /(https?:\/\/|www\.)\S+|\b\S+\.(com|net|gg|tv|io|ly|xyz)\b/i;

    ctx.onMessage(msg => {
      const who = (msg.user.login || msg.user.name || '').toLowerCase();
      if (bots.has(who)) return null;
      if (msg.kind === 'chat' && s.hideCommands && msg.text.trim().startsWith('!')) return null;

      const trusted = msg.user.roles.owner || msg.user.roles.mod;
      if (s.hideLinks && !trusted && msg.kind === 'chat' && linkRe.test(msg.text)) return null;

      if (blocked.length || s.maxLength) {
        let budget = s.maxLength || Infinity;
        msg.parts = msg.parts.map(p => {
          if (p.type !== 'text') return p;
          let t = p.text;
          for (const re of blocked) t = t.replace(re, m => '*'.repeat(m.length));
          if (t.length > budget) t = t.slice(0, Math.max(0, budget)) + '…';
          budget -= t.length;
          return { ...p, text: t };
        });
        msg.text = msg.parts.map(p => p.type === 'text' ? p.text : p.name).join('');
      }
      return msg;
    });
  }
};
