// Chat commands. When anyone types one of these on any platform, VaultCast replies in that chat
// (if you're logged in there) and can pop a banner on the overlay.
// Edit them in the dashboard: Chat → Commands. Replies can use {user} and {platform}.
const LABEL = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok', rumble: 'Rumble', x: 'X' };

export default {
  name: 'Chat Commands',
  description: 'Your own !commands for every chat. Edit them under Chat → Commands.',
  defaults: {
    cooldownSeconds: 30,         // default per-command cooldown
    showBanner: true,            // also pop the answer on the overlay
    replyInChat: true,           // reply in the chat it was typed in (needs that platform logged in; not TikTok)
    commands: {
      '!socials': { response: 'Find me everywhere: add your links in VaultCast → Chat → Commands', cooldown: 30 },
      '!discord': { response: 'Join the Discord: (add your invite link)', cooldown: 30 },
      '!hi': { response: 'Welcome in, {user}! 👋', cooldown: 10 }
    }
  },

  setup(ctx) {
    const last = new Map();
    // A command is either "reply text" (older setups) or { response, cooldown, modOnly, enabled, banner }
    const commands = {};
    for (const [k, v] of Object.entries(ctx.settings.commands || {})) {
      const c = typeof v === 'string' ? { response: v } : { ...v };
      if (c.enabled === false || !c.response) continue;
      commands[k.trim().toLowerCase()] = c;
    }

    // Runs before the Filter add-on hides "!" messages, because add-ons load alphabetically
    ctx.onMessage(msg => {
      if (msg.kind !== 'chat') return msg;
      const cmd = msg.text.trim().split(/\s+/)[0].toLowerCase();
      const c = commands[cmd];
      if (!c) return msg;
      const r = msg.user.roles || {};
      if (c.modOnly && !(r.mod || r.owner)) return msg;

      const now = Date.now(), cool = (c.cooldown ?? ctx.settings.cooldownSeconds) * 1000;
      if (now - (last.get(cmd) || 0) < cool) return msg;
      last.set(cmd, now);

      const text = String(c.response).replaceAll('{user}', msg.user.name || '').replaceAll('{platform}', LABEL[msg.platform] || msg.platform);
      if (ctx.settings.showBanner && c.banner !== false) ctx.toast({ title: cmd.slice(1).toUpperCase(), text, duration: 8 });
      if (ctx.settings.replyInChat && !msg.test) {
        ctx.reply(msg, text).then(res => {
          const result = res?.[msg.platform];
          if (result && result !== 'sent' && result !== 'not logged in') ctx.log(`couldn't reply on ${msg.platform}:`, result);
        });
      }
      return msg;
    });
  }
};
