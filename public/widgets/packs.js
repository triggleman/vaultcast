// VaultCast+ theme packs: put a <script type="module" src="/widgets/packs.js"></script> in a widget and it follows
// the pack picked in the dashboard, live. ?pack=none on a widget link keeps that widget as it is.
const skip = new URLSearchParams(location.search).get('pack') === 'none';
let linked = false;
function apply(st) {
  const root = document.documentElement;
  if (skip || !st || st.locked || !st.pack) { delete root.dataset.pack; return; }
  if (!linked) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/widgets/packs.css'; document.head.append(l); linked = true; }
  root.dataset.pack = st.pack;
  if (/^#[0-9a-f]{6}$/i.test(st.accent || '')) root.style.setProperty('--pk-acc', st.accent); else root.style.removeProperty('--pk-acc');
}
function connect() {
  if (skip) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onmessage = e => { try { const { type, payload } = JSON.parse(e.data); if (type === 'addon:packs:state') apply(payload); } catch {} };
  ws.onclose = () => setTimeout(connect, 3000);
}
connect();
