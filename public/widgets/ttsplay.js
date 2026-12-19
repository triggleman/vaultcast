// Plays text-to-speech lines one at a time: the voice file VaultCast made, or the browser's own voice as a fallback.
// Used by the OBS source (/widgets/tts.html) and by the VaultCast window ("play on this computer").
export function ttsPlayer(target) {
  const queue = [];
  let current = null, audio = null, safety = null;
  const done = () => { clearTimeout(safety); current = null; audio = null; setTimeout(next, 300); };
  function browserVoice(m) {
    if (!('speechSynthesis' in window)) return done();
    const u = new SpeechSynthesisUtterance(m.text);
    const v = speechSynthesis.getVoices().find(v => v.name === m.voice) || speechSynthesis.getVoices().find(v => /^en/i.test(v.lang));
    if (v) u.voice = v;
    u.rate = Math.max(.5, Math.min(2, m.rate || 1)); u.volume = m.volume ?? .8;
    u.onend = u.onerror = done;
    speechSynthesis.speak(u);
  }
  function play(m) {
    safety = setTimeout(() => { audio?.pause(); try { speechSynthesis.cancel(); } catch {} done(); }, 45000);   // never get stuck
    if (!m.url) return browserVoice(m);
    audio = new Audio(m.url);
    audio.volume = m.volume ?? .8;
    audio.onended = done;
    audio.onerror = () => { audio = null; browserVoice(m); };
    audio.play().catch(() => { audio = null; browserVoice(m); });
  }
  function next() { if (current || !queue.length) return; current = queue.shift(); play(current); }
  return {
    add(m) { if (m.target !== target) return; queue.push(m); while (queue.length > 8) queue.shift(); next(); },
    skip() { if (audio) { audio.pause(); done(); } else if (current) { try { speechSynthesis.cancel(); } catch {} done(); } },
    get busy() { return !!current; }
  };
}
