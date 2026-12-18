// YouTube's daily API allowance is shared by everyone using VaultCast's built-in login.
// When Google says it's used up, stop trying (each failed try still counts) until it resets at midnight Pacific.
let pausedUntil = 0;

function nextPacificMidnight(now = new Date()) {
  const pt = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const offset = now.getTime() - pt.getTime();
  const mid = new Date(pt); mid.setHours(24, 0, 0, 0);
  return mid.getTime() + offset;
}
const isQuotaError = e => e?.status === 403 && /quota|dailyLimit|rateLimitExceeded/i.test(String(e?.message || ''));

export const ytQuota = {
  get paused() { return Date.now() < pausedUntil; },
  until() { return pausedUntil; },
  message() {
    const t = new Date(pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `YouTube's daily limit for VaultCast is used up, so sending and moderating on YouTube is paused until about ${t}. YouTube chat still shows as normal.`;
  },
  check() { if (this.paused) { const e = new Error(this.message()); e.quota = true; throw e; } },
  /** Run a YouTube API call; if it fails for quota, pause and throw a friendly error. */
  async run(fn) {
    this.check();
    try { return await fn(); }
    catch (e) {
      if (isQuotaError(e)) { pausedUntil = nextPacificMidnight(); const f = new Error(this.message()); f.quota = true; throw f; }
      throw e;
    }
  }
};
