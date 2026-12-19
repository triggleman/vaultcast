// Shared helpers for VaultCast widgets (alerts, goal, pinned)
export const q = new URLSearchParams(location.search);
document.documentElement.style.setProperty('--scale', q.get('scale') || 1);

export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export const PC_RGB = { twitch: '145,70,255', youtube: '255,0,51', kick: '83,252,24', tiktok: '37,244,238', rumble: '133,199,66', x: '231,233,234', system: '247,201,72' };

export function icon(platform, cls = 'picon') {
  if (!platform || platform === 'system') { const c = el('span', cls + ' crown', '♛'); c.style.color = 'var(--gold)'; return c; }
  const img = el('img', cls);
  img.src = `/icons/${platform}.png`; img.alt = platform;
  img.onerror = () => img.remove();
  return img;
}

/** Message text + emotes, built safely (no HTML from chat ever gets injected). */
export function renderParts(parts = [], text = '') {
  const box = el('span', 'msgtext');
  const list = parts.length ? parts : [{ type: 'text', text }];
  for (const p of list) {
    if (p.type === 'emote' && /^https:/.test(p.url || '')) {
      const img = el('img', 'emote'); img.src = p.url; img.alt = p.name; img.title = p.name;
      img.onerror = () => img.replaceWith(document.createTextNode(p.name));
      box.append(img);
    } else box.append(document.createTextNode(p.text ?? p.name ?? ''));
  }
  return box;
}

/** Connect to VaultCast and call handler(type, payload). Reconnects on its own. */
export function connect(handler, hello) {
  const open = () => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    if (hello) ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', ...hello }));   // tells VaultCast which widget this is
    ws.onmessage = e => { const { type, payload } = JSON.parse(e.data); handler(type, payload); };
    ws.onclose = () => setTimeout(open, 2000);
  };
  open();
}
