// VaultCast+ licenses.
//
//   POST /plus/activate    { key, device }              key from a Polar purchase (or a free key) -> signed pass
//   POST /plus/refresh     { key, activation, device }  check the key is still paid for -> fresh pass
//   POST /plus/deactivate  { key, activation }          free up a computer slot (moving to a new PC)
//   GET  /plus/pubkey                                   the public key VaultCast uses to check passes
//
// A "pass" is a small signed note: "this computer has VaultCast+ until <date>". The app checks the
// signature with the public key, so a pass can't be faked or edited. Passes last 7 days and the app
// renews them twice a day, so a cancelled subscription stops within a week, and a streamer
// without internet keeps VaultCast+ for up to a week.
//
// Environment variables (Netlify → Site configuration → Environment variables):
//   POLAR_ORG_ID    your Polar organization ID (Polar → Settings)
//   POLAR_SANDBOX   set to 1 while testing with Polar's sandbox (test cards, no real money)
//   COMP_KEYS       free keys you hand out yourself, comma-separated, e.g. your own key, founding streamers.
//                   Make each one long and random. Remove one from the list to switch it off.
// The signing key is made automatically the first time and kept in Netlify's storage. It never leaves the server.
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

const env = k => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '').trim();
const PASS_DAYS = 7;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const b64u = buf => Buffer.from(buf).toString('base64url');
const hashKey = key => crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);

async function signingKey() {
  const store = getStore('plus');
  let pem = await store.get('signing-key');
  if (!pem) {
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    // onlyIfNew: if two requests race, the first key wins and both use it
    await store.set('signing-key', pem, { onlyIfNew: true });
    pem = await store.get('signing-key');
  }
  return crypto.createPrivateKey(pem);
}

async function pass({ key, device, activation, plan }) {
  const now = Math.floor(Date.now() / 1000);
  const body = { v: 1, plan, sub: hashKey(key), device, act: activation || null, iat: now, exp: now + PASS_DAYS * 86400 };
  const payload = b64u(JSON.stringify(body));
  const sig = crypto.sign(null, Buffer.from(payload), await signingKey());
  return { pass: payload + '.' + b64u(sig), until: body.exp * 1000, plan, activation: activation || null };
}

function compKey(key) {
  const list = env('COMP_KEYS').split(',').map(s => s.trim()).filter(s => s.length >= 12);
  return list.some(k => k.length === key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key)));
}

// Polar's public license endpoints (made for desktop apps: no secret token needed)
const POLAR = () => env('POLAR_SANDBOX') === '1' ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
async function polar(action, body) {
  const org = env('POLAR_ORG_ID');
  if (!org) throw Object.assign(new Error('VaultCast+ isn\'t set up yet.'), { status: 503 });
  const r = await fetch(`${POLAR()}/v1/customer-portal/license-keys/${action}`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ ...body, organization_id: org }), signal: AbortSignal.timeout(12000)
  });
  const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

const BAD_KEY = 'That key didn\'t work. Check it matches the one in your VaultCast+ email.';
const ENDED = 'This VaultCast+ key isn\'t active anymore (the subscription may have ended).';

async function activate({ key, device }) {
  if (compKey(key)) return json(await pass({ key, device, plan: 'comp' }));
  let activation = null;
  const a = await polar('activate', { key, label: 'VaultCast ' + device.slice(0, 8), meta: { device } });
  if (a.ok) activation = a.data.id;
  else if (a.status === 403 && /limit/i.test(JSON.stringify(a.data)))
    return json({ error: 'This key is already used on the most computers allowed. Turn VaultCast+ off on another computer first, or remove one in your Polar account.' }, 403);
  else if (a.status === 404 || a.status === 422) return json({ error: BAD_KEY }, 400);
  // (403 without "limit" = activations are switched off for this product: just validate)
  const v = await polar('validate', { key, ...(activation ? { activation_id: activation } : {}) });
  if (!v.ok) return json({ error: v.status === 404 ? BAD_KEY : 'Couldn\'t check the key right now. Try again in a minute.' }, v.status === 404 ? 400 : 502);
  if (v.data.status !== 'granted' || (v.data.expires_at && Date.parse(v.data.expires_at) < Date.now())) return json({ error: ENDED }, 402);
  return json(await pass({ key, device, activation, plan: 'plus' }));
}

async function refresh({ key, device, activation }) {
  if (compKey(key)) return json(await pass({ key, device, plan: 'comp' }));
  const v = await polar('validate', { key, ...(activation ? { activation_id: activation } : {}) });
  if (v.status === 404) return json({ error: ENDED, ended: true }, 402);
  if (!v.ok) return json({ error: 'Couldn\'t check the key right now.' }, 502);
  if (v.data.status !== 'granted' || (v.data.expires_at && Date.parse(v.data.expires_at) < Date.now())) return json({ error: ENDED, ended: true }, 402);
  return json(await pass({ key, device, activation, plan: 'plus' }));
}

async function deactivate({ key, activation }) {
  if (activation && !compKey(key)) await polar('deactivate', { key, activation_id: activation }).catch(() => {});
  return json({ ok: true });
}

export default async function handler(req) {
  const route = new URL(req.url).pathname.replace(/\/+$/, '');
  try {
    if (route === '/plus/pubkey' && req.method === 'GET') {
      const pub = crypto.createPublicKey(await signingKey()).export({ type: 'spki', format: 'pem' });
      return new Response(pub, { headers: { 'content-type': 'text/plain' } });
    }
    if (req.method !== 'POST') return new Response('Not found', { status: 404 });
    let b; try { b = await req.json(); } catch { return json({ error: 'bad request' }, 400); }
    const key = String(b?.key || '').trim().slice(0, 200);
    const device = String(b?.device || '');
    const activation = b?.activation ? String(b.activation).slice(0, 100) : null;
    if (!key || !/^[a-f0-9]{32}$/.test(device) && route !== '/plus/deactivate') return json({ error: 'bad request' }, 400);
    if (route === '/plus/activate') return await activate({ key, device });
    if (route === '/plus/refresh') return await refresh({ key, device, activation });
    if (route === '/plus/deactivate') return await deactivate({ key, activation });
    return new Response('Not found', { status: 404 });
  } catch (e) {
    return json({ error: e.status ? e.message : 'Something went wrong. Try again in a minute.' }, e.status || 500);
  }
}

export const config = { path: ['/plus/activate', '/plus/refresh', '/plus/deactivate', '/plus/pubkey'] };
