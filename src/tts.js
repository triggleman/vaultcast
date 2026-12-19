// Text to speech with the voices already on the computer (free, no account):
//   Windows → the built-in Windows voices (System.Speech), Mac → `say`, Linux → espeak-ng / espeak.
// Each line becomes a short .wav file served at /tts/<file>, so OBS can play it as its own audio source.
// If no voice engine works, the player falls back to the browser's own speech.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const TTS_DIR = path.join(os.tmpdir(), 'vaultcast-tts');
fs.mkdirSync(TTS_DIR, { recursive: true });

// Windows: one PowerShell kept running, fed one JSON line per message (starting PowerShell each time is slow)
const PS_SCRIPT = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
[Console]::Out.WriteLine('ready')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    $j = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    if ($j.cmd -eq 'voices') {
      $names = @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name })
      [Console]::Out.WriteLine('voices ' + ($names -join '|'))
      continue
    }
    if ($j.voice) { try { $s.SelectVoice($j.voice) } catch {} }
    $s.Rate = [int]$j.rate
    $s.Volume = 100
    $s.SetOutputToWaveFile($j.out)
    $s.Speak($j.text)
    $s.SetOutputToNull()
    [Console]::Out.WriteLine('done ' + $j.id)
  } catch {
    try { $s.SetOutputToNull() } catch {}
    [Console]::Out.WriteLine('fail ' + $j.id + ' ' + $_.Exception.Message)
  }
}`;

class WindowsVoice {
  constructor() { this.ps = null; this.waiting = new Map(); this.buf = ''; this.ready = null; }
  start() {
    if (this.ps) return this.ready;
    const file = path.join(os.tmpdir(), 'vaultcast-tts.ps1');
    fs.writeFileSync(file, PS_SCRIPT);
    this.ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Windows voices took too long to start')), 15000);
      this.onReady = () => { clearTimeout(t); resolve(); };
    });
    this.ps.stdout.setEncoding('utf8');
    this.ps.stdout.on('data', d => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        if (line === 'ready') { this.onReady?.(); continue; }
        const [kind, id, ...rest] = line.split(' ');
        if (kind === 'voices') { this.waiting.get('voices')?.resolve(line.slice(7).split('|').filter(Boolean)); this.waiting.delete('voices'); continue; }
        const w = this.waiting.get(id); if (!w) continue;
        this.waiting.delete(id);
        kind === 'done' ? w.resolve() : w.reject(new Error(rest.join(' ') || 'speech failed'));
      }
    });
    const dead = () => { for (const w of this.waiting.values()) w.reject(new Error('Windows voices stopped')); this.waiting.clear(); this.ps = null; };
    this.ps.on('exit', dead); this.ps.on('error', dead);
    return this.ready;
  }
  send(obj, key) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(key); reject(new Error('speech timed out')); }, 20000);
      this.waiting.set(key, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      this.ps.stdin.write(Buffer.from(JSON.stringify(obj), 'utf8').toString('base64') + '\n');
    });
  }
  async speak(text, out, { voice, rate }) {
    await this.start();
    const id = path.basename(out);
    await this.send({ text, out, voice: voice || '', rate: Math.round(Math.max(-10, Math.min(10, (rate - 1) * 10))), id }, id);
  }
  async voices() { await this.start(); return this.send({ cmd: 'voices' }, 'voices'); }
  stop() { try { this.ps?.kill(); } catch {} this.ps = null; }
}

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, { timeout: 20000, windowsHide: true }, (e, out) => e ? reject(e) : resolve(out)));

export class Voice {
  constructor() {
    this.win = process.platform === 'win32' ? new WindowsVoice() : null;
    this.linuxCmd = undefined;
    setInterval(() => this.tidy(), 60_000).unref?.();
  }
  async linux() {
    if (this.linuxCmd !== undefined) return this.linuxCmd;
    for (const c of ['espeak-ng', 'espeak']) { try { await run(c, ['--version']); return (this.linuxCmd = c); } catch {} }
    return (this.linuxCmd = null);
  }
  /** → list of voice names on this computer (empty = use the browser's voices) */
  async voices() {
    try {
      if (this.win) return await this.win.voices();
      if (process.platform === 'darwin') return (await run('say', ['-v', '?'])).split('\n').map(l => l.split(/\s{2,}/)[0].trim()).filter(Boolean);
      const c = await this.linux(); if (c) return ['default'];
    } catch {}
    return [];
  }
  /** Make an audio file for this text. → '/tts/<file>' or null when there's no voice engine (the player speaks it itself) */
  async speak(text, { voice = '', rate = 1 } = {}) {
    const name = crypto.randomBytes(8).toString('hex') + '.wav', out = path.join(TTS_DIR, name);
    try {
      if (this.win) await this.win.speak(text, out, { voice, rate });
      else if (process.platform === 'darwin') {
        const tf = out + '.txt'; fs.writeFileSync(tf, text);
        try { await run('say', [...(voice ? ['-v', voice] : []), '-r', String(Math.round(175 * rate)), '-o', out, '--data-format=LEI16@22050', '-f', tf]); }
        finally { fs.rmSync(tf, { force: true }); }
      } else {
        const c = await this.linux(); if (!c) return null;
        await run(c, ['-s', String(Math.round(175 * rate)), '-w', out, text]);
      }
      return fs.existsSync(out) && fs.statSync(out).size > 100 ? '/tts/' + name : null;
    } catch { return null; }
  }
  tidy() {   // spoken files are only needed for a minute or two
    try { for (const f of fs.readdirSync(TTS_DIR)) { const p = path.join(TTS_DIR, f); if (Date.now() - fs.statSync(p).mtimeMs > 5 * 60_000) fs.rmSync(p, { force: true }); } } catch {}
  }
  stop() { this.win?.stop(); }
}

// One voice engine for the whole app (add-ons restart on every save; the engine doesn't need to)
export const voice = new Voice();
