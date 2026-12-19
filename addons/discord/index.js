// Discord: a go-live announcement when you start streaming, and a recap when you finish.
// Uses a Discord webhook (Server Settings → Integrations → Webhooks → Copy URL). No bot needed.
const NAMES = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok', rumble: 'Rumble' };
const ICONS = { twitch: '🟣', youtube: '🔴', kick: '🟢', tiktok: '🎵', rumble: '🟩' };
const GOLD = 0xF7C948;
const COLORS = { twitch: 0x9146FF, youtube: 0xFF0033, kick: 0x53FC18, tiktok: 0xFE2C55, rumble: 0x85C742 };
export const WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

export default {
  name: 'Discord',
  description: 'Post a go-live announcement and a stream recap to your Discord server.',
  enabledByDefault: true,

  defaults: {
    webhook: '',                 // main channel: the recap, and platforms without a channel of their own
    hooks: { twitch: '', youtube: '', kick: '', tiktok: '', rumble: '' },   // a channel per platform (optional)
    roles: { twitch: '', youtube: '', kick: '', tiktok: '', rumble: '' },   // a role to ping in that platform's post (optional)
    name: '',                    // "{name} is live" (blank = your channel name)
    golive: true,
    goliveText: '{name} is live! Come hang out 👇',
    ping: 'none',                // none · everyone · here · role
    roleId: '',
    platforms: { twitch: true, youtube: true, kick: true, tiktok: true, rumble: true },
    markEnded: true,             // change the announcement to "was live" when you finish
    recap: true,
    endAfter: 5                  // minutes with every platform offline before the stream counts as over
  },

  setup(ctx) {
    const s = ctx.settings, hub = ctx.hub, config = ctx.config;
    const data = ctx.store.get();   // { session: { ... } } survives a restart mid-stream
    const save = () => ctx.store.save(data);

    // ── who's live ──
    const isLive = p => p === 'youtube' ? !!hub.ytLiveId : p === 'tiktok' ? hub.status?.tiktok?.state === 'connected' : hub.viewers?.[p] != null;
    const livePlatforms = () => Object.keys(NAMES).filter(p => s.platforms?.[p] !== false && isLive(p));
    const channelOf = p => {
      const c = config?.platforms?.[p] || {}, info = hub.liveInfo?.[p];
      if (p === 'twitch') return info?.login || c.channel;
      if (p === 'kick') return info?.login || c.channel;
      if (p === 'youtube') return c.handle || '';
      if (p === 'tiktok') return c.username;
      return c.channel || '';
    };
    const linkOf = p => {
      const ch = channelOf(p);
      if (p === 'twitch' && ch) return `https://twitch.tv/${ch}`;
      if (p === 'kick' && ch) return `https://kick.com/${ch}`;
      if (p === 'youtube') return hub.ytLiveId ? `https://youtube.com/watch?v=${hub.ytLiveId}` : ch ? `https://youtube.com/${ch}/live` : null;
      if (p === 'tiktok' && ch) return `https://www.tiktok.com/@${String(ch).replace(/^@/, '')}/live`;
      if (p === 'rumble' && ch) return /^https:/.test(ch) ? ch : `https://rumble.com/c/${ch}`;
      return null;
    };
    const myName = () => s.name?.trim() || config?.platforms?.youtube?.title || channelOf('twitch') || channelOf('kick') || channelOf('tiktok') || 'We';
    const fmtDur = ms => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m` : `${m}m`; };

    // ── talking to Discord ──
    const ownHook = p => WEBHOOK_RE.test(s.hooks?.[p] || '') ? s.hooks[p] : null;
    const mainHook = () => WEBHOOK_RE.test(s.webhook || '') ? s.webhook : null;
    const urlFor = dest => dest === 'main' ? mainHook() : ownHook(dest);
    async function hook(method, path, body, dest = 'main') {
      const url = urlFor(dest);
      if (!url) throw new Error('Add your Discord webhook link first.');
      const res = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
      if (res.status === 429) { const r = await res.json().catch(() => ({})); throw new Error(`Discord says slow down (try again in ${Math.ceil(r.retry_after || 1)}s).`); }
      if (res.status === 404 || res.status === 401) throw new Error("That webhook link doesn't work anymore. It may have been deleted in Discord.");
      if (!res.ok) throw new Error(`Discord answered ${res.status}`);
      return res.status === 204 ? {} : res.json();
    }
    const ping = dest => {
      const role = dest && dest !== 'main' && /^\d{5,25}$/.test(s.roles?.[dest] || '') ? s.roles[dest] : null;
      if (role) return { content: `<@&${role}>`, allowed_mentions: { roles: [role] } };
      if (s.ping === 'everyone') return { content: '@everyone', allowed_mentions: { parse: ['everyone'] } };
      if (s.ping === 'here') return { content: '@here', allowed_mentions: { parse: ['everyone'] } };
      if (s.ping === 'role' && /^\d{5,25}$/.test(s.roleId || '')) return { content: `<@&${s.roleId}>`, allowed_mentions: { roles: [s.roleId] } };
      return { content: '', allowed_mentions: { parse: [] } };
    };

    const mainPlatforms = sess => sess.platforms.filter(p => !ownHook(p));
    function goliveEmbed(sess, ended) {
      const plats = mainPlatforms(sess).length ? mainPlatforms(sess) : sess.platforms;
      const info = hub.liveInfo?.twitch || hub.liveInfo?.kick || {};
      const title = (ended ? '{name} was live' : s.goliveText || '{name} is live!').replaceAll('{name}', myName()).slice(0, 250);
      const links = plats.map(p => { const l = linkOf(p) || sess.links?.[p]; return l ? `${ICONS[p]} **[${NAMES[p]}](${l})**` : `${ICONS[p]} ${NAMES[p]}`; });
      const fields = [];
      if (info.game) fields.push({ name: 'Playing', value: String(info.game).slice(0, 200), inline: true });
      if (ended) fields.push({ name: 'Streamed for', value: fmtDur(sess.ended - sess.started), inline: true });
      const e = {
        title, color: ended ? 0x555555 : GOLD,
        url: linkOf(plats[0]) || sess.links?.[plats[0]] || undefined,
        description: [(sess.title || info.title) ? `**${String(sess.title || info.title).slice(0, 300)}**` : '', ended ? '' : 'Watch on:', links.join('\n')].filter(Boolean).join('\n'),
        fields, footer: { text: 'VaultCast · Made by ToadFx' }, timestamp: new Date(sess.started).toISOString()
      };
      // Twitch gives a live preview picture; fall back to the YouTube thumbnail
      const tw = plats.includes('twitch') && channelOf('twitch'), yt = plats.includes('youtube') && hub.ytLiveId;
      if (!ended && (tw || yt)) e.image = { url: tw ? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${String(tw).toLowerCase()}-1280x720.jpg?t=${sess.started}` : `https://i.ytimg.com/vi/${yt}/maxresdefault_live.jpg` };
      return e;
    }

    // A platform's own channel: "ToadFx is live on Twitch!" in that platform's color
    function platformEmbed(sess, p, ended) {
      const info = hub.liveInfo?.[p] || {}, link = linkOf(p) || sess.links?.[p];
      const msg = String(s.goliveText || '').replaceAll('{name}', myName()).replace(/^.*?\bis live!?\s*/i, '').trim();
      const e = {
        title: `${ended ? `${myName()} was live on` : `${myName()} is live on`} ${NAMES[p]}${ended ? '' : '!'}`.slice(0, 250),
        color: ended ? 0x555555 : COLORS[p], url: link || undefined,
        description: [ended ? '' : msg, info.title || sess.title ? `**${String(info.title || sess.title).slice(0, 300)}**` : '', link && !ended ? `${ICONS[p]} **[Watch on ${NAMES[p]}](${link})**` : ''].filter(Boolean).join('\n\n'),
        fields: [], footer: { text: 'VaultCast · Made by ToadFx' }, timestamp: new Date(sess.started).toISOString()
      };
      if (info.game) e.fields.push({ name: 'Playing', value: String(info.game).slice(0, 200), inline: true });
      if (ended) e.fields.push({ name: 'Streamed for', value: fmtDur(sess.ended - sess.started), inline: true });
      if (!ended && p === 'twitch' && channelOf('twitch')) e.image = { url: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${String(channelOf('twitch')).toLowerCase()}-1280x720.jpg?t=${sess.started}` };
      if (!ended && p === 'youtube' && hub.ytLiveId) e.image = { url: `https://i.ytimg.com/vi/${hub.ytLiveId}/maxresdefault_live.jpg` };
      return e;
    }

    function recapEmbed(sess) {
      const r = sess.stats, lines = [];
      const n = v => Number(v || 0).toLocaleString('en-US');
      lines.push(`⏱️ **Streamed for:** ${fmtDur(sess.ended - sess.started)} on ${sess.platforms.map(p => NAMES[p]).join(', ')}`);
      if (sess.peak) lines.push(`👀 **Peak viewers:** ${n(sess.peak)}`);
      lines.push(`💬 **Chat messages:** ${n(r.messages)}`);
      const sup = [];
      if (r.follow) sup.push(`${n(r.follow)} new follower${r.follow === 1 ? '' : 's'}`);
      if (r.sub) sup.push(`${n(r.sub)} sub${r.sub === 1 ? '' : 's'}/member${r.sub === 1 ? '' : 's'}`);
      if (r.giftsub) sup.push(`${n(r.giftsub)} gifted sub${r.giftsub === 1 ? '' : 's'}`);
      if (r.bits) sup.push(`${n(r.bits)} bits`);
      if (r.money) sup.push(`$${r.money.toFixed(2)} in Super Chats & Rants`);
      if (r.coins) sup.push(`${n(r.coins)} TikTok coins`);
      if (r.raids) sup.push(`${n(r.raids)} raid${r.raids === 1 ? '' : 's'}`);
      if (sup.length) lines.push(`🎉 **Support:** ${sup.join(' · ')}`);
      const top = Object.values(r.chatters || {}).sort((a, b) => b.n - a.n).slice(0, 3);
      if (top.length) lines.push(`🏆 **Top chatters:** ${top.map((c, i) => `${['🥇', '🥈', '🥉'][i]} ${c.name} (${n(c.n)})`).join('  ')}`);
      const gifters = Object.values(r.supporters || {}).sort((a, b) => b.n - a.n).slice(0, 3);
      if (gifters.length) lines.push(`💎 **Top supporters:** ${gifters.map(g => g.name).join(', ')}`);
      lines.push('', 'Thanks for hanging out! 💛');
      return { title: `📊 Stream recap: ${myName()}`, color: GOLD, description: lines.join('\n').slice(0, 4000),
        footer: { text: 'VaultCast · Made by ToadFx' }, timestamp: new Date(sess.ended).toISOString() };
    }

    // ── the stream session ──
    const freshStats = () => ({ messages: 0, follow: 0, sub: 0, giftsub: 0, bits: 0, money: 0, coins: 0, raids: 0, chatters: {}, supporters: {} });
    // One post per destination: each platform with its own channel, plus one in the main channel for the rest
    async function post(sess, dest) {
      const body = dest === 'main' ? { embeds: [goliveEmbed(sess)] } : { embeds: [platformEmbed(sess, dest)] };
      try {
        const m = await hook('POST', '?wait=true', { ...ping(dest), username: 'VaultCast', ...body }, dest);
        sess.msgs[dest] = m.id; save();
      } catch (e) { ctx.log(`go-live post (${dest}) failed: ` + e.message); ctx.toast({ title: 'DISCORD', text: "Couldn't post the go-live message: " + e.message, duration: 8 }); }
    }
    async function announce(sess, plats) {
      if (!s.golive) return;
      let posted = 0;
      for (const p of plats) if (ownHook(p) && !sess.msgs[p]) { await post(sess, p); posted++; }
      if (plats.some(p => !ownHook(p)) && mainHook()) {
        if (sess.msgs.main) await updateAnnouncement(false, 'main');
        else { await post(sess, 'main'); posted++; }
      }
      if (posted) ctx.toast({ title: 'DISCORD', text: 'Go-live announcement posted.', duration: 5 });
    }
    async function startSession(plats) {
      const sess = data.session = { started: Date.now(), platforms: plats, peak: 0, stats: freshStats(), msgs: {}, offlineSince: null, links: {} };
      plats.forEach(p => { sess.links[p] = linkOf(p); });
      sess.title = (hub.liveInfo?.twitch || hub.liveInfo?.kick)?.title || null;
      save();
      await announce(sess, plats);
    }
    async function updateAnnouncement(ended, only) {
      const sess = data.session; if (!sess?.msgs) return;
      if (ended && !s.markEnded) return;
      for (const [dest, id] of Object.entries(sess.msgs)) {
        if (only && dest !== only) continue;
        if (!urlFor(dest)) continue;
        const embed = dest === 'main' ? goliveEmbed(sess, ended) : platformEmbed(sess, dest, ended);
        try { await hook('PATCH', `/messages/${id}`, { embeds: [embed], allowed_mentions: { parse: [] } }, dest); }
        catch (e) { ctx.log(`could not update the ${dest} announcement: ` + e.message); }
      }
    }
    async function endSession() {
      const sess = data.session; if (!sess) return;
      sess.ended = sess.offlineSince || Date.now();
      await updateAnnouncement(true);
      if (s.recap && mainHook() && sess.ended - sess.started > 2 * 60_000) {         // skip 1-minute test streams
        try { await hook('POST', '', { username: 'VaultCast', embeds: [recapEmbed(sess)], allowed_mentions: { parse: [] } }); }
        catch (e) { ctx.log('recap post failed: ' + e.message); }
      }
      data.last = { started: sess.started, ended: sess.ended, platforms: sess.platforms, stats: { ...sess.stats, chatters: undefined, supporters: undefined } };
      data.session = null; save();
    }

    let busy = false;
    async function check() {
      if (busy) return; busy = true;
      try {
        const live = livePlatforms(), sess = data.session;
        if (!sess) { if (live.length) await startSession(live); return; }
        sess.msgs ||= sess.msgId ? { main: sess.msgId } : {};          // sessions saved by 1.13.0
        const total = live.reduce((t, p) => t + (Number(hub.viewers?.[p]) || 0), 0);
        if (total > sess.peak) sess.peak = total;
        const added = live.filter(p => !sess.platforms.includes(p));
        if (added.length) { sess.platforms.push(...added); added.forEach(p => { sess.links[p] = linkOf(p); }); save(); await announce(sess, added); }
        if (live.length) { if (sess.offlineSince) { sess.offlineSince = null; save(); } }
        else {
          sess.offlineSince ||= Date.now(); save();
          if (Date.now() - sess.offlineSince >= Math.max(1, Number(s.endAfter) || 5) * 60_000) await endSession();
        }
      } finally { busy = false; }
    }
    const every = Math.max(0.1, Number(s.checkSeconds) || 20) * 1000;   // checkSeconds isn't in the dashboard; tests use it
    const timer = setInterval(() => check().catch(e => ctx.log(e.message)), every);
    const first = setTimeout(() => check().catch(() => {}), Math.min(8000, every));

    // ── count things for the recap ──
    const money = l => { const m = String(l || '').match(/\$\s?([\d,]+(?:\.\d+)?)/); return m ? Number(m[1].replace(/,/g, '')) : 0; };
    const numIn = l => Number((String(l || '').match(/[\d,]+/) || ['0'])[0].replace(/,/g, '')) || 0;
    ctx.onFinal(m => {
      const sess = data.session; if (!sess || m.kind === 'system') return;
      const r = sess.stats, who = m.user?.name || 'someone';
      if (m.kind !== 'event') {
        r.messages++;
        const k = m.platform + ':' + (m.user?.id || who);
        (r.chatters[k] ||= { name: who, n: 0 }).n++;
        return;
      }
      const t = m.event?.type, amt = Number(m.event?.amount) || 0;
      const support = n => { (r.supporters[m.platform + ':' + who] ||= { name: who, n: 0 }).n += n; };
      if (t === 'follow') r.follow++;
      else if (t === 'sub' || t === 'member') { r.sub++; support(5); }
      else if (t === 'giftsub') { const n = amt || numIn(m.event.label) || 1; r.giftsub += n; support(5 * n); }
      else if (t === 'cheer') { const n = amt || numIn(m.event.label); r.bits += n; support(n / 100); }
      else if (t === 'superchat' || t === 'rant') { const n = money(m.event.label) || amt; r.money += n; support(n); }
      else if (t === 'gift') support(1);
      else if (t === 'raid') r.raids++;
    });
    // TikTok coins come from the TikTok connector's gift events
    const onTikTok = e => { if (e.type === 'gift' && data.session) { data.session.stats.coins += e.coins || 0; } };
    hub.on('tiktok', onTikTok);
    // save counts now and then (not on every message)
    const saver = setInterval(() => { if (data.session) save(); }, 30_000);

    // ── dashboard buttons ──
    ctx.action('test', async () => {
      const all = Object.keys(NAMES).filter(p => s.platforms?.[p] !== false);
      const fake = { started: Date.now() - 5000, platforms: all, links: {} };
      all.forEach(p => { fake.links[p] = linkOf(p); });
      let sent = 0;
      for (const p of all) if (ownHook(p)) {
        const e = platformEmbed(fake, p); e.title = '[TEST] ' + e.title; delete e.image;
        await hook('POST', '', { username: 'VaultCast', embeds: [e], allowed_mentions: { parse: [] } }, p); sent++;
      }
      const rest = all.filter(p => !ownHook(p) && channelOf(p));
      if (mainHook() && (rest.length || !sent)) {
        const e = goliveEmbed({ ...fake, platforms: rest.length ? rest : all.slice(0, 1) }); e.title = '[TEST] ' + e.title; delete e.image;
        await hook('POST', '', { username: 'VaultCast', embeds: [e], allowed_mentions: { parse: [] } }); sent++;
      }
      if (!sent) throw new Error('Add a webhook link first.');
      return { ok: true, sent };
    });
    ctx.action('testRecap', async () => {
      const fake = { started: Date.now() - 2.5 * 3600_000, ended: Date.now(), platforms: ['twitch', 'youtube', 'tiktok'], peak: 87,
        stats: { messages: 1342, follow: 23, sub: 6, giftsub: 10, bits: 2500, money: 15, coins: 3400, raids: 1,
          chatters: { a: { name: 'PixelDrifter', n: 212 }, b: { name: 'luna.gg', n: 168 }, c: { name: 'NovaBlaze', n: 97 } },
          supporters: { a: { name: 'NovaBlaze', n: 50 }, b: { name: 'PixelDrifter', n: 30 } } } };
      if (!mainHook()) throw new Error('The recap posts in the main channel. Add its webhook link at the top first.');
      const e = recapEmbed(fake); e.title = '[TEST] ' + e.title;
      await hook('POST', '', { username: 'VaultCast', embeds: [e], allowed_mentions: { parse: [] } });
      return { ok: true };
    });
    ctx.action('status', () => ({ live: !!data.session, started: data.session?.started || null, platforms: data.session?.platforms || [], last: data.last || null }));
    ctx.action('end', async () => { if (data.session) await endSession(); return { ok: true }; });

    return () => { clearInterval(timer); clearTimeout(first); clearInterval(saver); hub.off('tiktok', onTikTok); save(); };
  }
};
