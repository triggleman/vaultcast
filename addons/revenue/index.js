// Potential revenue: an estimate of what this stream has earned from subs, gift subs, bits,
// Super Chats, memberships, TikTok gifts and Rumble rants, after each platform's cut.
// Only the streamer sees it (dashboard, chat window and pop-out chat); it never goes on stream.
// Payout numbers are editable in the dashboard, because splits differ by account (Affiliate, Partner, Partner Plus…).

// Rough exchange rates to US dollars, for Super Chats in other currencies. Estimates only.
const FX = {
  USD: 1, CAD: .73, AUD: .66, NZD: .6, EUR: 1.08, GBP: 1.27, JPY: .0066, KRW: .00073, INR: .012, MXN: .055,
  BRL: .18, PHP: .017, CHF: 1.12, SEK: .095, NOK: .093, DKK: .145, PLN: .25, TRY: .03, HKD: .128, SGD: .74,
  TWD: .031, ZAR: .055, IDR: .000062, THB: .028, MYR: .22, CZK: .043, HUF: .0027, ILS: .27, ARS: .001, CLP: .001, COP: .00025, PEN: .27
};
const SYMBOLS = [
  ['CA$', 'CAD'], ['A$', 'AUD'], ['NZ$', 'NZD'], ['MX$', 'MXN'], ['R$', 'BRL'], ['HK$', 'HKD'], ['NT$', 'TWD'], ['S$', 'SGD'],
  ['US$', 'USD'], ['€', 'EUR'], ['£', 'GBP'], ['¥', 'JPY'], ['₩', 'KRW'], ['₹', 'INR'], ['₱', 'PHP'], ['₺', 'TRY'], ['₪', 'ILS'],
  ['zł', 'PLN'], ['฿', 'THB'], ['$', 'USD']
];

/** "$5.00", "CA$10.00", "€5,00", "¥500", "PLN 20.00" → US dollars (approximate). */
export function moneyToUsd(v) {
  if (typeof v === 'number') return v;
  const s = String(v || '').trim();
  if (!s) return 0;
  let cur = 'USD';
  const code = s.match(/\b([A-Z]{3})\b/);
  if (code && FX[code[1]]) cur = code[1];
  else for (const [sym, c] of SYMBOLS) if (s.includes(sym)) { cur = c; break; }
  let num = s.replace(/[^\d.,]/g, '');
  if (/,\d{1,2}$/.test(num)) num = num.replace(/\./g, '').replace(',', '.');   // 5,00 → 5.00
  else num = num.replace(/,/g, '');                                          // 1,000.00 → 1000.00
  const n = parseFloat(num);
  return Number.isFinite(n) ? n * (FX[cur] ?? 1) : 0;
}

const SIX_HOURS = 6 * 3600e3;

export default {
  name: 'Potential Revenue',
  description: 'Estimates what this stream earned from subs, bits, KICKs, Super Chats, memberships, gifts and rants after each platform\u2019s cut. Only you see it.',
  enabledByDefault: true,
  defaults: {
    // What YOU get, in US dollars, after the platform's cut
    twitchTier1: 2.50, twitchTier2: 5.00, twitchTier3: 12.50, twitchPrime: 2.50, twitchBit: 0.01,
    youtubeShare: 70, youtubeMember: 3.49,
    kickSub: 4.75, kickKick: 0.0095,   // KICKs: about a cent each, 95% to you
    tiktokCoin: 0.005,
    rumbleShare: 80, rumbleSub: 5.00,
    showInChat: true          // the green "+$2.50" next to paid events in the chat window
  },

  setup(ctx) {
    const s = ctx.settings;
    const data = ctx.store.get();
    const fresh = () => ({ startedAt: Date.now(), lastAt: 0, total: 0, by: {}, counts: {}, recent: [] });
    if (!data.session || (data.session.lastAt && Date.now() - data.session.lastAt > SIX_HOURS)) data.session = fresh();
    let saveT = null;
    const publish = () => {
      const x = data.session;
      ctx.setState({ total: round(x.total), by: Object.fromEntries(Object.entries(x.by).map(([k, v]) => [k, round(v)])),
        counts: x.counts, recent: x.recent.slice(0, 12), startedAt: x.startedAt, showInChat: !!s.showInChat });
      clearTimeout(saveT); saveT = setTimeout(() => ctx.store.save(data), 1500);
    };
    const round = n => Math.round(n * 100) / 100;

    /** What one paid event is worth to the streamer, in US dollars (0 if it isn't paid). */
    const value = (msg) => {
      const e = msg.event || {}, p = msg.platform, n = Math.max(1, Number(e.amount) || 1);
      switch (`${p}:${e.type}`) {
        case 'twitch:cheer': return (Number(e.amount) || 0) * s.twitchBit;
        case 'twitch:sub': case 'twitch:giftsub': {
          const per = e.prime ? s.twitchPrime : e.tier === 3 ? s.twitchTier3 : e.tier === 2 ? s.twitchTier2 : s.twitchTier1;
          return per * (e.type === 'giftsub' ? n : 1);
        }
        case 'youtube:superchat': return moneyToUsd(e.amount) * s.youtubeShare / 100;
        case 'youtube:member': return s.youtubeMember;
        case 'youtube:giftsub': return s.youtubeMember * n;
        case 'kick:cheer': return (Number(e.amount) || 0) * (s.kickKick ?? 0.0095);
        case 'kick:sub': return s.kickSub;
        case 'kick:giftsub': return s.kickSub * n;
        case 'tiktok:gift': return (Number(e.coins) || 0) * s.tiktokCoin;
        case 'rumble:rant': return moneyToUsd(e.amount) * s.rumbleShare / 100;
        case 'rumble:sub': return s.rumbleSub;
        case 'rumble:giftsub': return s.rumbleSub * n;
        default: return 0;
      }
    };

    // Tag paid events before they reach the chat window, so it can show "+$2.50"
    ctx.onMessage(msg => {
      if (msg.kind !== 'event' || !msg.event || msg.platform === 'system') return msg;
      const v = value(msg);
      if (v > 0) msg.event.value = round(v);
      return msg;
    });

    ctx.onFinal(msg => {
      const v = msg.event?.value;
      if (!(v > 0) || msg.test) return;
      const x = data.session;
      if (x.lastAt && Date.now() - x.lastAt > SIX_HOURS) data.session = fresh();
      const y = data.session;
      y.total += v; y.by[msg.platform] = (y.by[msg.platform] || 0) + v;
      y.counts[msg.platform] = (y.counts[msg.platform] || 0) + 1;
      y.lastAt = Date.now();
      y.recent.unshift({ platform: msg.platform, name: msg.user?.name || 'someone', label: msg.event.label || msg.event.type, value: v, ts: Date.now() });
      y.recent.length = Math.min(y.recent.length, 30);
      publish();
    });

    ctx.action('reset', () => { data.session = fresh(); publish(); return { ok: true }; });
    ctx.action('settings', (body = {}) => {
      const patch = {};
      for (const [k, v] of Object.entries(body)) {
        if (k === 'showInChat') patch[k] = !!v;
        else if (k in s && Number.isFinite(Number(v)) && Number(v) >= 0) patch[k] = Number(v);
      }
      ctx.saveSettings(patch); publish();
      return { ok: true, settings: { ...s } };
    });
    publish();
    return () => { clearTimeout(saveT); ctx.store.save(data); };
  }
};

