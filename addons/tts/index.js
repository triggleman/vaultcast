// Text to speech: reads chat out loud. Pick who gets read on each platform.
//   Twitch, Kick, YouTube, Rumble: everyone, subs/members, or mods & VIPs
//   TikTok: everyone, subscribers, followers or gifters
// Plays in OBS (add /widgets/tts.html as a Browser source) or on this computer.
import { voice } from '../../src/tts.js';

const BOTS = ['nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'botrix', 'kickbot', 'sery_bot', 'wizebot', 'vaultcast'];
const PLATFORMS = ['twitch', 'kick', 'youtube', 'rumble', 'x', 'tiktok'];

export default {
  name: 'Text to speech',
  description: 'Reads chat out loud. Choose who gets read on each platform.',
  enabledByDefault: true,

  defaults: {
    who: { twitch: 'off', kick: 'off', youtube: 'off', rumble: 'off', x: 'off', tiktok: 'off' },
    // twitch/kick/youtube/rumble: off · everyone · subs · mods     tiktok: off · everyone · subs · followers · gifters
    command: '',              // e.g. "!tts": only read messages that start with it (blank = every message)
    sayName: true,            // "PixelDrifter says ..."
    playOn: 'obs',            // obs (the TTS browser source) · computer (VaultCast plays it)
    voice: '', rate: 1, volume: 80,
    maxLength: 200,           // characters read from one message
    cooldown: 15,             // seconds before the same person can be read again
    maxQueue: 5,              // messages waiting; older ones are dropped when chat is busy
    skipLinks: true,          // don't read messages with links
    skipCommands: true,       // don't read messages starting with ! (unless it's the TTS command)
    blocked: [],              // never read messages with these words
    paused: false
  },

  setup(ctx) {
    const s = ctx.settings;
    const last = new Map();                 // person → last time read
    let queue = 0, speaking = 0;

    const allowed = msg => {
      const mode = s.who?.[msg.platform] || 'off', r = msg.user?.roles || {};
      if (mode === 'off') return false;
      if (mode === 'everyone') return true;
      if (mode === 'mods') return !!(r.mod || r.owner || r.vip);
      if (mode === 'subs') return !!(r.sub || r.member || r.mod || r.owner);
      if (msg.platform === 'tiktok') {
        if (mode === 'followers') return !!(r.follower || r.sub || r.gifter || msg.gifter);
        if (mode === 'gifters') return !!(r.gifter || msg.gifter);   // TikTok's own flag, or someone who gifted this LIVE
      }
      return false;
    };

    // Turn a chat message into something nice to hear
    const clean = msg => {
      let text = (msg.parts?.length ? msg.parts.filter(p => p.type !== 'emote').map(p => p.text || '').join('') : msg.text || '').trim();
      if (s.command) {
        const c = s.command.trim().toLowerCase();
        if (!text.toLowerCase().startsWith(c + ' ') && text.toLowerCase() !== c) return null;
        text = text.slice(c.length).trim();
      } else if (s.skipCommands && text.startsWith('!')) return null;
      if (s.skipLinks && /(https?:\/\/|www\.|\b[\w-]+\.(com|net|org|gg|tv|io|ly|me|co)\b)/i.test(text)) return null;
      const lower = text.toLowerCase();
      if ((s.blocked || []).some(w => w && lower.includes(String(w).toLowerCase()))) return null;
      text = text.replace(/(.)\1{3,}/g, '$1$1$1')                  // "noooooooo" → "nooo"
        .replace(/\b(\w+)(\s+\1\b){2,}/gi, '$1 $1')                 // "lol lol lol lol" → "lol lol"
        .replace(/[^\p{L}\p{N}\p{P}\s]/gu, ' ')                     // emoji and symbols
        .replace(/\s+/g, ' ').trim();
      if (text.replace(/[\p{P}\s]/gu, '').length < 2) return null;
      const max = Math.max(20, Number(s.maxLength) || 200);
      if (text.length > max) text = text.slice(0, max).replace(/\s+\S*$/, '') + '…';
      return text;
    };
    const spokenName = n => String(n || 'someone').replace(/[_\-.]+/g, ' ').replace(/\d{3,}$/, '').trim() || 'someone';

    async function say(text, extra = {}) {
      if (queue >= Math.max(1, Number(s.maxQueue) || 5)) return false;     // chat is busy: drop instead of falling behind
      queue++;
      try {
        const url = await voice.speak(text, { voice: s.voice, rate: Number(s.rate) || 1 });
        const vol = Number.isFinite(Number(s.volume)) ? Number(s.volume) : 80;
        ctx.broadcast('say', { id: Date.now() + Math.random(), url, text, voice: s.voice, rate: Number(s.rate) || 1,
          volume: Math.max(0, Math.min(100, vol)) / 100, target: s.playOn === 'computer' ? 'computer' : 'obs', ...extra });
        return true;
      } finally { queue--; }
    }

    ctx.onFinal(msg => {
      if (s.paused || msg.kind === 'event' || msg.kind === 'system' || !msg.user) return;
      if (!PLATFORMS.includes(msg.platform)) return;
      const name = (msg.user.login || msg.user.name || '').toLowerCase();
      // mods can type !skip to stop the current message
      if (/^!skip\b/i.test(msg.text || '') && (msg.user.roles?.mod || msg.user.roles?.owner)) { ctx.broadcast('skip', {}); return; }
      if (BOTS.includes(name)) return;
      if (!allowed(msg)) return;
      const key = msg.platform + ':' + (msg.user.id || name);
      const cd = Math.max(0, Number(s.cooldown) || 0) * 1000;
      if (cd && Date.now() - (last.get(key) || 0) < cd) return;
      const text = clean(msg); if (!text) return;
      last.set(key, Date.now());
      say(s.sayName !== false ? `${spokenName(msg.user.name)} says ${text}` : text).catch(e => ctx.log('speech failed: ' + e.message));
    });

    // where: 'here' plays in the VaultCast window (to try voices), 'obs' plays in the OBS source
    ctx.action('test', async ({ text, where } = {}) => {
      const t = String(text || '').trim().slice(0, 200) || 'Hey chat! This is VaultCast text to speech. How do I sound?';
      const ok = await say(t, { test: true, ...(where === 'here' ? { target: 'computer' } : where === 'obs' ? { target: 'obs' } : {}) });
      return { ok, engine: (await voice.voices()).length ? 'computer' : 'browser' };
    });
    ctx.action('skip', () => { ctx.broadcast('skip', {}); return { ok: true }; });
    ctx.action('voices', async () => ({ voices: await voice.voices() }));
    ctx.setState({ playOn: s.playOn, paused: !!s.paused });
    return () => last.clear();
  }
};
