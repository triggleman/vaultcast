// Makes the important stuff pop: first-time chatters, mentions of you, and keywords you pick.
export default {
  name: 'Highlights',
  description: 'Tags first chatters of the stream, and highlights mentions of you and any keywords you set.',
  defaults: {
    firstChatterTag: true,
    myNames: [],                              // your names: messages mentioning these get highlighted
    keywords: [],                             // extra words that highlight a message
    highlightEvents: true                     // subs, gifts, super chats always highlighted
  },

  setup(ctx) {
    const s = ctx.settings;
    const seen = new Set();
    const words = [...s.myNames, ...s.keywords].filter(Boolean).map(w => w.toLowerCase());

    ctx.onMessage(msg => {
      if (msg.platform === 'system') return msg;
      const key = `${msg.platform}:${(msg.user.login || msg.user.name || '').toLowerCase()}`;

      if (s.firstChatterTag && msg.kind === 'chat' && !seen.has(key)) {
        msg.tags.push('FIRST');
      }
      seen.add(key);

      const lower = msg.text.toLowerCase();
      if (words.some(w => lower.includes(w))) msg.highlight = true;
      if (s.highlightEvents && msg.kind === 'event') msg.highlight = true;
      return msg;
    });
  }
};
