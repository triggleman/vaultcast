// Find a YouTube channel from whatever the streamer types: a name, @handle, channel link, video link or channel ID.
// Reads YouTube's public pages (no login, no API quota).
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+1; SOCS=CAI'          // skip the EU cookie page
};

async function page(url) {
  const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(10000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`YouTube answered ${res.status}`);
  return res.text();
}

// The JSON YouTube puts in the page: var ytInitialData = {...};
export function initialData(html) {
  const at = html.search(/(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*\{/);
  if (at < 0) return null;
  const start = html.indexOf('{', at);
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
function* walk(o, key) {
  if (!o || typeof o !== 'object') return;
  if (key in o) yield o[key];
  for (const v of Object.values(o)) if (v && typeof v === 'object') yield* walk(v, key);
}
const text = t => t?.simpleText ?? t?.content ?? (Array.isArray(t?.runs) ? t.runs.map(r => r.text).join('') : '') ?? '';
const img = list => { const u = [...(list || [])].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || ''; return u.startsWith('//') ? 'https:' + u : u; };
const handleFrom = s => (String(s || '').match(/@[\w.\-·]+/) || [])[0] || '';

// Search results: channelRenderer entries
export function parseSearch(data) {
  const out = [];
  for (const c of walk(data, 'channelRenderer')) {
    if (!c?.channelId || out.some(x => x.channelId === c.channelId)) continue;
    const texts = [text(c.subscriberCountText), text(c.videoCountText)];
    out.push({
      channelId: c.channelId,
      title: text(c.title),
      handle: handleFrom(c.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl) || texts.map(handleFrom).find(Boolean) || '',
      avatar: img(c.thumbnail?.thumbnails),
      subs: texts.find(t => /subscriber/i.test(t)) || ''
    });
    if (out.length >= 6) break;
  }
  return out;
}

// A channel's own page
export function parseChannel(data) {
  const m = data?.metadata?.channelMetadataRenderer;
  if (!m?.externalId) return null;
  let subs = '';
  for (const t of walk(data?.header, 'content')) if (typeof t === 'string' && /subscriber/i.test(t)) { subs = t; break; }
  if (!subs) for (const t of walk(data?.header, 'subscriberCountText')) { const s = text(t); if (s) { subs = s; break; } }
  return { channelId: m.externalId, title: m.title || '', handle: handleFrom(m.vanityChannelUrl), avatar: img(m.avatar?.thumbnails), subs };
}

async function channelPage(path) {
  const html = await page('https://www.youtube.com' + path);
  return html ? parseChannel(initialData(html)) : null;
}

/** → [{ channelId, title, handle, avatar, subs }] (best match first) */
export async function findChannel(q) {
  q = String(q || '').trim().slice(0, 200);
  if (!q) return [];
  let url = null; try { url = new URL(/^https?:\/\//i.test(q) ? q : (/^(www\.|m\.)?youtu(\.be|be\.com)\//i.test(q) ? 'https://' + q : '')); } catch {}

  if (url && /youtu/.test(url.hostname)) {
    const p = url.pathname;
    let m;
    if ((m = p.match(/^\/(@[^/]+)/))) return [await channelPage('/' + encodeURIComponent(m[1]).replace('%40', '@'))].filter(Boolean);
    if ((m = p.match(/^\/channel\/(UC[\w-]{22})/))) return [await channelPage('/channel/' + m[1])].filter(Boolean);
    if ((m = p.match(/^\/(c|user)\/([^/]+)/))) return [await channelPage(`/${m[1]}/${encodeURIComponent(m[2])}`)].filter(Boolean);
    // a video or live link: find whose it is
    const vid = url.hostname.includes('youtu.be') ? p.slice(1, 12) : (url.searchParams.get('v') || (p.match(/^\/(?:live|shorts)\/([\w-]{11})/) || [])[1]);
    if (vid) {
      const html = await page('https://www.youtube.com/watch?v=' + encodeURIComponent(vid));
      const ch = html && (html.match(/"channelId":"(UC[\w-]{22})"/) || [])[1];
      if (ch) return [await channelPage('/channel/' + ch)].filter(Boolean);
    }
    return [];
  }
  if (/^@[\w.\-·]{3,}$/.test(q)) return [await channelPage('/' + q)].filter(Boolean);
  if (/^UC[\w-]{22}$/.test(q)) return [await channelPage('/channel/' + q)].filter(Boolean);

  // A plain name: YouTube's channel search, plus the exact @handle if one exists
  const [exact, html] = await Promise.all([
    /^[\w.\-]{3,30}$/.test(q) ? channelPage('/@' + q).catch(() => null) : null,
    page(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAg%3D%3D`)
  ]);
  const found = html ? parseSearch(initialData(html)) : [];
  return exact ? [exact, ...found.filter(c => c.channelId !== exact.channelId)].slice(0, 6) : found;
}
