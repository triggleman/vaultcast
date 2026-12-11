// Copy this folder, rename it (no leading underscore), and it loads automatically.
// Folders starting with "_" are ignored, so this template never runs.
export default {
  name: 'My Add-on',
  description: 'What it does, shown in the dashboard.',
  enabledByDefault: true,

  // Anything here becomes editable in the dashboard (saved to config.json)
  defaults: {
    word: 'hype'
  },

  setup(ctx) {
    // 1. Change or hide messages before they hit the overlay
    ctx.onMessage(msg => {
      // msg.platform  'twitch' | 'youtube' | 'kick' | 'tiktok'
      // msg.user      { name, color, avatar, roles: { owner, mod, vip, sub, member } }
      // msg.text      plain text,  msg.parts  text + emote pieces
      // msg.kind      'chat' | 'event'  (event = sub, gift, cheer, super chat, raid, follow)
      if (msg.text.toLowerCase().includes(ctx.settings.word)) msg.tags.push('HYPE');
      return msg;          // return null to hide the message
    });

    // 2. React to final messages (after every add-on ran)
    ctx.onFinal(msg => {
      if (msg.kind === 'event') ctx.log('event!', msg.user.name, msg.event.label);
    });

    // 3. Show things on the overlay
    // ctx.toast({ title: 'HELLO', text: 'Banner text', duration: 6 });
    // ctx.say('A system line in the chat feed');
    // ctx.reply(msg, 'thanks!');                       // answer in the chat it came from (logged-in platforms)
    // ctx.sendChat('all', 'Stream starting!');        // post to every logged-in chat
    // ctx.broadcast('my-widget', { any: 'data' });   // arrives as type "addon:<folder>:my-widget"

    // Optional: return a cleanup function (runs when add-ons reload)
    return () => {};
  }
};
