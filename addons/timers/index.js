// Timed messages: post something to every logged-in chat every N minutes ("Follow me on YouTube!").
// A timer only posts when chat is active (at least `minChatLines` new messages since its last post),
// so it never spams an empty or offline chat.
export default {
  name: 'Timed Messages',
  description: 'Posts your messages to every chat you\'re logged in to, on a timer. Edit them under Chat → Timers.',
  defaults: {
    minChatLines: 5,
    timers: [
      { text: 'Enjoying the stream? Follow so you know when I go live!', minutes: 15, enabled: false },
      { text: 'Type !socials to find me on every platform.', minutes: 25, enabled: false }
    ]
  },

  setup(ctx) {
    const timers = (ctx.settings.timers || []).filter(t => t.enabled !== false && t.text && Number(t.minutes) >= 1);
    const state = timers.map(() => ({ last: Date.now(), lines: 0 }));
    const need = Math.max(0, Number(ctx.settings.minChatLines) || 0);

    ctx.onFinal(msg => {
      if (msg.kind === 'chat' && !msg.test && msg.platform !== 'system') state.forEach(s => s.lines++);
    });

    const iv = setInterval(async () => {
      for (const [i, t] of timers.entries()) {
        const s = state[i];
        if (Date.now() - s.last < t.minutes * 60_000 || s.lines < need) continue;
        s.last = Date.now(); s.lines = 0;
        const res = await ctx.sendChat('all', t.text);
        ctx.log(`posted "${t.text.slice(0, 40)}":`, Object.entries(res || {}).map(([p, r]) => `${p} ${r}`).join(', ') || 'no chats logged in');
      }
    }, 20_000);
    ctx.action('send', ({ index }) => {          // "Send now" button in the dashboard
      const t = (ctx.settings.timers || [])[Number(index)];
      if (!t?.text) throw new Error('no such timer');
      return ctx.sendChat('all', t.text);
    });
    return () => clearInterval(iv);     // stop the timer when settings change / add-ons reload
  }
};
