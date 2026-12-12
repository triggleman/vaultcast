// "Now playing" for the Spotify widget.
//   1. Spotify account (optional): exact song, album art and progress, through Spotify's API (log in once).
//   2. No login: reads the Spotify app on this computer.
//        Windows: the Spotify window title ("Artist - Song"), album art from Apple's free music search.
//        Mac:     Spotify's own AppleScript (song, art, progress).
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const b64url = b => Buffer.from(b).toString('base64url');
const IDLE_TITLES = /^(spotify( free| premium)?|advertisement|spotify\s*-\s*web player)$/i;

export class NowPlaying {
  constructor({ hub, store, userId, config, baseUrl }) {
    Object.assign(this, { hub, store, userId, config, baseUrl });
    this.current = null; this.pending = new Map(); this.artCache = new Map(); this.local = null;
  }

  // ── Spotify account (Authorization Code + PKCE: no secret needed) ──
  clientId() { return (process.env.VAULTCAST_SPOTIFY_ID || this.config.spotify?.clientId || '').trim(); }
  redirectUri() { const port = new URL(this.baseUrl).port || 80; return `http://127.0.0.1:${port}/spotify/callback`; }   // Spotify requires 127.0.0.1, not "localhost"
  loginUrl() {
    if (!this.clientId()) throw new Error('Add your Spotify Client ID first (Widgets → Now playing → Log in with Spotify).');
    const state = b64url(crypto.randomBytes(18)), verifier = b64url(crypto.randomBytes(48));
    this.pending.set(state, { verifier, at: Date.now() });
    const q = new URLSearchParams({ client_id: this.clientId(), response_type: 'code', redirect_uri: this.redirectUri(), state,
      scope: 'user-read-currently-playing user-read-playback-state', code_challenge_method: 'S256',
      code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) });
    return 'https://accounts.spotify.com/authorize?' + q;
  }
  async token(params) {
    const res = await fetch('https://accounts.spotify.com/api/token', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: this.clientId(), ...params }) });
    const t = await res.json().catch(() => ({}));
    if (!res.ok || !t.access_token) throw new Error(t.error_description || t.error || `Spotify HTTP ${res.status}`);
    return t;
  }
  async finishLogin({ code, state, error }) {
    if (error) throw new Error(error === 'access_denied' ? 'You cancelled the Spotify login.' : error);
    const p = this.pending.get(state); this.pending.delete(state);
    if (!p) throw new Error('Login expired. Try again.');
    const t = await this.token({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri(), code_verifier: p.verifier });
    const me = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: `Bearer ${t.access_token}` } }).then(r => r.json()).catch(() => ({}));
    const acc = { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000, name: me.display_name || me.id || 'Spotify' };
    await this.store.set(this.userId, 'spotify', acc);
    this.hub.broadcast('nowplaying:account', { connected: true, name: acc.name });
    return acc;
  }
  async account() { return this.store.get(this.userId, 'spotify'); }
  async logout() { await this.store.remove(this.userId, 'spotify'); this.hub.broadcast('nowplaying:account', { connected: false }); }
  async apiToken() {
    const acc = await this.account(); if (!acc) return null;
    if (acc.expiresAt - Date.now() < 60_000) {
      const t = await this.token({ grant_type: 'refresh_token', refresh_token: acc.refreshToken });
      acc.accessToken = t.access_token; if (t.refresh_token) acc.refreshToken = t.refresh_token; acc.expiresAt = Date.now() + t.expires_in * 1000;
      await this.store.set(this.userId, 'spotify', acc);
    }
    return acc.accessToken;
  }
  async fromApi() {
    const token = await this.apiToken(); if (!token) return undefined;
    const res = await fetch('https://api.spotify.com/v1/me/player/currently-playing?additional_types=episode', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 204) return null;
    if (res.status === 401) throw new Error('Spotify login expired');
    const d = await res.json(); const it = d.item; if (!it) return null;
    return { source: 'spotify', playing: !!d.is_playing, title: it.name, artist: (it.artists || []).map(a => a.name).join(', ') || it.show?.name || '',
      album: it.album?.name || '', art: (it.album?.images || it.images || [])[0]?.url || null, url: it.external_urls?.spotify || null,
      progressMs: d.progress_ms ?? null, durationMs: it.duration_ms ?? null };
  }

  // ── No login: the Spotify app on this computer ──
  startLocalReader() {
    if (process.platform !== 'win32') return;
    // One long-running Windows PowerShell (5.1, which can use Windows' own media controls).
    // Every 2 seconds it prints what Spotify is playing, from the same place as the Windows volume
    // pop-up's media controls: song, artist, album, play/pause and the song's position + length.
    // If that isn't available it falls back to the Spotify window title ("Artist - Song").
    const ps1 = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$mgr = $null
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
  function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(3000); $t.Result }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch { $mgr = $null }
while ($true) {
  $out = @{ ok = 0 }
  if ($mgr) {
    try {
      $s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -like '*Spotify*' } | Select-Object -First 1
      if ($s) {
        $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        $tl = $s.GetTimelineProperties()
        $st = [int]$s.GetPlaybackInfo().PlaybackStatus
        $out = @{ ok = 1; title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; status = $st;
          pos = [math]::Round($tl.Position.TotalMilliseconds); end = [math]::Round($tl.EndTime.TotalMilliseconds);
          upd = $tl.LastUpdatedTime.ToUnixTimeMilliseconds(); now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
      }
    } catch {}
  }
  $w = (Get-Process Spotify | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 1).MainWindowTitle
  $out.win = "$w"
  [Console]::Out.WriteLine('NP|' + ($out | ConvertTo-Json -Compress))
  Start-Sleep -Seconds 2
}
`;
    try {
      const file = path.join(os.tmpdir(), 'vaultcast-nowplaying.ps1');
      fs.writeFileSync(file, '﻿' + ps1);       // BOM so Windows PowerShell reads it as UTF-8
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
      ps.stdout.setEncoding('utf8');
      let buf = '';
      ps.stdout.on('data', chunk => {
        buf += chunk; const lines = buf.split(/\r?\n/); buf = lines.pop();
        for (const l of lines) {
          if (!l.startsWith('NP|')) continue;
          try { this.local = { ...JSON.parse(l.slice(3)), at: Date.now() }; } catch {}
        }
      });
      ps.on('error', () => {});                          // PowerShell missing/blocked: just no Spotify reading
      ps.on('exit', () => { if (!this.stopRetry) setTimeout(() => this.startLocalReader(), 10_000); });
      this.ps = ps;
    } catch {}
  }
  async fromLocal() {
    if (process.platform === 'darwin') {
      const script = 'if application "Spotify" is running then tell application "Spotify" to return (player state as string) & "␟" & name of current track & "␟" & artist of current track & "␟" & album of current track & "␟" & artwork url of current track & "␟" & (player position as string) & "␟" & (duration of current track as string) & "␟" & spotify url of current track';
      const out = await new Promise(r => execFile('osascript', ['-e', script], { timeout: 4000 }, (e, so) => r(e ? '' : String(so).trim())));
      if (!out) return null;
      const [state, title, artist, album, art, pos, dur, uri] = out.split('␟');
      if (!title) return null;
      return { source: 'spotify-app', playing: state === 'playing', title, artist, album, art: art || null,
        url: uri?.startsWith('spotify:track:') ? 'https://open.spotify.com/track/' + uri.split(':')[2] : null,
        progressMs: Math.round(parseFloat(pos) * 1000) || null, durationMs: Number(dur) || null };
    }
    if (process.platform === 'win32') {
      const L = this.local;
      if (!L || Date.now() - L.at > 10_000) return null;                       // Spotify isn't open (or the reader stopped)
      if (L.ok && L.title) {
        // Windows media controls: 4 = playing, 5 = paused. Position is as of `upd`, so add the time since then while playing.
        const playing = L.status === 4;
        let pos = L.pos || 0;
        if (playing && L.upd && L.now) pos += Math.max(0, L.now - L.upd);
        const hasTime = L.end > 0;
        return { source: 'spotify-app', playing, title: L.title, artist: L.artist || '', album: L.album || '',
          art: await this.artFor(L.artist || '', L.title), url: null,
          progressMs: hasTime ? Math.min(pos, L.end) : null, durationMs: hasTime ? L.end : null };
      }
      const t = L.win;                                                          // fallback: the window title
      if (!t) return null;
      if (IDLE_TITLES.test(t)) return this.current?.source === 'spotify-app' ? { ...this.current, playing: false } : null;
      const i = t.indexOf(' - ');
      const artist = i > 0 ? t.slice(0, i) : '', title = i > 0 ? t.slice(i + 3) : t;
      return { source: 'spotify-app', playing: true, title, artist, album: '', art: await this.artFor(artist, title), url: null, progressMs: null, durationMs: null };
    }
    return null;
  }
  // Album art without a login: Apple's music search, then Deezer's. Both are free and need no key.
  // Spotify titles often carry extras ("- Remastered 2011", "(feat. X)") that the stores don't, so we try a cleaned-up name too.
  async artFor(artist, title) {
    const key = (artist + ' - ' + title).toLowerCase();
    const hit = this.artCache.get(key);
    if (hit && (hit.art || Date.now() - hit.at < 60_000)) return hit.art;       // a miss is retried after a minute
    const simple = s => String(s || '').replace(/\s*[-–]\s*(\d{4}\s+)?(remaster(ed)?|live|radio edit|single version|mono|stereo|deluxe|bonus track|version|mix|edit).*$/i, '')
      .replace(/\s*[([](feat|ft|with|from|prod)\.?[^)\]]*[)\]]/gi, '').replace(/\s*[([][^)\]]*(remaster|version|edit|live|mix)[^)\]]*[)\]]/gi, '').trim();
    const firstArtist = String(artist || '').split(/,|&| feat\.? | x | and /i)[0].trim();
    const tries = [[artist, title], [firstArtist, simple(title)]].filter(([, t]) => t);
    let art = null;
    const get = async url => { const r = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'VaultCast' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
    for (const [ar, ti] of tries) {
      try {
        const d = await get(`https://itunes.apple.com/search?media=music&entity=song&limit=5&term=${encodeURIComponent(ar + ' ' + ti)}`);
        const best = (d.results || []).find(x => x.artistName?.toLowerCase().includes(String(ar).toLowerCase().split(' ')[0])) || d.results?.[0];
        art = best?.artworkUrl100?.replace(/\d+x\d+bb/, '600x600bb') || null;
      } catch (e) { this.artError = 'Apple: ' + e.message; }
      if (art) break;
      try {
        const d = await get(`https://api.deezer.com/search?limit=5&q=${encodeURIComponent(`artist:"${ar}" track:"${ti}"`)}`);
        const r = d.data?.[0] || (await get(`https://api.deezer.com/search?limit=1&q=${encodeURIComponent(ar + ' ' + ti)}`)).data?.[0];
        art = r?.album?.cover_xl || r?.album?.cover_big || null;
      } catch (e) { this.artError = 'Deezer: ' + e.message; }
      if (art) break;
    }
    if (art) this.artError = null;
    if (this.artCache.size > 300) this.artCache.clear();
    this.artCache.set(key, { art, at: Date.now() });
    return art;
  }

  async tick() {
    let np;
    try { np = await this.fromApi(); } catch (e) { np = undefined; }
    if (np === undefined) { try { np = await this.fromLocal(); } catch { np = null; } }
    const strip = o => o ? JSON.stringify({ ...o, progressMs: 0, at: 0 }) : 'null';
    const same = strip(np) === strip(this.current);
    const jumped = np && this.current && np.progressMs != null && Math.abs((np.progressMs || 0) - (this.current.progressMs || 0)) > 6000;
    this.current = np ? { ...np, at: Date.now() } : null;
    if (!same || jumped) this.hub.broadcast('nowplaying', this.current);
  }
  start() { this.startLocalReader(); this.tick(); this.timer = setInterval(() => this.tick(), 3000); }
}
