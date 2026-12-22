// Decides when you really said a clip or mark phrase (used by clips.js; no browser code here, so it can be tested alone).
//
// Two recognizers hear the same audio:
//   "trig" knows your phrases plus a few hundred everyday words, so other speech has somewhere to go
//          and isn't bent into a phrase.
//   "free" knows full English. It writes the note.
// A phrase counts when every word is there, in order, clearly heard, and followed by a short pause.
// The pause is what tells "clip that!" from "clip that part tomorrow" or "question mark that was weird".
(() => {
  const COMMON = ('the a i you he she it we they me him her them my your his our this that these those what who where when why how is are was were be been am do does did have has had ' +
    'can could will would should go get got take make come came see saw look know think want need like love good bad great nice big little one two three four five up down in out on off over under ' +
    'here there now then right left back front all some any no not yes yeah okay oh wow man guy guys dude bro chat stream game play playing team kill killed shot shoot shooting gun car house map run ' +
    'running jump push hit low high heal fight win won lose lost dead die died dying let lets just really so too very much more most and or but if because for from with about of to at by as people ' +
    'everybody thank thanks follow welcome god way time day night thing something nothing wait stop start keep put give tell say said talk watch help find leave stay hold drop pick grab open close ' +
    'buy use try again first last next new old same other every never always maybe please sorry hello hey insane crazy funny ' +
    // sound-alikes for "clip that" and "mark that"
    'click clicked clicking flip flipped slip lip clips clipped trip strip ship chip clap club cliff skip rip whip market marked marks park parked dark mart bark mike makes martin smart part cut hat cat bat dad than').split(' ');
  const PAUSE = 0.2;          // seconds of quiet after the phrase
  const words = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean);

  function grammar(phrases) {
    const own = phrases.flatMap(words);
    return [...new Set([...phrases, ...own, ...COMMON, '[unk]'])];
  }

  const SURE = 0.9;           // how clearly every word has to be heard (0-1)

  // every place the exact phrase appears in a result: { start, end, conf, after }
  function find(result, phrase) {
    const w = result || [], p = words(phrase), out = [];
    for (let i = 0; p.length && i + p.length <= w.length; i++) {
      if (!p.every((x, j) => w[i + j].word === x)) continue;
      const a = w[i], z = w[i + p.length - 1];
      let inner = true; for (let j = 1; j < p.length; j++) if (w[i + j].start - w[i + j - 1].end > 0.45) inner = false;   // "mark ... that" isn't the phrase
      if (!inner) continue;
      out.push({ start: a.start, end: z.end, conf: Math.min(...p.map((_, j) => w[i + j].conf ?? 1)),
        after: i + p.length === w.length || w[i + p.length].start - z.end >= PAUSE });
    }
    return out;
  }

  // onClip(), onMark(note). Times come from the recognizers' own audio clock, so both line up.
  class Matcher {
    constructor({ clipPhrase, markPhrase, onClip, onMark }) {
      Object.assign(this, { onClip, onMark });
      this.phrases = [['clip', clipPhrase], ['mark', markPhrase]];
      this.free = [];         // recent words from "free"
      this.mark = null;       // a mark waiting for its note
      this.done = { clip: -99, mark: -99 };
    }
    trig(result) {
      for (const [kind, phrase] of this.phrases) for (const h of find(result, phrase))
        if (h.after && h.conf >= SURE) this.fire(kind, h);
    }
    heard(result) {
      if (!result?.length) return;
      this.free.push(...result);
      const end = result[result.length - 1].end;
      this.free = this.free.filter(w => w.end > end - 30);
      this.note();
    }
    fire(kind, h) {
      if (h.start - this.done[kind] < 5) return;
      this.done[kind] = h.start;
      if (kind === 'clip') return this.onClip();
      this.mark = { end: h.end }; this.note();
    }
    // the note: what you said right after "mark that"
    note() {
      const m = this.mark; if (!m) return;
      const after = this.free.filter(w => (w.start + w.end) / 2 > m.end + 0.02);
      if (!after.length || after[0].start - m.end > 4) { if (after.length) this.flush(); return; }
      this.mark = null; this.onMark(after.map(w => w.word).join(' '));
    }
    flush() { if (this.mark) { this.mark = null; this.onMark(''); } }   // no note came
  }
  const api = { grammar, find, words, Matcher };
  if (typeof window !== 'undefined') window.VoiceMatch = api; else globalThis.VoiceMatch = api;
})();
