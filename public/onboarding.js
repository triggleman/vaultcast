// VaultCast setup guide (first run) and tour of the app. Made by ToadFx.
// Uses the dashboard's own helpers: $, state, api, addonCall, startLogin, go, load, overlayURL.
(() => {
const css = `
.ob-wrap { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; background: rgba(4,4,6,.78); backdrop-filter: blur(3px); animation: obFade .25s ease both; }
@keyframes obFade { from { opacity: 0; } }
.ob-card { width: min(680px, calc(100vw - 32px)); max-height: calc(100vh - 40px); overflow: auto; background: var(--panel); border: 1px solid var(--line);
  border-radius: 18px; box-shadow: 0 30px 80px #000c; padding: 28px 30px 22px; animation: obUp .35s cubic-bezier(.2,.8,.3,1) both; }
@keyframes obUp { from { opacity: 0; transform: translateY(16px) scale(.98); } }
.ob-dots { display: flex; gap: 6px; margin-bottom: 18px; }
.ob-dots i { height: 4px; flex: 1; border-radius: 4px; background: var(--line); transition: background .3s; }
.ob-dots i.on { background: var(--gold); }
.ob-card h2 { margin: 0 0 6px; font-size: 24px; } .ob-card .ob-sub { color: var(--dim); margin: 0 0 18px; line-height: 1.5; }
.ob-hero { display: flex; align-items: center; gap: 16px; margin-bottom: 14px; } .ob-hero img { width: 64px; height: 64px; }
.ob-feats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 6px 0 4px; }
.ob-feats div { border: 1px solid var(--line); border-radius: 12px; padding: 12px; font-size: 13px; color: var(--dim); } .ob-feats b { display: block; color: var(--bone); font-size: 14px; margin: 4px 0 2px; }
.ob-plat { display: flex; align-items: center; gap: 12px; padding: 11px 12px; border: 1px solid var(--line); border-radius: 12px; margin-bottom: 8px; }
.ob-plat img { width: 26px; height: 26px; } .ob-plat .n { flex: 1; } .ob-plat .n b { display: block; } .ob-plat .n small { color: var(--dim); }
.ob-plat.ok { border-color: color-mix(in srgb, var(--ok) 50%, var(--line)); } .ob-plat .yes { color: var(--ok); font-weight: 700; font-size: 13px; }
.ob-plat input { width: 170px; }
.ob-ytfind { margin: -2px 0 8px; padding: 0 2px; } .ob-ytfind input { width: auto; }
.ob-steps { margin: 0 0 14px; padding-left: 20px; line-height: 1.7; color: var(--bone); } .ob-steps b { color: var(--gold); }
.ob-link { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; } .ob-link span { width: 110px; font-size: 13px; font-weight: 600; }
.ob-link input { flex: 1; } .ob-link small { width: 80px; color: var(--dim); font-size: 12px; }
.ob-try { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.ob-try iframe { width: 100%; height: 200px; border: 1px solid var(--line); border-radius: 12px; background: #0d0f14; }
.ob-try .row { margin: 8px 0 0 !important; }
.ob-tips { display: grid; gap: 8px; margin-bottom: 8px; } .ob-tips div { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; font-size: 13px; color: var(--dim); } .ob-tips b { color: var(--bone); }
.ob-foot { display: flex; align-items: center; gap: 10px; margin-top: 20px; } .ob-foot .sp { flex: 1; }
.ob-skip { all: unset; cursor: pointer; color: var(--dim); font-size: 13px; } .ob-skip:hover { color: var(--bone); }
.ob-note { font-size: 12px; color: var(--dim); margin: 6px 0 0; }
/* tour */
.ob-block { position: fixed; inset: 0; z-index: 210; }
.ob-spot { position: fixed; z-index: 211; border-radius: 12px; box-shadow: 0 0 0 3px var(--gold), 0 0 0 9999px rgba(3,3,5,.72); pointer-events: none;
  transition: all .35s cubic-bezier(.2,.8,.3,1); }
.ob-tip { position: fixed; z-index: 212; width: 300px; background: var(--panel); border: 1px solid color-mix(in srgb, var(--gold) 50%, var(--line)); border-radius: 14px;
  padding: 16px 18px 14px; box-shadow: 0 20px 50px #000c; transition: top .35s cubic-bezier(.2,.8,.3,1), left .35s cubic-bezier(.2,.8,.3,1); }
.ob-tip h3 { margin: 0 0 6px; font-size: 16px; } .ob-tip p { margin: 0; color: var(--dim); font-size: 13.5px; line-height: 1.5; }
.ob-tip .ob-foot { margin-top: 14px; } .ob-tip .cnt { font-size: 12px; color: var(--dim); }
`;
document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const btn = (text, cls, fn) => { const b = h('button', { textContent: text, className: cls || '' }); b.onclick = fn; return b; };
const done = () => { try { localStorage.setItem('vc-onboarded', '1'); } catch {} };

// ───────── Setup guide ─────────
let wrap = null, step = 0, tick = null, obYt = null;   // obYt: the YouTube search box, kept between redraws
const STEPS = ['welcome', 'connect', 'obs', 'try', 'finish'];

function openSetup(at = 0) {
  closeSetup(); step = at;
  wrap = h('div', { className: 'ob-wrap' });
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape') { done(); closeSetup(); } });
  document.body.append(wrap);
  render();
  tick = setInterval(() => { if (STEPS[step] === 'connect' && !wrap.contains(document.activeElement)) render(); }, 1500);   // logins finish in the browser: keep the ticks fresh
}
function closeSetup() { clearInterval(tick); wrap?.remove(); wrap = null; }

function render() {
  if (!wrap) return;
  const card = h('div', { className: 'ob-card', tabIndex: -1 });
  card.append(h('div', { className: 'ob-dots' }, ...STEPS.map((_, i) => h('i', { className: i <= step ? 'on' : '' }))));
  const foot = h('div', { className: 'ob-foot' });
  const back = step > 0 ? btn('Back', 'ghost', () => { step--; render(); }) : null;
  const skip = h('button', { className: 'ob-skip', textContent: step === STEPS.length - 1 ? '' : 'Skip setup' }); skip.onclick = () => { done(); closeSetup(); };
  const next = (label = 'Next') => btn(label, '', () => { step++; render(); });

  const kind = STEPS[step];
  if (kind === 'welcome') {
    card.append(h('div', { className: 'ob-hero' }, h('img', { src: '/icons/logo.png', alt: '' }),
      h('div', {}, h('h2', { textContent: 'Welcome to VaultCast' }), h('p', { className: 'ob-sub', style: 'margin:0', textContent: "All your streams in one place. Let's get you set up. It takes about 2 minutes." }))));
    card.append(h('div', { className: 'ob-feats' },
      h('div', {}, '💬', h('b', { textContent: 'One chat' }), 'Twitch, YouTube, Kick, TikTok and Rumble together.'),
      h('div', {}, '🔔', h('b', { textContent: 'Alerts' }), 'Follows, subs, gifts and raids pop up on stream.'),
      h('div', {}, '📊', h('b', { textContent: 'Widgets' }), 'Goals, events, viewer counts, music and more.')));
    foot.append(skip, h('span', { className: 'sp' }), next("Let's go"));
  }

  if (kind === 'connect') {
    card.append(h('h2', { textContent: 'Connect your platforms' }),
      h('p', { className: 'ob-sub', textContent: 'Connect the ones you stream on. You can always add more later in Connections.' }));
    for (const p of ['twitch', 'youtube', 'kick', 'tiktok', 'rumble']) card.append(platRow(p));
    card.append(h('p', { className: 'ob-note', textContent: 'Logging in opens your browser. Approve VaultCast there, then come back here.' }));
    foot.append(back, skip, h('span', { className: 'sp' }), next());
  }

  if (kind === 'obs') {
    card.append(h('h2', { textContent: 'Add VaultCast to OBS' }),
      h('p', { className: 'ob-sub', textContent: 'Each part of VaultCast is a link you add to OBS as a Browser source.' }));
    const ol = h('ol', { className: 'ob-steps' });
    ol.innerHTML = '<li>In OBS, click <b>+</b> under <b>Sources</b> and pick <b>Browser</b>.</li><li>Copy a link below and paste it into <b>URL</b>.</li><li>Set the <b>width</b> and <b>height</b> shown next to it, then click OK.</li>';
    card.append(ol);
    const chat = typeof overlayURL === 'function' ? overlayURL(false) : location.origin + '/overlay.html';
    card.append(linkRow('Chat overlay', chat, '500 × 800'), linkRow('Alert box', location.origin + '/widgets/alerts.html', '800 × 450'));
    card.append(h('p', { className: 'ob-note', textContent: 'Goal bars, event lists, viewer counts, now playing and TikTok extras are on the Widgets page. Each has its own link.' }));
    foot.append(back, skip, h('span', { className: 'sp' }), next());
  }

  if (kind === 'try') {
    card.append(h('h2', { textContent: 'Try it out' }),
      h('p', { className: 'ob-sub', textContent: "Send a test and watch it show up. If OBS is open, you'll see it there too." }));
    const chatF = h('iframe', { src: '/overlay.html?fade=0&max=4&scale=.8', title: 'Chat overlay preview' });
    const alertF = h('iframe', { src: '/widgets/alerts.html?preview=1&scale=.6', title: 'Alert preview' });
    card.append(h('div', { className: 'ob-try' },
      h('div', {}, chatF, h('div', { className: 'row' }, btn('💬 Send a test message', 'ghost', () => api('/api/test', {})))),
      h('div', {}, alertF, h('div', { className: 'row' }, btn('🔔 Play a test alert', 'ghost', () => addonCall('alerts', 'test', {}))))));
    foot.append(back, skip, h('span', { className: 'sp' }), next());
  }

  if (kind === 'finish') {
    card.append(h('h2', { textContent: "You're all set! 🎉" }),
      h('p', { className: 'ob-sub', textContent: 'A few things worth knowing:' }));
    card.append(h('div', { className: 'ob-tips' },
      tip('🎨', 'Make it yours', 'Alerts, Overlay and Widgets each have styles and colors to pick from.'),
      tip('⌕', 'Find anything', 'Press Ctrl + K to search every setting.'),
      tip('⬆', 'Stay current', 'VaultCast tells you when an update is out. One click installs it.'),
      tip('?', 'Need help?', 'The ? button at the top has this guide and a tour of the app.')));
    foot.append(back, h('span', { className: 'sp' }), btn('Finish', 'ghost', () => { done(); closeSetup(); }),
      btn('Take the tour →', '', () => { done(); closeSetup(); startTour(); }));
  }
  card.append(foot);
  wrap.replaceChildren(card);
  card.focus({ preventScroll: true });
}
const tip = (icon, title, text) => h('div', {}, icon + ' ', h('b', { textContent: title }), ' ' + text);
function linkRow(label, url, size) {
  const input = h('input', { type: 'text', readOnly: true, value: url });
  const copy = btn('Copy', 'ghost', () => { navigator.clipboard.writeText(url); copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy', 1300); });
  return h('div', { className: 'ob-link' }, h('span', { textContent: label }), input, copy, h('small', { textContent: size }));
}
function platRow(p) {
  const label = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok', rumble: 'Rumble' }[p];
  const acc = state?.accounts?.[p], st = state?.status?.[p]?.state;
  const row = h('div', { className: 'ob-plat' }, h('img', { src: `/icons/${p}.png`, alt: '' }));
  const name = h('div', { className: 'n' }, h('b', { textContent: label }));
  row.append(name);
  if (p === 'youtube') {
    const cfg = state?.config?.platforms?.youtube || {};
    if (cfg.channelId || cfg.handle) {
      row.classList.add('ok'); name.append(h('small', { textContent: (cfg.title || cfg.handle) + (acc?.connected ? ' · logged in' : '') }));
      if (!acc?.connected) {
        const sm = h('small', { style: 'display:block' });
        sm.innerHTML = 'Optional: log in to also send chat on YouTube. If Google shows a warning, click Advanced, then Go to VaultCast. Logging in means you agree to the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a>.';
        name.append(sm);
        if (acc?.appReady !== false) row.append(btn('Log in', 'ghost', () => startLogin('youtube')));
      }
      row.append(h('span', { className: 'yes', textContent: '✓ Connected' }));
    } else {
      name.append(h('small', { textContent: 'Type your channel name and pick yours. No login needed.' }));
      const holder = h('div', { className: 'ob-ytfind' });
      holder.append(obYt ||= ytFinder(() => { obYt = null; render(); }));
      return h('div', {}, row, holder);
    }
    return row;
  }
  if (['twitch', 'kick'].includes(p)) {
    if (acc?.connected) { row.classList.add('ok'); name.append(h('small', { textContent: acc.profile?.name || acc.profile?.login || '' })); row.append(h('span', { className: 'yes', textContent: '✓ Connected' })); }
    else {
      const sm = h('small', { textContent: 'One click: approve VaultCast in your browser.' });
      if (p === 'youtube') sm.innerHTML = 'If Google shows a warning, click Advanced, then Go to VaultCast. By connecting you agree to the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a>.';   // drop the warning tip once Google approves the app
      name.append(sm);
      row.append(acc?.appReady === false ? btn('Set up', 'ghost', () => { done(); closeSetup(); go('connections'); }) : btn('Log in', '', () => startLogin(p)));
    }
  } else if (p === 'tiktok') {
    const cur = state?.config?.platforms?.tiktok?.username || '';
    if (st === 'connected') { row.classList.add('ok'); name.append(h('small', { textContent: '@' + cur })); row.append(h('span', { className: 'yes', textContent: '✓ Connected' })); }
    else {
      name.append(h('small', { textContent: cur ? `@${cur}: connects when you go LIVE` : 'Type your TikTok username' }));
      const input = h('input', { type: 'text', placeholder: '@username', value: cur });
      const save = btn('Save', 'ghost', async () => {
        const u = input.value.trim().replace(/^@/, ''); if (!u) return;
        save.textContent = 'Saving…'; await api('/api/platforms', { tiktok: { username: u, enabled: true } }); await load(); render();
      });
      row.append(input, save);
    }
  } else {
    if (st === 'connected') { row.classList.add('ok'); row.append(h('span', { className: 'yes', textContent: '✓ Connected' })); }
    else { name.append(h('small', { textContent: 'Needs a key from your Rumble account' })); row.append(btn('Set up', 'ghost', () => { done(); closeSetup(); go('connections'); })); }
  }
  return row;
}

// ───────── Tour ─────────
const TOUR = [
  ['.rail', 'Your menu', 'Every part of VaultCast lives here. Let’s walk through it.'],
  ['[data-go="home"]', 'Home', 'Your viewers, what’s ready to go and live activity, all at a glance.'],
  ['[data-go="connections"]', 'Connections', 'Log in to Twitch, YouTube and Kick, and add TikTok and Rumble. Each platform also links to its creator dashboard.'],
  ['[data-go="overlay"]', 'Overlay', 'Your chat overlay for OBS. Pick a style and size, then copy the link.'],
  ['[data-go="alerts"]', 'Alerts', 'The alert box for follows, subs, gifts and raids. Pick a look, set sounds, or upload your own design.'],
  ['[data-go="widgets"]', 'Widgets', 'Goal bars, event lists, viewer counts, now playing, plus TikTok leaderboards, goals and hearts.'],
  ['[data-go="chat"]', 'Chat', 'Every chat in one window. Moderate, set up commands and timed messages, or pop it out onto a second screen.'],
  ['[data-go="addons"]', 'Add-ons', 'Turn features on or off, like highlights, the spam filter and TikTok extras.'],
  ['[data-go="settings"]', 'Settings', 'Pick a theme for the app, check for updates and more.'],
  ['#topChips', 'Platform status', 'Each platform and whether it’s connected. Green means you’re live and VaultCast is reading chat.'],
  ['#searchBtn', 'Search', 'Press Ctrl + K any time to find a setting.'],
  ['#dashBtn', 'Dashboards', 'Open Twitch, YouTube, Kick or Rumble’s creator dashboard in one click.'],
  ['#updCheckTop', 'Updates', 'Check for a new version. You’ll also get a pop-up and a 🔔 when one is out.'],
  ['#helpBtn', 'Help', 'Come back here any time for the setup guide or this tour. Happy streaming!']
];
let tour = null;
function startTour(at = 0) {
  endTour();
  tour = { i: at, block: h('div', { className: 'ob-block' }), spot: h('div', { className: 'ob-spot' }), tip: h('div', { className: 'ob-tip' }) };
  tour.block.onclick = () => showStep(tour.i + 1);
  document.body.append(tour.block, tour.spot, tour.tip);
  tour.key = e => { if (e.key === 'Escape') endTour(); if (e.key === 'ArrowRight' || e.key === 'Enter') showStep(tour.i + 1); if (e.key === 'ArrowLeft') showStep(tour.i - 1); };
  tour.resize = () => showStep(tour.i);
  addEventListener('keydown', tour.key); addEventListener('resize', tour.resize);
  showStep(at);
}
function endTour() { if (!tour) return; tour.block.remove(); tour.spot.remove(); tour.tip.remove(); removeEventListener('keydown', tour.key); removeEventListener('resize', tour.resize); tour = null; }
function showStep(i) {
  if (!tour) return;
  const dir = i >= tour.i ? 1 : -1;
  let el = null;
  for (; i >= 0 && i < TOUR.length; i += dir) { el = document.querySelector(TOUR[i][0]); if (el?.getClientRects().length) break; el = null; }   // skip anything not on screen
  if (!el) return i < 0 ? null : endTour();
  const [, title, text] = TOUR[i];
  tour.i = i;
  const r = el.getBoundingClientRect(), pad = 6;
  Object.assign(tour.spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  const t = tour.tip; t.textContent = '';
  const foot = h('div', { className: 'ob-foot' }, h('span', { className: 'cnt', textContent: `${i + 1} of ${TOUR.length}` }), h('span', { className: 'sp' }),
    btn('Skip', 'ob-skip', endTour), i > 0 ? btn('Back', 'ghost sm', () => showStep(i - 1)) : null,
    btn(i === TOUR.length - 1 ? 'Done' : 'Next', 'sm', () => showStep(i + 1)));
  t.append(h('h3', { textContent: title }), h('p', { textContent: text }), foot);
  // put the card beside the highlight: right if there's room, else below, else left
  const W = 300, H = t.offsetHeight || 150, gap = 16;
  let left = r.right + gap, top = r.top;
  if (left + W > innerWidth - 10) { left = Math.min(innerWidth - W - 10, Math.max(10, r.left)); top = r.bottom + gap; }
  if (top + H > innerHeight - 10) top = Math.max(10, r.top - H - gap);
  if (r.height > innerHeight * .6) top = Math.max(10, Math.min(innerHeight - H - 10, r.top + 40));
  Object.assign(t.style, { left: left + 'px', top: top + 'px' });
}

// ───────── Help menu (the ? button) ─────────
const helpBtn = $('helpBtn'), helpPop = $('helpPop');
if (helpBtn) {
  const item = (icon, text, fn) => { const b = h('button', {}, icon + '  ' + text); b.onclick = () => { helpPop.hidden = true; fn(); }; return b; };
  helpPop.append(...[item('🚀', 'Setup guide', () => openSetup(0)), item('🧭', 'Take the tour', () => startTour(0)),
    item('✨', "What's new", () => $('tbNotes')?.click()),
    navigator.userAgent.includes('Electron') ? item('🧪', 'Try it as a new user', () => $('obFresh')?.click()) : null,
    item('🐞', 'Report a problem', () => window.open('https://github.com/triggleman/vaultcast/issues/new', '_blank'))].filter(Boolean));
  helpBtn.onclick = e => { e.stopPropagation(); helpPop.hidden = !helpPop.hidden; };
  document.addEventListener('click', e => { if (!e.target.closest('#helpPop, #helpBtn')) helpPop.hidden = true; });
}
$('obSetup') && ($('obSetup').onclick = () => openSetup(0));
$('obTour') && ($('obTour').onclick = () => startTour(0));

// First run: show the guide to brand-new installs only
window.maybeOnboard = () => {
  let seen = false; try { seen = localStorage.getItem('vc-onboarded') === '1'; } catch {}
  if (seen || !state) return;
  const anyAccount = Object.values(state.accounts || {}).some(a => a?.connected);
  const p = state.config?.platforms || {};
  const anyChannel = p.twitch?.channel || p.kick?.channel || p.youtube?.handle || p.tiktok?.username;
  if (anyAccount || anyChannel) { done(); return; }        // already set up before this guide existed
  openSetup(0);
};
window.vcSetup = openSetup; window.vcTour = startTour;
})();
