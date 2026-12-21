// Clips & markers page, and the voice listener (VaultCast+).
// Speech is recognized on this computer with Vosk (offline). Only the clip and mark phrases do anything.
(() => {
  const $ = id => document.getElementById(id);
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(r => r.json());
  let st = null;            // state from the server
  let modelPct = null;

  // ── small helpers ──
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clock = sec => { sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  const day = t => new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const words = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean);
  const say = (text, bad) => (window.banner ? window.banner(text, bad) : console.log(text));

  // ── chime (only in this window, so never on stream) ──
  let actx = null;
  function chime(ok) {
    if (!st?.settings.sound) return;
    try {
      actx ||= new AudioContext();
      const notes = ok ? [880, 1320] : [330, 262];
      notes.forEach((f, i) => {
        const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.12;
        o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.4);
      });
    } catch {}
  }

  // ── trigger ──
  const fired = {};
  async function trigger(kind, note, source) {
    if (source === 'voice') { if (Date.now() - (fired[kind] || 0) < 5000) return; fired[kind] = Date.now(); }
    const r = await post('/api/clips/trigger', { kind, note, source });
    if (r.error) { say('✖ ' + r.error, true); chime(false); return; }
    const it = r.result; if (it?.skipped) return;
    const what = kind === 'clip' ? 'Clipped' : 'Marked';
    if (it.done.length) { say(`✔ ${what}${it.note ? ': “' + it.note + '”' : ''} · ${it.done.join(' + ')}${it.problems.length ? ' · ' + it.problems[0] : ''}`, !!it.problems.length && !it.done.length); chime(true); }
    else if (kind === 'mark') { say(`✔ Marked${it.note ? ': “' + it.note + '”' : ''}${it.streamSec != null ? ' at ' + clock(it.streamSec) : ''}${it.problems.length ? ' · ' + it.problems[0] : ''}`); chime(true); }
    else { say('✖ ' + (it.problems[0] || 'Nothing was clipped'), true); chime(false); }
  }

  // ── voice ──
  const V = { on: false, model: null, recs: [], stream: null, ctx: null, node: null, key: '', level: 0, markAt: 0, markTimer: null, heard: '' };
  function voiceStatus(title, sub, mode) {
    $('clVoiceTitle').textContent = title; $('clVoiceSub').textContent = sub;
    $('clOrb').dataset.mode = mode || '';
  }
  function loadScript(src) { return new Promise((res, rej) => { if (window.Vosk) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Couldn’t load the voice engine')); document.head.append(s); }); }

  async function stopVoice() {
    V.on = false; clearTimeout(V.markTimer);
    try { V.node?.disconnect(); } catch {} try { V.src?.disconnect(); } catch {}
    V.stream?.getTracks().forEach(t => t.stop());
    for (const r of V.recs) { try { r.remove(); } catch {} }
    V.recs = []; V.stream = null; V.node = null; V.src = null;
    if (V.ctx) { try { await V.ctx.close(); } catch {} V.ctx = null; }
    $('clLevel').style.width = '0%';
  }

  function phraseIn(text, phrase) {
    const t = words(text), p = words(phrase); if (!p.length) return -1;
    for (let i = 0; i + p.length <= t.length; i++) if (p.every((w, j) => t[i + j] === w)) return i + p.length;
    return -1;
  }

  async function startVoice() {
    const s = st.settings, key = [s.mic, s.clipPhrase, s.markPhrase].join('|');
    if (V.on && V.key === key) return;
    await stopVoice(); V.on = true; V.key = key;
    try {
      voiceStatus('Getting voice ready…', 'Loading the speech engine.', 'busy');
      await loadScript('/vendor/vosk.js');
      if (!V.model) {
        voiceStatus('Getting voice ready…', 'Downloading the speech model once (about 40 MB).', 'busy');
        const r = await post('/api/clips/model');
        if (r.error) throw new Error(r.error);
        voiceStatus('Getting voice ready…', 'Starting the speech model…', 'busy');
        let ver = 1; try { ver = Number(localStorage.getItem('vc-voice-v')) || 1; } catch {}
        const model = new window.Vosk.Model('/voice/model.tar.gz?v=' + ver);
        await new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('The speech model took too long to start.')), 180000);
          model.on('load', m => { clearTimeout(t); m.result ? res() : rej(new Error('The speech model didn’t load.')); });
          model.on('error', m => { clearTimeout(t); rej(new Error(m.error || 'The speech model didn’t load.')); });
        }).catch(async e => {
          try { model.terminate(); } catch {}
          try { localStorage.setItem('vc-voice-v', String(ver + 1)); } catch {}
          await post('/api/clips/model', { reset: true });
          throw new Error(e.message + ' VaultCast will download it again: turn Listen off and on.');
        });
        V.model = model;
      }
      if (!V.on || V.key !== key) return;
      voiceStatus('Getting voice ready…', 'Waiting for your microphone…', 'busy');
      V.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: s.mic ? { exact: s.mic } : undefined, echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      fillMics();
      V.ctx = new AudioContext();
      const rate = V.ctx.sampleRate;
      // 1) listens only for the two phrases (very reliable), 2) hears everything (for the note after "mark that")
      const trig = new V.model.KaldiRecognizer(rate, JSON.stringify([s.clipPhrase, s.markPhrase, '[unk]']));
      const free = new V.model.KaldiRecognizer(rate);
      V.recs = [trig, free];
      const onText = (text, final) => {
        if (!text) return;
        if (phraseIn(text, s.clipPhrase) >= 0) trigger('clip', '', 'voice');
        if (phraseIn(text, s.markPhrase) >= 0 && !V.markAt) {
          V.markAt = Date.now();
          V.markTimer = setTimeout(() => { if (V.markAt) { V.markAt = 0; trigger('mark', '', 'voice'); } }, 6000);   // no note heard
        }
      };
      trig.on('partialresult', m => onText(m.result.partial, false));
      trig.on('result', m => onText(m.result.text, true));
      free.on('partialresult', m => { if (m.result.partial) showHeard(m.result.partial); });
      free.on('result', m => {
        const text = m.result.text; if (!text) return;
        showHeard(text);
        const at = phraseIn(text, s.markPhrase);
        if (at >= 0) {                               // "mark that, crazy clutch" → note "crazy clutch"
          clearTimeout(V.markTimer); V.markAt = 0;
          const note = words(text).slice(at).join(' ');
          trigger('mark', note, 'voice');
        } else if (V.markAt) {                       // the note came as its own sentence right after
          clearTimeout(V.markTimer); V.markAt = 0;
          trigger('mark', words(text).join(' '), 'voice');
        }
        if (phraseIn(text, s.clipPhrase) >= 0) trigger('clip', '', 'voice');   // backup if the phrase-only listener missed it
      });
      V.src = V.ctx.createMediaStreamSource(V.stream);
      V.node = V.ctx.createScriptProcessor(4096, 1, 1);
      V.node.onaudioprocess = e => {
        try { trig.acceptWaveform(e.inputBuffer); free.acceptWaveform(e.inputBuffer); } catch {}
        const d = e.inputBuffer.getChannelData(0); let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * d[i];
        V.level = V.level * 0.6 + Math.min(1, Math.sqrt(sum / (d.length / 4)) * 6) * 0.4;
        $('clLevel').style.width = Math.round(V.level * 100) + '%';
      };
      const mute = V.ctx.createGain(); mute.gain.value = 0;
      V.src.connect(V.node); V.node.connect(mute); mute.connect(V.ctx.destination);
      voiceStatus(`Listening for “${s.clipPhrase}” and “${s.markPhrase}”`, 'Heard only on this computer. Nothing is recorded or sent anywhere.', 'on');
    } catch (e) {
      await stopVoice();
      const denied = /denied|permission|notallowed/i.test(e.name + e.message);
      voiceStatus('Voice isn’t working', denied ? 'VaultCast isn’t allowed to use your microphone. Allow it in your computer’s privacy settings, then turn Listen off and on.' : e.message, 'err');
    }
  }
  let heardT = null;
  function showHeard(t) { $('clHeard').hidden = false; $('clHeard').querySelector('span').textContent = t; clearTimeout(heardT); heardT = setTimeout(() => $('clHeard').hidden = true, 5000); }

  async function fillMics() {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      const sel = $('clMic'), cur = st?.settings.mic || '';
      sel.innerHTML = '<option value="">Default microphone</option>' + devs.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Microphone ' + (i + 1))}</option>`).join('');
      sel.value = devs.some(d => d.deviceId === cur) ? cur : '';
    } catch {}
  }

  function syncVoice() {
    if (!st) return;
    if (st.plus && st.settings.voice) startVoice();
    else { stopVoice(); voiceStatus(st.plus ? 'Voice is off' : 'Voice is off', st.plus ? 'Turn on Listen to clip and mark with your voice.' : 'Part of VaultCast+.', ''); }
  }

  // ── render ──
  function render() {
    if (!st) return;
    const s = st.settings;
    $('clLock').hidden = st.plus;
    $('clipsPage').classList.toggle('locked', !st.plus);
    $('clVoice').checked = !!s.voice;
    if (document.activeElement !== $('clPhClip')) $('clPhClip').value = s.clipPhrase;
    if (document.activeElement !== $('clPhMark')) $('clPhMark').value = s.markPhrase;
    $('clEx').textContent = `“${s.markPhrase}, crazy clutch”`;
    $('clOptTw').checked = s.twitchClip; $('clOptObs').checked = s.obsReplay; $('clOptMk').checked = s.twitchMarker; $('clOptSound').checked = s.sound; $('clAutoRb').checked = s.autoStartReplay;
    $('clTwWarn').hidden = !st.twitch.needsRelogin;
    $('clTwNote').textContent = st.twitch.loggedIn ? (st.twitch.needsRelogin ? '' : `Twitch: ${st.twitch.name}. Clips and markers work while you’re live.`) : 'Log in to Twitch on the Connections page for Twitch clips and markers. OBS replays work on every platform.';
    if (document.activeElement?.closest?.('.cl-conn') == null) { $('clObsHost').value = s.obs.host; $('clObsPort').value = s.obs.port; $('clObsPass').value = s.obs.password; }

    // OBS checklist
    const o = st.obs, ck = (id, state, text) => { const el = $(id); el.dataset.s = state; el.querySelector('small').textContent = text; };
    const obsOn = s.obsReplay;
    $('clipsPage').querySelector('.cl-obs').classList.toggle('off', !obsOn);
    if (!obsOn) { ck('clCk1', '', 'Turn on “Save an OBS replay” to use OBS.'); ck('clCk2', '', ''); ck('clCk3', '', ''); $('clStartRb').hidden = true; }
    else {
      ck('clCk1', o.connected ? 'ok' : 'bad', o.connected ? `OBS WebSocket ${o.version}` : (o.error || 'Connecting…'));
      ck('clCk2', !o.connected ? '' : o.replay === 'unavailable' ? 'bad' : 'ok',
        !o.connected ? 'Checked once OBS is connected.' : o.replay === 'unavailable' ? 'Off. In OBS: Settings → Output → Replay Buffer → Enable Replay Buffer.' : 'On');
      ck('clCk3', !o.connected || o.replay === 'unavailable' ? '' : o.replay === 'running' ? 'ok' : 'warn',
        !o.connected || o.replay === 'unavailable' ? '' : o.replay === 'running' ? 'Ready to clip' : 'Not started yet');
      $('clStartRb').hidden = !(o.connected && o.replay === 'stopped');
      if (!o.connected || o.replay === 'unavailable') $('clSetup').open = true;
    }
    renderItems();
  }

  function renderItems() {
    const box = $('clItems'), items = st.items || [];
    if (!items.length) { box.innerHTML = `<div class="cl-empty">Nothing yet. Say “${esc(st.settings.clipPhrase)}” or “${esc(st.settings.markPhrase)}” on stream, or use the buttons above.</div>`; return; }
    let html = '', lastDay = '';
    for (const it of items) {
      const d = day(it.at);
      if (d !== lastDay) { html += `<div class="cl-day">${esc(d)}</div>`; lastDay = d; }
      const when = it.streamSec != null ? clock(it.streamSec) : new Date(it.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const links = [
        it.twitchClip && `<a href="${esc(it.twitchClip)}" target="_blank">Watch clip</a>`,
        it.vod && `<a href="${esc(it.vod)}" target="_blank">Open VOD here</a>`,
        it.file && `<a href="#" data-file="${esc(it.id)}">Show file</a>`
      ].filter(Boolean).join('');
      html += `<div class="cl-item" data-id="${esc(it.id)}">
        <span class="cl-kind sym" style="--ic:${it.kind === 'clip' ? '#FF375F' : '#0A84FF'}">${it.kind === 'clip'
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9"/><path d="M14.5 14.5 20 20"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'}</span>
        <span class="cl-when" title="${it.streamSec != null ? 'Time into the stream' : 'Time of day'}">${esc(when)}</span>
        <div class="cl-body"><span class="cl-notetxt" contenteditable="plaintext-only" spellcheck="false" data-ph="${it.kind === 'clip' ? 'Clip' : 'Add a note'}">${esc(it.note)}</span>
          <small>${it.done.map(x => `<em>${esc(x)}</em>`).join('')}${it.problems.map(x => `<em class="bad">${esc(x)}</em>`).join('')}${it.source === 'voice' ? '<em class="v">by voice</em>' : ''}</small></div>
        <div class="cl-links">${links}</div>
        <button class="cl-x" title="Remove" aria-label="Remove">✕</button></div>`;
    }
    box.innerHTML = html;
  }

  // ── events ──
  async function save(body) { const r = await post('/api/clips/settings', body); if (r.error) say('✖ ' + r.error, true); }
  function wire() {
    $('clLockGo').onclick = () => { window.go?.('settings'); document.querySelector('.subnav [data-sub="plus"]')?.click(); };
    $('clVoice').onchange = e => save({ voice: e.target.checked });
    $('clMic').onchange = e => save({ mic: e.target.value });
    $('clClipNow').onclick = () => trigger('clip', '', 'button');
    $('clMarkNow').onclick = () => { trigger('mark', $('clNote').value.trim(), 'button'); $('clNote').value = ''; };
    $('clNote').onkeydown = e => { if (e.key === 'Enter') $('clMarkNow').click(); };
    $('clPhSave').onclick = async () => { await save({ clipPhrase: $('clPhClip').value, markPhrase: $('clPhMark').value }); $('clPhMsg').textContent = 'Saved ✓'; setTimeout(() => $('clPhMsg').textContent = '', 2500); };
    $('clPhReset').onclick = () => save({ clipPhrase: 'clip that', markPhrase: 'mark that' });
    $('clOptTw').onchange = e => save({ twitchClip: e.target.checked });
    $('clOptObs').onchange = e => save({ obsReplay: e.target.checked });
    $('clOptMk').onchange = e => save({ twitchMarker: e.target.checked });
    $('clOptSound').onchange = e => save({ sound: e.target.checked });
    $('clAutoRb').onchange = e => save({ autoStartReplay: e.target.checked });
    $('clTwRelog').onclick = () => (window.startLogin ? window.startLogin('twitch') : window.go?.('connections'));
    $('clObsCheck').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Checking…'; await post('/api/clips/check'); e.target.disabled = false; e.target.textContent = 'Check again'; };
    $('clStartRb').onclick = async () => { const r = await post('/api/clips/start-replay'); if (r.error) say('✖ ' + r.error, true); };
    $('clObsSave').onclick = () => save({ obs: { host: $('clObsHost').value, port: $('clObsPort').value, password: $('clObsPass').value } });
    $('clClear').onclick = () => { if (confirm('Remove every clip and mark from this list? Your Twitch clips and OBS files stay where they are.')) post('/api/clips/clear'); };
    $('clChapters').onclick = async () => {
      const first = st.items.find(i => i.streamSec != null); if (!first) return say('✖ No marks with a stream time yet.', true);
      const dayOf = day(first.at);
      const marks = st.items.filter(i => i.streamSec != null && day(i.at) === dayOf).sort((a, b) => a.streamSec - b.streamSec);
      const lines = ['0:00 Start', ...marks.filter(m => m.streamSec >= 10).map(m => `${clock(m.streamSec)} ${m.note || (m.kind === 'clip' ? 'Clip' : 'Moment')}`)];
      try { await navigator.clipboard.writeText(lines.join('\n')); say(`✔ Copied ${lines.length} chapters. Paste them into your YouTube description.`); } catch { say('✖ Couldn’t copy', true); }
    };
    $('clItems').addEventListener('click', e => {
      const row = e.target.closest('.cl-item'); if (!row) return;
      if (e.target.closest('.cl-x')) post('/api/clips/remove', { id: row.dataset.id });
      const f = e.target.closest('[data-file]'); if (f) { e.preventDefault(); post('/api/clips/show-file', { id: f.dataset.file }).then(r => r.error && say(r.error, true)); }
    });
    $('clItems').addEventListener('focusout', e => {
      const n = e.target.closest('.cl-notetxt'); if (!n) return;
      const id = n.closest('.cl-item').dataset.id, it = st.items.find(i => i.id === id);
      if (it && n.textContent.trim() !== it.note) post('/api/clips/note', { id, note: n.textContent.trim() });
    });
    $('clItems').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('.cl-notetxt')) { e.preventDefault(); e.target.blur(); } });
    navigator.mediaDevices?.addEventListener?.('devicechange', fillMics);
  }

  window.vcClipsWs = (type, payload) => {
    if (type === 'clips') { st = payload; render(); syncVoice(); }
    if (type === 'clips:model' && V.on) voiceStatus('Getting voice ready…', `Downloading the speech model once: ${payload.pct}%`, 'busy');
  };
  async function init() {
    wire();
    const r = await fetch('/api/clips').then(r => r.json()).catch(() => null);
    if (r?.result) { st = r.result; render(); fillMics(); syncVoice(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
