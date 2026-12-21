// VaultCast login server ("auth broker").
//
// Holds VaultCast's own Twitch / Google / Kick app secrets so streamers never need developer keys:
// they click "Log in", approve on the platform's page, and land back in their own VaultCast.
//
//   GET  /config                      which platforms are ready
//   GET  /start/:platform?port&state  -> platform's authorize page
//   GET  /callback/:platform          <- platform sends the user back; we swap the code for tokens
//                                        and hand them to http://localhost:<port> (never anywhere else)
//   POST /refresh/:platform           { refresh_token } -> fresh tokens
//
// Stateless: login state is sealed (AES-256-GCM) into the OAuth "state" value.
// Tokens go back in the URL #fragment, which browsers never send to any server or log.
//
// Environment variables (Netlify → Site configuration → Environment variables):
//   STATE_SECRET           any long random string
//   TWITCH_CLIENT_ID   TWITCH_CLIENT_SECRET
//   GOOGLE_CLIENT_ID   GOOGLE_CLIENT_SECRET
//   KICK_CLIENT_ID     KICK_CLIENT_SECRET
import crypto from 'node:crypto';

const env = k => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '').trim();

export const PROVIDERS = {
  twitch: {
    id: 'TWITCH', scopes: 'user:read:chat user:write:chat moderator:manage:chat_messages moderator:manage:banned_users clips:edit channel:manage:broadcast', pkce: false,
    authorize: 'https://id.twitch.tv/oauth2/authorize', token: 'https://id.twitch.tv/oauth2/token',
    extra: { force_verify: 'true' }
  },
  youtube: {
    id: 'GOOGLE', scopes: 'https://www.googleapis.com/auth/youtube.force-ssl', pkce: true,
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    extra: { access_type: 'offline', prompt: 'consent' }
  },
  kick: {
    id: 'KICK', scopes: 'user:read channel:read chat:write moderation:ban moderation:chat_message:manage', pkce: true,
    authorize: 'https://id.kick.com/oauth/authorize', token: 'https://id.kick.com/oauth/token',
    extra: {}
  }
};
// Lets the test suite point at a fake platform. Never set this in production.
if (env('VAULTCAST_TEST_OAUTH')) for (const p of Object.values(PROVIDERS)) {
  p.authorize = env('VAULTCAST_TEST_OAUTH') + '/authorize'; p.token = env('VAULTCAST_TEST_OAUTH') + '/token';
}

const creds = p => ({ id: env(`${PROVIDERS[p].id}_CLIENT_ID`), secret: env(`${PROVIDERS[p].id}_CLIENT_SECRET`) });
const ready = p => { const c = creds(p); return !!(c.id && c.secret); };
const b64url = b => Buffer.from(b).toString('base64url');
const key = () => crypto.createHash('sha256').update(env('STATE_SECRET') || 'missing').digest();

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj)), c.final()]);
  return b64url(Buffer.concat([iv, c.getAuthTag(), body]));
}
function unseal(s) {
  try {
    const raw = Buffer.from(String(s), 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
  } catch { return null; }
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }
});
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, text, status = 400) => new Response(`<!doctype html><meta charset="utf-8"><title>VaultCast</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#f4efe4;font:16px system-ui;text-align:center">
<div style="max-width:440px;padding:30px"><h1 style="color:#F7C948;font-size:24px">${esc(title)}</h1><p style="color:#a9a29a">${esc(text)}</p></div>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
const redirect = url => new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store' } });

async function tokenCall(p, params) {
  const res = await fetch(PROVIDERS[p].token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(Object.entries(params).filter(([, v]) => v))
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(data.error_description || data.message || data.error || `HTTP ${res.status}`);
  return data;
}
const pick = t => ({ access_token: t.access_token, refresh_token: t.refresh_token || null, expires_in: t.expires_in || null,
  scope: Array.isArray(t.scope) ? t.scope.join(' ') : (t.scope || '') });

export default async function handler(req) {
  const url = new URL(req.url);
  const [, route, p] = url.pathname.replace(/\/+$/, '').split('/');
  const self = `${url.origin}`;

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type' } });

  if (route === 'config') {
    return json({ name: 'VaultCast login server', platforms: Object.fromEntries(Object.keys(PROVIDERS).map(k => [k, ready(k)])) });
  }
  if (!PROVIDERS[p]) return page('Unknown platform', 'This login link is broken.', 404);
  const prov = PROVIDERS[p], c = creds(p);
  if (!ready(p) || !env('STATE_SECRET')) return page('Not set up yet', `VaultCast's ${p} login isn't switched on yet.`, 503);

  if (route === 'start') {
    const port = Number(url.searchParams.get('port'));
    const appState = url.searchParams.get('state') || '';
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[\w-]{16,128}$/.test(appState)) return page('Bad login link', 'Start the login again from VaultCast.');
    const verifier = prov.pkce ? b64url(crypto.randomBytes(48)) : undefined;
    const state = seal({ p, port, s: appState, v: verifier, exp: Date.now() + 15 * 60_000 });
    const q = new URLSearchParams({ client_id: c.id, redirect_uri: `${self}/callback/${p}`, response_type: 'code', scope: prov.scopes, state, ...prov.extra });
    if (verifier) { q.set('code_challenge', b64url(crypto.createHash('sha256').update(verifier).digest())); q.set('code_challenge_method', 'S256'); }
    return redirect(`${prov.authorize}?${q}`);
  }

  if (route === 'callback') {
    const st = unseal(url.searchParams.get('state'));
    if (!st || st.p !== p || st.exp < Date.now()) return page('Login expired', 'Go back to VaultCast and click Log in again.');
    // Only ever hand tokens to the VaultCast running on this same computer.
    const back = `http://localhost:${st.port}/auth/${p}/receive`;
    const fail = msg => redirect(`${back}#${new URLSearchParams({ state: st.s, error: msg })}`);
    if (url.searchParams.get('error')) return fail(url.searchParams.get('error_description') || url.searchParams.get('error'));
    try {
      const t = await tokenCall(p, { client_id: c.id, client_secret: c.secret, code: url.searchParams.get('code'),
        grant_type: 'authorization_code', redirect_uri: `${self}/callback/${p}`, code_verifier: st.v });
      const data = b64url(JSON.stringify({ ...pick(t), client_id: c.id }));
      return redirect(`${back}#${new URLSearchParams({ state: st.s, data })}`);
    } catch (e) { return fail(e.message); }
  }

  if (route === 'refresh' && req.method === 'POST') {
    let body = {};
    try { body = await req.json(); } catch {}
    if (!body.refresh_token || String(body.refresh_token).length > 4096) return json({ error: 'refresh_token required' }, 400);
    try {
      const t = await tokenCall(p, { client_id: c.id, client_secret: c.secret, refresh_token: body.refresh_token, grant_type: 'refresh_token' });
      return json({ ...pick(t), client_id: c.id });
    } catch (e) { return json({ error: e.message }, 400); }
  }
  return page('Not found', '', 404);
}

export const config = { path: ['/config', '/start/*', '/callback/*', '/refresh/*'] };
