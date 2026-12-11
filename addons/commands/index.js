// Chat commands. When anyone types one of these on any platform, a banner pops on
// the overlay — and if you're logged in to that platform (Accounts), it replies in chat too.
export default {
  name: 'Chat Commands',
  description: 'Viewers type !socials, !controller etc. on any platform: a banner shows on the overlay and, if you\'re logged in, it replies in that chat.',
  defaults: {
    cooldownSeconds: 30,
    showBanner: true,
    replyInChat: true,           // needs the platform logged in under Accounts (not TikTok)
    commands: {
      '!socials': 'YouTube @toadfxx  ·  Twitch toadfxx  ·  Kick toadfx  ·  TikTok @toadfx',
      '!youtube': 'youtube.com/@toadfxx',
      '!twitch': 'twitch.tv/toadfxx',
      '!kick': 'kick.com/toadfx',
      '!tiktok': 'tiktok.com/@toadfx',
      '!controller': 'Playing on controller — settings video on the YouTube channel'
    }
  },

  setup(ctx) {
    const last = new Map();
    const commands = Object.fromEntries(
      Object.entries(ctx.settings.commands).map(([k, v]) => [k.toLowerCase(), v]));

    // Runs before the Filter add-on hides "!" messages, because add-ons load alphabetically
    ctx.onMessage(msg => {
      if (msg.kind !== 'chat') return msg;
      const cmd = msg.text.trim().split(/\s+/)[0].toLowerCase();
      const reply = commands[cmd];
      if (!reply) return msg;

      const now = Date.now();
      if (now - (last.get(cmd) || 0) < ctx.settings.cooldownSeconds * 1000) return msg;
      last.set(cmd, now);

      if (ctx.settings.showBanner) ctx.toast({ title: cmd.slice(1).toUpperCase(), text: reply, duration: 8 });
      if (ctx.settings.replyInChat && !msg.test) {
        ctx.reply(msg, reply).then(r => {
          const result = r?.[msg.platform];
          if (result && result !== 'sent' && result !== 'not logged in') ctx.log(`couldn't reply on ${msg.platform}:`, result);
        });
      }
      return msg;
    });
  }
};
