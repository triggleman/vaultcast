// Anonymous usage count for VaultCast.
//
//   POST /ping   { id, v, os }   a copy of VaultCast is open today (sent once a day by the app)
//   GET  /stats?key=STATS_KEY    how many people use VaultCast (only for you, the owner)
//
// "id" is a random number each copy makes for itself. Nothing else is stored:
// no IP address, name, channel, chat or login.
//
// Environment variable (Netlify → Site configuration → Environment variables):
//   STATS_KEY   any long random string; it's the password for /stats
import { getStore } from '@netlify/blobs';

const env = k => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '').trim();
const OSES = ['windows', 'mac', 'linux', 'other'];
const day = (d = new Date()) => d.toISOString().slice(0, 10);
const daysAgo = n => day(new Date(Date.now() - n * 86400000));

async function listAll(store, prefix) {
  const out = [];
  for await (const page of store.list({ prefix, paginate: true })) out.push(...page.blobs.map(b => b.key));
  return out;
}

async function ping(req) {
  let b; try { b = await req.json(); } catch { return new Response('bad', { status: 400 }); }
  const id = String(b?.id || '');
  const v = String(b?.v || '').slice(0, 20);
  const os = OSES.includes(b?.os) ? b.os : 'other';
  if (!/^[a-f0-9]{32}$/.test(id) || !/^\d+\.\d+\.\d+$/.test(v)) return new Response('bad', { status: 400 });
  const store = getStore('usage');
  const today = day();
  // Key holds everything: day/<date>/<id>/<version>/<os>, so counting needs only a list, no reads
  const old = await listAll(store, `day/${today}/${id}/`);
  await Promise.all(old.map(k => store.delete(k)));
  await store.set(`day/${today}/${id}/${v}/${os}`, '1');
  const seen = await listAll(store, `seen/${id}/`);
  if (!seen.length) await store.set(`seen/${id}/${today}`, '1');
  return new Response(null, { status: 204 });
}

async function stats(req) {
  const key = env('STATS_KEY');
  const given = new URL(req.url).searchParams.get('key') || '';
  if (!key) return new Response('Add STATS_KEY in Netlify first (see usage.mjs).', { status: 503 });
  if (given !== key) return new Response('Wrong key.', { status: 403 });
  const store = getStore('usage');

  // Last 30 days
  const days = [];
  const last7 = new Set(), last30 = new Set();
  const versions = {}, oses = {};
  for (let i = 0; i < 30; i++) {
    const d = daysAgo(i);
    const keys = await listAll(store, `day/${d}/`);
    const ids = new Set();
    for (const k of keys) {
      const [, , id, v, os] = k.split('/');
      ids.add(id); last30.add(id); if (i < 7) last7.add(id);
      if (i < 7) { versions[v] = (versions[v] || new Set()).add(id); oses[os] = (oses[os] || new Set()).add(id); }
    }
    days.push([d, ids.size]);
  }
  const seen = await listAll(store, 'seen/');
  const firstDays = {};
  for (const k of seen) { const d = k.split('/')[2]; firstDays[d] = (firstDays[d] || 0) + 1; }
  const count = o => Object.entries(o).map(([k, s]) => [k, s.size]).sort((a, b) => b[1] - a[1]);

  if (new URL(req.url).searchParams.get('format') === 'json') {
    return Response.json({ today: days[0][1], last7: last7.size, last30: last30.size, allTime: seen.length,
      days, versions: count(versions), os: count(oses) });
  }
  const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>VaultCast users</title>
<style>body{font:16px system-ui;background:#111;color:#eee;margin:0;padding:20px;max-width:520px}h1{color:#F7C948;margin:0 0 14px}
.big{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:20px}.big div{background:#1d1d1d;border-radius:12px;padding:14px}
.big b{display:block;font-size:30px;color:#F7C948}table{width:100%;border-collapse:collapse;margin-bottom:20px}td{padding:6px 4px;border-bottom:1px solid #2a2a2a}
td:last-child{text-align:right}h2{font-size:15px;color:#aaa;margin:0 0 6px}</style>
<h1>VaultCast users</h1>
<div class="big"><div><b>${days[0][1]}</b>open today</div><div><b>${last7.size}</b>last 7 days</div>
<div><b>${last30.size}</b>last 30 days</div><div><b>${seen.length}</b>ever counted</div></div>
<h2>Versions (last 7 days)</h2><table>${count(versions).map(([a, b]) => row('v' + a, b)).join('') || row('none yet', '')}</table>
<h2>Computers (last 7 days)</h2><table>${count(oses).map(([a, b]) => row(a, b)).join('') || row('none yet', '')}</table>
<h2>Each day</h2><table>${days.map(([d, n]) => row(d, n + (firstDays[d] ? ` <small style="color:#8c8">(+${firstDays[d]} new)</small>` : ''))).join('')}</table>
<p style="color:#777;font-size:13px">Counts copies of VaultCast 1.18.0 or newer that were opened. Older versions don't report.</p>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export default async function handler(req) {
  const route = new URL(req.url).pathname.replace(/\/+$/, '');
  if (route === '/ping' && req.method === 'POST') return ping(req);
  if (route === '/stats' && req.method === 'GET') return stats(req);
  return new Response('Not found', { status: 404 });
}

export const config = { path: ['/ping', '/stats'] };
