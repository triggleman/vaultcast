// Clean look: SF-Symbols-style icons in colored rounded squares (like iOS Settings) for widget tiles,
// quick actions and the Settings list. Only while Style is Clean; Classic keeps the original emoji.
(() => {
  const P = {
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6Z"/><path d="M12 13v7"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8Z"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Z"/><circle cx="7.5" cy="11" r="1" fill="currentColor"/><circle cx="10" cy="7" r="1" fill="currentColor"/><circle cx="15" cy="7" r="1" fill="currentColor"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8H8.5a2.5 2.5 0 1 1 0-5C11 3 12 8 12 8Zm0 0h3.5a2.5 2.5 0 1 0 0-5C13 3 12 8 12 8Z"/>',
    flame: '<path d="M12 21c-3.9 0-7-2.8-7-6.7C5 10 9.5 8 9.5 3c3 2 4.6 4.6 4.6 7 1-.8 1.6-2 1.7-3.2C18 9 19 11.4 19 14.3 19 18.2 15.9 21 12 21Z"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
    video: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
    sparkles: '<path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6L10 3Z"/><path d="M18 13l.8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8L18 13Z"/>',
    battery: '<rect x="2.5" y="7" width="16" height="10" rx="2.5"/><path d="M21.5 10.5v3"/><rect x="5" y="9.5" width="8" height="5" rx="1" fill="currentColor" stroke="none"/>',
    versus: '<path d="M5 4l14 16M19 4 5 20"/><path d="M3 18l3 3M18 21l3-3"/>',
    wheel: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6 6 18"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 21h7M9.5 17h5"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z"/>',
    thumb: '<path d="M7 11v9H4v-9h3Z"/><path d="M7 11l4-7c1.4 0 2.3 1 2 2.4L12.5 10H18a2 2 0 0 1 2 2.3l-1 6A2 2 0 0 1 17 20H7"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    chat: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1 1 21 12Z"/>',
    link: '<path d="M9 17H7a5 5 0 0 1 0-10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"/>',
    plusone: '<path d="M12 5v14M5 12h14"/>',
    send: '<path d="m21 3-9 18-2-8-8-2 19-8Z"/>',
    grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
    speaker: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    brush: '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L11 15.8 8.2 13 18.4 2.6Z"/><path d="M8 14c-2.5 0-4 1.7-4 4 0 1.4-.7 2-1.5 2.5C4 21 6 21.5 7.5 21c2-.6 3.3-2.3 3-4.6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4.5M12 8h.01"/>'
  };
  const svg = (name, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  // Apple system colors
  const C = { red: '#FF453A', orange: '#FF9F0A', yellow: '#FFC22E', green: '#30D158', mint: '#32D2C5', teal: '#40C8E0', cyan: '#64D2FF', blue: '#0A84FF', indigo: '#5E5CE6', purple: '#BF5AF2', pink: '#FF375F', gray: '#8E8E93', brown: '#AC8E68' };
  const WIDGET = {
    goal: ['target', C.red], pinned: ['pin', C.orange], events: ['list', C.blue], viewers: ['eye', C.teal], powered: ['crown', C.yellow], np: ['music', C.pink],
    packs: ['palette', C.purple], polls: ['chart', C.blue], giveaway: ['gift', C.red], hypetrain: ['flame', C.orange], credits: ['film', C.indigo],
    webcam: ['video', C.gray], spotlight: ['star', C.yellow], combo: ['sparkles', C.pink], battery: ['battery', C.green], battle: ['versus', C.red],
    wheel: ['wheel', C.mint], giftfx: ['sparkles', C.purple], vertical: ['phone', C.indigo], ttextras: ['bolt', C.cyan], ttboards: ['trophy', C.yellow],
    tthearts: ['heart', C.pink], ttlike: ['thumb', C.blue], ttgift: ['gift', C.red]
  };
  const QUICK = { 'Test alert': ['bell', C.orange], 'Test chat message': ['chat', C.blue], 'Copy overlay link': ['link', C.gray], 'Alert sounds': ['speaker', C.pink],
    'Goal +1': ['plusone', C.green], 'Send to chat': ['send', C.indigo], 'Open dashboards': ['grid', C.teal] };
  const SUB = { appearance: ['brush', C.blue], general: ['gear', C.gray], plus: ['crown', C.yellow], about: ['info', C.blue] };

  const swap = (el, name, color) => {
    if (!el) return;
    if (!('orig' in el.dataset)) el.dataset.orig = el.innerHTML;
    el.innerHTML = svg(name); el.classList.add('sym'); el.style.setProperty('--ic', color);
  };
  const restore = el => { if (el && 'orig' in el.dataset) { el.innerHTML = el.dataset.orig; el.classList.remove('sym'); } };

  function apply() {
    const clean = document.documentElement.dataset.ui === 'clean';
    document.querySelectorAll('.wtile[data-w]').forEach(t => {
      const ic = t.querySelector('.wt-ico'), m = WIDGET[t.dataset.w];
      if (!ic || !m) return;
      clean ? swap(ic, ...m) : restore(ic);
    });
    document.querySelectorAll('#hQuick button').forEach(b => {
      const ic = b.querySelector('.qi'), m = QUICK[b.lastChild?.textContent?.trim()];
      if (!ic || !m) return;
      clean ? swap(ic, ...m) : restore(ic);
    });
    document.querySelectorAll('.subnav button[data-sub]').forEach(b => {
      const m = SUB[b.dataset.sub];
      if (!m) return;
      if (!b.querySelector('.subic')) {
        // "◐ Appearance" → icon + label, keeping the original text for Classic
        const label = b.textContent.replace(/^[^\p{L}\p{N}]+/u, '').trim();
        b.dataset.origText = b.textContent;
        b.innerHTML = `<span class="subic"></span><span class="sublbl"></span>`;
        b.querySelector('.sublbl').textContent = label;
      }
      const ic = b.querySelector('.subic');
      if (clean) { ic.innerHTML = svg(m[0]); ic.style.setProperty('--ic', m[1]); ic.hidden = false; }
      else { ic.hidden = true; b.querySelector('.sublbl').textContent = b.dataset.origText; }
      if (clean) b.querySelector('.sublbl').textContent = b.dataset.origText.replace(/^[^\p{L}\p{N}]+/u, '').trim();
    });
  }

  // ── Sidebar groups, like the section headers in a macOS sidebar ──
  function railGroups() {
    const nav = document.querySelector('.rail .railnav:not(.railbottom)');
    if (!nav || nav.querySelector('.railsec')) return;
    const head = (before, text) => { const b = nav.querySelector(`[data-go="${before}"]`); if (!b) return; const h = document.createElement('div'); h.className = 'railsec'; h.textContent = text; b.before(h); };
    head('home', 'Stream'); head('overlay', 'On screen'); head('chat', 'Community');
  }

  // ── Home "at a glance": four big numbers, the way apple.com leads with one clear fact ──
  const fmt = n => Number(n || 0).toLocaleString();
  function glance() {
    if (document.documentElement.dataset.ui !== 'clean') return;
    const body = document.querySelector('[data-page="home"] .pbody');
    if (!body) return;
    let g = document.getElementById('vcGlance');
    if (!g) {
      g = document.createElement('div'); g.id = 'vcGlance'; g.className = 'glance';
      const tile = (k, ic, color, label) => `<div class="gl" data-k="${k}"><div class="gll"><span class="glic sym" style="--ic:${color}">${svg(ic)}</span>${label}</div><b>–</b><small></small></div>`;
      g.innerHTML = tile('viewers', 'eye', C.teal, 'Watching now') + tile('msgs', 'chat', C.blue, 'Chat messages') + tile('rev', 'chart', C.green, 'Potential revenue') + tile('chats', 'link', C.indigo, 'Chats');
      g.querySelector('[data-k="rev"]').onclick = () => document.getElementById('hRev')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      g.querySelector('[data-k="chats"]').onclick = () => document.querySelector('.rail [data-go="connections"]')?.click();
      body.prepend(g);
    }
    const d = window.vcHomeData || {};
    const v = Object.values(d.viewers || {}).filter(n => n != null);
    const set = (k, big, small) => { const t = g.querySelector(`[data-k="${k}"]`); t.querySelector('b').textContent = big; t.querySelector('small').textContent = small; };
    set('viewers', v.length ? fmt(v.reduce((a, b) => a + Number(b || 0), 0)) : '–', v.length ? `across ${v.length} platform${v.length > 1 ? 's' : ''}` : 'Shows when you go live');
    set('msgs', fmt(d.messages), 'this session');
    set('rev', document.getElementById('hRevTotal')?.textContent || '$0.00', 'after platform cuts · only you');
    const live = d.live || [];
    set('chats', d.enabled ? `${live.length} of ${d.enabled}` : '0', live.length ? (live.length === d.enabled ? 'All connected' : 'Some aren\u2019t live yet') : 'Open Connections to start');
    g.querySelector('[data-k="chats"]').classList.toggle('ok', !!live.length && live.length === d.enabled);
  }
  window.vcGlance = glance;
  window.vcApplyUiIcons = () => { apply(); railGroups(); glance(); };
  const all = () => { apply(); railGroups(); glance(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
  // Quick actions and some tiles are built after load
  setTimeout(all, 600); setTimeout(all, 2500);
})();
