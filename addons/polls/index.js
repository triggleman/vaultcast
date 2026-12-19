// VaultCast+ · One poll across every chat. Viewers vote by typing the option's number (or its name).
// Start it from the dashboard (Widgets → Poll), or mods type: !poll Best map? | Rust | Nuke | Mirage
export default {
  name: 'Polls',
  description: 'VaultCast+: one poll counted across every chat. Viewers vote by typing 1, 2, 3…',
  enabledByDefault: true,
  defaults: {
    style: 'vault',           // vault · clean · light · minimal
    seconds: 60,              // how long a poll stays open
    announce: true,           // post the question and the winner in your chats
    modsCanStart: true,       // mods can type !poll Question | A | B and !endpoll
    command: '!poll',
    endCommand: '!endpoll',
    showResultsFor: 20        // seconds the result stays on stream afterwards
  },

  setup(ctx) {
    const s = ctx.settings;
    const has = () => ctx.plus?.has('polls');
    let poll = null;                // { question, options:[{text,votes}], votes:Map, endsAt, open }
    let endT = null, hideT = null;

    const view = () => poll && {
      question: poll.question, open: poll.open, endsAt: poll.endsAt,
      total: poll.votes.size,
      options: poll.options.map((o, i) => ({ n: i + 1, text: o, votes: [...poll.votes.values()].filter(v => v === i).length })),
      winner: poll.open ? null : poll.winner
    };
    const publish = () => ctx.setState(has() ? { poll: view(), style: s.style || 'vault', locked: false } : { poll: null, locked: true });

    function start({ question, options, seconds }) {
      if (!has()) throw new Error('Polls are part of VaultCast+.');
      question = String(question || '').trim().slice(0, 120);
      options = (options || []).map(o => String(o).trim().slice(0, 60)).filter(Boolean).slice(0, 6);
      if (!question) throw new Error('Type a question.');
      if (options.length < 2) throw new Error('Add at least 2 options.');
      clearTimeout(endT); clearTimeout(hideT);
      const secs = Math.min(Math.max(Number(seconds) || s.seconds || 60, 10), 3600);
      poll = { question, options, votes: new Map(), endsAt: Date.now() + secs * 1000, open: true };
      endT = setTimeout(end, secs * 1000);
      publish();
      if (s.announce) ctx.sendChat('all', `📊 POLL: ${question} · ${options.map((o, i) => `${i + 1}) ${o}`).join('  ')} · Type the number to vote!`);
      return view();
    }

    function end() {
      if (!poll?.open) return view();
      clearTimeout(endT);
      poll.open = false;
      const counts = view().options;
      const top = Math.max(...counts.map(o => o.votes));
      const winners = counts.filter(o => o.votes === top && top > 0);
      poll.winner = winners.length === 1 ? winners[0].n : null;
      publish();
      if (s.announce) {
        const total = poll.votes.size;
        const line = !total ? `📊 Poll closed: ${poll.question} · no votes` :
          winners.length === 1 ? `📊 Poll result: ${winners[0].text} wins with ${top} of ${total} votes (${Math.round(top / total * 100)}%)` :
          `📊 Poll result: it's a tie between ${winners.map(w => w.text).join(' and ')} (${top} votes each)`;
        ctx.sendChat('all', line);
      }
      hideT = setTimeout(() => { poll = null; publish(); }, (Number(s.showResultsFor) || 20) * 1000);
      return view();
    }

    function hide() { clearTimeout(endT); clearTimeout(hideT); poll = null; publish(); }

    ctx.onIncoming(msg => {
      if (msg.kind !== 'chat' || !has()) return;
      const text = (msg.text || '').trim();
      const staff = msg.user?.roles?.owner || msg.user?.roles?.mod;
      if (staff && s.modsCanStart) {
        const lower = text.toLowerCase();
        if (lower === s.endCommand) return end();
        if (lower.startsWith(s.command + ' ')) {
          const [q, ...opts] = text.slice(s.command.length).split('|');
          try { start({ question: q, options: opts }); } catch (e) { ctx.reply(msg, e.message); }
          return;
        }
      }
      if (!poll?.open) return;
      let pick = /^\d$/.test(text) ? Number(text) - 1 : poll.options.findIndex(o => o.toLowerCase() === text.toLowerCase());
      if (pick < 0 || pick >= poll.options.length) return;
      // One vote per person per platform; voting again changes the vote
      poll.votes.set(`${msg.platform}:${(msg.user.login || msg.user.name || '').toLowerCase()}`, pick);
      clearTimeout(poll.pubT); poll.pubT = setTimeout(publish, 250);
    });

    ctx.action('start', start);
    ctx.action('end', end);
    ctx.action('hide', hide);
    ctx.action('style', ({ style } = {}) => { ctx.saveSettings({ style: ['vault', 'clean', 'light', 'minimal'].includes(style) ? style : 'vault' }); publish(); return { ok: true }; });
    // Fills a running poll with fake votes, to see how it looks
    ctx.action('test', () => {
      if (!poll?.open) start({ question: 'What should we play next?', options: ['Warzone', 'Fortnite', 'Minecraft'], seconds: 60 });
      const plats = ['twitch', 'youtube', 'kick', 'tiktok'];
      for (let i = 0; i < 24; i++) poll.votes.set(`test:${Date.now()}:${i}`, [0, 0, 1, 0, 2, 1, 0, 1][i % 8]);
      void plats; publish(); return view();
    });

    const off = ctx.plus?.onChange(publish);
    publish();
    return () => { clearTimeout(endT); clearTimeout(hideT); off?.(); };
  }
};
