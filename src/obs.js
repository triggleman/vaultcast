// A small OBS WebSocket (v5) client: connects to OBS on this computer, checks the Replay Buffer,
// saves replays and reads how long you've been live. Uses the WebSocket server built into OBS 28+
// (OBS → Tools → WebSocket Server Settings).
import crypto from 'node:crypto';
import WebSocket from 'ws';

const OUTPUTS = 1 << 6;   // event subscription: output events (replay buffer saved, stream started)
const sha = s => crypto.createHash('sha256').update(s).digest('base64');

export class Obs {
  constructor() {
    this.ws = null; this.opts = null; this.pending = new Map(); this.seq = 0;
    this.connected = false; this.error = ''; this.version = '';
    this.listeners = new Set(); this.retry = null; this.wanted = false;
  }

  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #emit(type, data) { for (const fn of this.listeners) { try { fn(type, data); } catch {} } }

  /** Connect (or reconnect with new settings). Keeps retrying every 10 s while wanted. */
  connect(opts) {
    this.opts = { host: '127.0.0.1', port: 4455, password: '', ...opts };
    this.wanted = true;
    this.#open();
  }
  stop() { this.wanted = false; clearTimeout(this.retry); this.#close(); }

  #close() {
    const ws = this.ws; this.ws = null;
    if (ws) { ws.removeAllListeners(); try { ws.terminate(); } catch {} }
    if (this.connected) { this.connected = false; this.#emit('status'); }
    for (const p of this.pending.values()) p.reject(new Error('OBS disconnected'));
    this.pending.clear();
  }

  #open() {
    clearTimeout(this.retry); this.#close();
    const { host, port, password } = this.opts;
    let ws;
    try { ws = new WebSocket(`ws://${host}:${port}`, { handshakeTimeout: 4000 }); } catch (e) { return this.#failed(e.message); }
    this.ws = ws;
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.op === 0) {          // Hello → Identify
        const d = { rpcVersion: 1, eventSubscriptions: OUTPUTS };
        if (m.d.authentication) {
          if (!password) { this.#failed('OBS wants a password. Copy it from OBS → Tools → WebSocket Server Settings → Show Connect Info.'); return; }
          d.authentication = sha(sha(password + m.d.authentication.salt) + m.d.authentication.challenge);
        }
        this.version = m.d.obsWebSocketVersion || '';
        ws.send(JSON.stringify({ op: 1, d }));
      } else if (m.op === 2) {   // Identified
        this.connected = true; this.error = ''; this.#emit('status');
      } else if (m.op === 5) {   // Event
        this.#emit(m.d.eventType, m.d.eventData || {});
      } else if (m.op === 7) {   // RequestResponse
        const p = this.pending.get(m.d.requestId); if (!p) return;
        this.pending.delete(m.d.requestId);
        const st = m.d.requestStatus || {};
        if (st.result) p.resolve(m.d.responseData || {});
        else { const e = new Error(st.comment || `OBS said no (code ${st.code})`); e.code = st.code; p.reject(e); }
      }
    });
    ws.on('close', (code) => {
      if (this.ws !== ws) return;
      const why = code === 4009 ? 'The OBS WebSocket password is wrong.' : this.connected ? 'OBS closed the connection.' : '';
      this.#failed(why || this.error || 'Can\u2019t reach OBS. Is OBS open, with its WebSocket server turned on?');
    });
    ws.on('error', e => {
      if (this.ws !== ws) return;
      this.error = /ECONNREFUSED|ETIMEDOUT|timed out/i.test(e.message) ? 'Can\u2019t reach OBS. Is OBS open, with its WebSocket server turned on?' : e.message;
    });
  }

  #failed(msg) {
    this.error = msg; this.#close(); this.#emit('status');
    if (this.wanted) this.retry = setTimeout(() => this.#open(), 10_000);
  }

  request(requestType, requestData) {
    if (!this.connected || !this.ws) return Promise.reject(new Error('Not connected to OBS'));
    const requestId = 'vc' + (++this.seq);
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => { if (this.pending.delete(requestId)) reject(new Error('OBS didn\u2019t answer')); }, 6000);
    });
  }

  /** 'unavailable' = Replay Buffer is turned off in OBS Settings → Output; 'stopped' = on but not started; 'running'. */
  async replayState() {
    if (!this.connected) return 'unknown';
    try { const r = await this.request('GetReplayBufferStatus'); return r.outputActive ? 'running' : 'stopped'; }
    catch (e) { return e.code === 604 || e.code === 600 || /not available|replay buffer/i.test(e.message) ? 'unavailable' : 'unknown'; }
  }

  async startReplay() { await this.request('StartReplayBuffer'); }

  /** Saves the replay and resolves with the file path OBS wrote. */
  async saveReplay() {
    const saved = new Promise(res => {
      const off = this.onEvent((t, d) => { if (t === 'ReplayBufferSaved') { off(); res(d.savedReplayPath || ''); } });
      setTimeout(() => { off(); res(null); }, 8000);
    });
    await this.request('SaveReplayBuffer');
    const p = await saved;
    if (p) return p;
    try { return (await this.request('GetLastReplayBufferReplay')).savedReplayPath || ''; } catch { return ''; }
  }

  /** Milliseconds you've been streaming in OBS, or null when OBS isn't streaming. */
  async streamMs() {
    if (!this.connected) return null;
    try { const r = await this.request('GetStreamStatus'); return r.outputActive ? r.outputDuration : null; } catch { return null; }
  }

  status() { return { connected: this.connected, error: this.connected ? '' : this.error, version: this.version, wanted: this.wanted }; }
}
