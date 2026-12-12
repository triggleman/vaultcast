// Your own alert boxes: an image / GIF / video with text on it, or an HTML design file.
// Each one lives in its own folder: <data>/alertboxes/<id>/box.json + its files.
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export const TYPES = ['follow', 'sub', 'member', 'giftsub', 'cheer', 'raid', 'superchat', 'rant', 'gift', 'like'];
const SLOTS = ['all', ...TYPES];
const IMAGE = ['.gif', '.png', '.jpg', '.jpeg', '.webp', '.apng', '.avif'];
const VIDEO = ['.webm', '.mp4'];
export const MAX_MEDIA = 60 * 1024 * 1024, MAX_HTML = 5 * 1024 * 1024;
const FONTS = ['Inter', 'Poppins', 'Big Shoulders Display', 'Chakra Petch', 'Orbitron', 'Barlow Condensed', 'Impact'];
const LAYOUTS = ['below', 'over', 'above', 'side'];
const ANIMS = ['fade', 'slide', 'zoom', 'bounce', 'none'];
const hex = (v, d) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : d;
const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export const DEFAULT_TEXT = {
  follow: '{name} just followed!', sub: '{name} just subscribed!', member: '{name} became a member!',
  giftsub: '{name} gifted {amount} subs!', cheer: '{name} cheered {amount} bits!', raid: '{name} is raiding with {amount} viewers!',
  superchat: '{name} sent a {amount} Super Chat!', rant: '{name} sent a {amount} Rant!', gift: '{name} sent {amount}!', like: '{name} sent {amount} likes!'
};

export class AlertBoxes {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  folder(id) {
    if (!/^[a-z0-9-]{4,40}$/.test(String(id))) throw new Error('Unknown alert box');
    const f = path.join(this.dir, id);
    if (!fs.existsSync(path.join(f, 'box.json'))) throw new Error('Unknown alert box');
    return f;
  }
  read(id) { return JSON.parse(fs.readFileSync(path.join(this.folder(id), 'box.json'), 'utf8')); }
  write(box) { box.rev = Date.now(); fs.writeFileSync(path.join(this.dir, box.id, 'box.json'), JSON.stringify(box, null, 2)); return box; }
  list() {
    return fs.readdirSync(this.dir).filter(id => fs.existsSync(path.join(this.dir, id, 'box.json')))
      .map(id => { try { return this.read(id); } catch { return null; } }).filter(Boolean).sort((a, b) => a.created - b.created);
  }

  save(b = {}) {
    let box;
    if (b.id) box = this.read(b.id);
    else {
      const kind = b.kind === 'html' ? 'html' : 'media';
      const slug = String(b.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'alert';
      const id = `${slug}-${crypto.randomBytes(3).toString('hex')}`;
      fs.mkdirSync(path.join(this.dir, id), { recursive: true });
      box = { id, kind, created: Date.now(), media: {}, html: null };
    }
    box.name = String(b.name ?? box.name ?? 'My alert box').trim().slice(0, 40) || 'My alert box';
    const t = b.text || box.text || {};
    box.text = Object.fromEntries(TYPES.map(k => [k, String(t[k] ?? DEFAULT_TEXT[k]).slice(0, 120)]));
    const s = { ...(box.style || {}), ...(b.style || {}) };
    box.style = {
      font: FONTS.includes(s.font) ? s.font : 'Poppins',
      size: clamp(s.size, 18, 90, 40),
      color: hex(s.color, '#FFFFFF'),
      nameColor: hex(s.nameColor, '#F7C948'),
      shadow: s.shadow !== false,
      layout: LAYOUTS.includes(s.layout) ? s.layout : 'below',
      width: clamp(s.width, 120, 800, 360),
      anim: ANIMS.includes(s.anim) ? s.anim : 'fade',
      videoSound: !!s.videoSound,
      showMessage: s.showMessage !== false
    };
    return this.write(box);
  }

  // slot: 'all' or an alert type for images / videos, 'html' for a design file
  upload(id, slot, name, buf) {
    const box = this.read(id), dir = this.folder(id);
    const ext = path.extname(String(name || '')).toLowerCase();
    if (!buf?.length) throw new Error('The file was empty');
    let file;
    if (slot === 'html') {
      if (!['.html', '.htm'].includes(ext)) throw new Error('Use an .html file');
      if (buf.length > MAX_HTML) throw new Error('That design file is bigger than 5 MB');
      file = 'design.html';
      if (box.html) fs.rmSync(path.join(dir, box.html), { force: true });
      box.html = file;
    } else {
      if (!SLOTS.includes(slot)) throw new Error('Unknown alert type');
      const type = IMAGE.includes(ext) ? 'image' : VIDEO.includes(ext) ? 'video' : null;
      if (!type) throw new Error(`Use an image or video: ${[...IMAGE, ...VIDEO].join(', ')}`);
      if (buf.length > MAX_MEDIA) throw new Error('That file is bigger than 60 MB');
      file = `${slot}-${Date.now().toString(36)}${ext}`;
      if (box.media[slot]) fs.rmSync(path.join(dir, box.media[slot].file), { force: true });
      box.media[slot] = { file, type };
    }
    fs.writeFileSync(path.join(dir, file), buf);
    return this.write(box);
  }
  removeFile(id, slot) {
    const box = this.read(id), dir = this.folder(id);
    if (slot === 'html') { if (box.html) fs.rmSync(path.join(dir, box.html), { force: true }); box.html = null; }
    else if (box.media[slot]) { fs.rmSync(path.join(dir, box.media[slot].file), { force: true }); delete box.media[slot]; }
    return this.write(box);
  }
  remove(id) { fs.rmSync(this.folder(id), { recursive: true, force: true }); }
}
