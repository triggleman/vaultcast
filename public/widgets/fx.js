// Gift effects for chat: lightning, fire, flash or glow around a message, and a burst around the whole panel.
// Used by the OBS chat overlay and the VaultCast chat. Made by ToadFx.
//   attachFx(el, kind, color)  → runs the effect around one message box (stays on)
//   burstFx(kind, color, ms)   → the whole window flashes with the effect, then it goes away
export const FX_KINDS = ['lightning', 'fire', 'flash', 'glow'];

const CSS = `
.fx-host { position: relative; isolation: isolate; }
.fx-layer { position: absolute; inset: 0; pointer-events: none; z-index: 3; overflow: hidden; border-radius: inherit; }
.fx-layer svg, .fx-burst svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
/* glow: a soft pulse inside the box */
.fx-glow { box-shadow: inset 0 0 0 2px var(--fx), inset 0 0 18px color-mix(in srgb, var(--fx) 55%, transparent); animation: fxPulse 2.2s ease-in-out infinite; }
@keyframes fxPulse { 50% { box-shadow: inset 0 0 0 2px var(--fx), inset 0 0 30px color-mix(in srgb, var(--fx) 80%, transparent); } }
/* lightning: a bright, crackling outline that flickers */
.fx-lightning { animation: fxFlicker 1.9s steps(1) infinite; }
.fx-lightning::before { content: ''; position: absolute; inset: 0; box-shadow: inset 0 0 16px color-mix(in srgb, var(--fx) 60%, transparent); }
@keyframes fxFlicker { 0%, 100% { opacity: 1; } 7% { opacity: .35; } 9% { opacity: 1; } 48% { opacity: .55; } 50% { opacity: 1; } 71% { opacity: .2; } 72% { opacity: 1; } }
.fx-lightning.fx-strike::after { content: ''; position: absolute; inset: 0; background: color-mix(in srgb, var(--fx) 35%, #fff); mix-blend-mode: screen; animation: fxStrike .5s ease-out both; }
@keyframes fxStrike { 0% { opacity: .9; } 30% { opacity: .15; } 45% { opacity: .6; } 100% { opacity: 0; } }
/* fire: flames licking up from the bottom edge */
.fx-fire { box-shadow: inset 0 -10px 22px -6px #ff6a00, inset 0 0 0 1px color-mix(in srgb, var(--fx) 70%, #ff7a00); animation: fxHeat 1.3s ease-in-out infinite alternate; }
.fx-fire::before, .fx-fire::after { content: ''; position: absolute; left: -10%; right: -10%; bottom: -6px; height: 85%;
  background:
    radial-gradient(14% 55% at 8% 100%, #ffd34d, #ff7a00 45%, transparent 70%),
    radial-gradient(11% 70% at 24% 100%, #fff1a8, #ff9a1f 40%, transparent 68%),
    radial-gradient(15% 50% at 41% 100%, #ffc23d, #ff5a00 45%, transparent 70%),
    radial-gradient(10% 75% at 57% 100%, #fff1a8, #ff8a00 40%, transparent 68%),
    radial-gradient(14% 55% at 73% 100%, #ffd34d, #ff6200 45%, transparent 70%),
    radial-gradient(11% 68% at 90% 100%, #fff1a8, #ff9a1f 40%, transparent 68%);
  filter: blur(3px); mix-blend-mode: screen; opacity: .75; transform-origin: bottom; animation: fxFlame .9s ease-in-out infinite alternate; }
.fx-fire::after { opacity: .5; animation-duration: 1.25s; animation-delay: -.4s; transform: scaleX(-1); }
@keyframes fxFlame { 0% { transform: scaleY(.55) translateX(-2%); } 50% { transform: scaleY(.85) translateX(1.5%); } 100% { transform: scaleY(.62) translateX(-1%); } }
.fx-fire::after { animation-name: fxFlame2; }
@keyframes fxFlame2 { 0% { transform: scaleX(-1) scaleY(.7); } 100% { transform: scaleX(-1) scaleY(.45) translateX(3%); } }
@keyframes fxHeat { to { box-shadow: inset 0 -14px 30px -6px #ff8a00, inset 0 0 0 1px #ffb347; } }
/* flash: a bright pop, then a shine sweeping across now and then */
.fx-flash { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--fx) 80%, #fff), inset 0 0 20px color-mix(in srgb, var(--fx) 45%, transparent); }
.fx-flash::before { content: ''; position: absolute; inset: 0; background: #fff; mix-blend-mode: screen; animation: fxPop .7s ease-out both; }
.fx-flash::after { content: ''; position: absolute; top: -20%; bottom: -20%; width: 35%; left: -40%;
  background: linear-gradient(100deg, transparent, rgba(255,255,255,.75), transparent); transform: skewX(-18deg); animation: fxSweep 2.6s ease-in-out .5s infinite; }
@keyframes fxPop { from { opacity: .95; } to { opacity: 0; } }
@keyframes fxSweep { 0% { left: -40%; } 45%, 100% { left: 130%; } }
/* whole-panel burst */
.fx-burst { position: fixed; inset: 0; z-index: 50; pointer-events: none; overflow: hidden; animation: fxBurstOut var(--ms, 2200ms) ease-in both; }
@keyframes fxBurstOut { 0%, 75% { opacity: 1; } 100% { opacity: 0; } }
.fx-burst.fx-glow { box-shadow: inset 0 0 0 4px var(--fx), inset 0 0 60px var(--fx); animation: fxBurstOut var(--ms, 2200ms) ease-in both, fxBigPulse .55s ease-in-out infinite alternate; }
@keyframes fxBigPulse { to { box-shadow: inset 0 0 0 6px var(--fx), inset 0 0 110px var(--fx); } }
/* on the whole panel, flashes light up the edges only, so your game never gets covered */
.fx-burst.fx-strike::after { background: none; mix-blend-mode: normal; box-shadow: inset 0 0 90px 24px color-mix(in srgb, var(--fx) 60%, #fff); }
.fx-burst.fx-flash::before { background: none; mix-blend-mode: normal; box-shadow: inset 0 0 140px 30px #fff; }
.fx-burst.fx-flash::after { width: 22%; background: linear-gradient(100deg, transparent, rgba(255,255,255,.35), transparent); }
.fx-burst.fx-fire::before, .fx-burst.fx-fire::after { height: 45%; bottom: -12px; filter: blur(6px); }
@media (prefers-reduced-motion: reduce) { .fx-layer, .fx-layer::before, .fx-layer::after, .fx-burst { animation-duration: .01s !important; } }
`;
if (!document.getElementById('fx-css')) {
  const st = document.createElement('style'); st.id = 'fx-css'; st.textContent = CSS; document.head.append(st);
}

// ── lightning: an outline bent by moving noise, redrawn ~14 times a second ──
let nextId = 0;
const bolts = new Set();
let boltTimer = null;
function tickBolts() {
  for (const b of bolts) {
    if (!b.svg.isConnected) { bolts.delete(b); continue; }
    b.seed = (b.seed % 97) + 1;
    b.turb.setAttribute('seed', b.seed);
    if (Math.random() < .03) { b.layer.classList.remove('fx-strike'); void b.layer.offsetWidth; b.layer.classList.add('fx-strike'); }   // the odd big strike
  }
  if (!bolts.size) { clearInterval(boltTimer); boltTimer = null; }
}
function lightningSvg(layer, big) {
  const id = 'fxb' + (++nextId);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const w = big ? 3 : 2, inset = big ? 6 : 3, scale = big ? 16 : 7;
  svg.innerHTML = `<defs><filter id="${id}" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="turbulence" baseFrequency="${big ? .012 : .035}" numOctaves="2" seed="1"/>
      <feDisplacementMap in="SourceGraphic" scale="${scale}"/></filter>
    <filter id="${id}g"><feGaussianBlur stdDeviation="${big ? 6 : 3}"/></filter></defs>
    <rect class="g" fill="none" stroke="var(--fx)" stroke-width="${w * 3}" filter="url(#${id}g)" opacity=".85"/>
    <rect class="b" fill="none" stroke="var(--fx)" stroke-width="${w}" filter="url(#${id})"/>
    <rect class="c" fill="none" stroke="#fff" stroke-width="${w / 2.5}" filter="url(#${id})" opacity=".9"/>`;
  layer.append(svg);
  const size = () => {
    const r = layer.getBoundingClientRect();
    for (const rc of svg.querySelectorAll('rect')) {
      rc.setAttribute('x', inset); rc.setAttribute('y', inset);
      rc.setAttribute('width', Math.max(0, r.width - inset * 2)); rc.setAttribute('height', Math.max(0, r.height - inset * 2));
      rc.setAttribute('rx', big ? 10 : 4);
    }
  };
  requestAnimationFrame(size);
  if (window.ResizeObserver) new ResizeObserver(size).observe(layer);
  bolts.add({ svg, layer, turb: svg.querySelector('feTurbulence'), seed: 1 });
  boltTimer ??= setInterval(tickBolts, 70);
}

function makeLayer(kind, color, cls) {
  const layer = document.createElement('div');
  layer.className = `${cls} fx-${kind}`;
  layer.style.setProperty('--fx', color || '#FE2C55');
  return layer;
}

export function attachFx(el, kind, color) {
  if (!FX_KINDS.includes(kind)) return;
  el.classList.add('fx-host');
  el.querySelector(':scope > .fx-layer')?.remove();
  const layer = makeLayer(kind, color, 'fx-layer');
  el.append(layer);
  if (kind === 'lightning') { lightningSvg(layer, false); layer.classList.add('fx-strike'); }
}

let lastBurst = 0;
export function burstFx(kind, color, ms = 2200) {
  if (!FX_KINDS.includes(kind)) return;
  if (Date.now() - lastBurst < 600) return;          // a gift streak shouldn't stack 20 bursts
  lastBurst = Date.now();
  const layer = makeLayer(kind, color, 'fx-burst');
  layer.style.setProperty('--ms', ms + 'ms');
  document.body.append(layer);
  if (kind === 'lightning') { lightningSvg(layer, true); layer.classList.add('fx-strike'); }
  if (kind === 'flash') layer.style.boxShadow = `inset 0 0 0 4px ${color}, inset 0 0 80px ${color}`;
  setTimeout(() => layer.remove(), ms + 50);
}
