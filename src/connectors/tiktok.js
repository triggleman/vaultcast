import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';

// TikTok has no public chat API; tiktok-live-connector reads the LIVE feed through a signing
// service (Euler Stream). It works without a key for light use; add a free apiKey from
// eulerstream.com in the dashboard if you hit rate limits.

const pick = (...vals) => vals.find(v => v !== undefined && v !== null && v !== '');

function userFrom(u = {}) {
  return {
    id: pick(u.userId, u.id),
    login: pick(u.uniqueId, u.displayId),
    name: pick(u.nickname, u.uniqueId, u.displayId, 'tiktok user'),
    avatar: pick(u.profilePictureUrl, u.profilePicture?.url?.[0], u.avatarThumb?.urlList?.[0]),
    badges: [],
    roles: {
      mod: !!pick(u.isModerator, u.userAttr?.isAdmin),
      sub: !!pick(u.isSubscriber, u.subscribeInfo?.isSubscribed)
    }
  };
}

export default function tiktok(hub, cfg) {
  let conn = null;
  let retry = null;
  let stopped = false;

  function scheduleRetry(reason) {
    if (stopped) return;
    const secs = cfg.retrySeconds || 60;
    hub.setStatus('tiktok', 'offline', `${reason} — checking again in ${secs}s`);
    clearTimeout(retry);
    retry = setTimeout(connect, secs * 1000);
  }

  async function connect() {
    if (stopped) return;
    if (!cfg.username) return hub.setStatus('tiktok', 'disabled', 'no username set');
    const name = cfg.username.replace(/^@/, '');
    hub.setStatus('tiktok', 'connecting', '@' + name);

    if (conn) { conn.removeAllListeners?.(); try { conn.disconnect(); } catch {} }
    const opts = { processInitialData: false, enableExtendedGiftInfo: true };
    if (cfg.apiKey) opts.apiKey = cfg.apiKey;
    conn = new TikTokLiveConnection(name, opts);

    conn.on(WebcastEvent.CHAT, d => {
      const user = userFrom(d.user), id = d.userIdentity || {};
      // What TikTok says about this person and your channel (used by text-to-speech filters)
      user.roles.sub = user.roles.sub || !!id.isSubscriberOfAnchor;
      user.roles.mod = user.roles.mod || !!id.isModeratorOfAnchor;
      user.roles.follower = !!(id.isFollowerOfAnchor || id.isMutualFollowingWithAnchor || Number(d.user?.followInfo?.followStatus) > 0);
      user.roles.gifter = !!id.isGiftGiverOfAnchor;
      hub.push({ platform: 'tiktok', sourceId: d.common?.msgId, user, text: pick(d.comment, d.content, '') });
    });

    conn.on(WebcastEvent.GIFT, d => {
      // Streakable gifts fire on every combo tick — only show the final one
      const giftType = pick(d.giftDetails?.giftType, d.gift?.type, d.giftType);
      const giftName = pick(d.extendedGiftInfo?.name, d.gift?.name, d.giftDetails?.giftName, d.giftName, 'a gift');
      const count = Number(pick(d.repeatCount, d.comboCount, 1)) || 1;
      const coins = Number(pick(d.giftDetails?.diamondCount, d.diamondCount, d.extendedGiftInfo?.diamond_count, d.extendedGiftInfo?.diamondCount, 0)) || 0;
      const image = pick(d.giftPictureUrl, d.giftDetails?.giftImage?.giftPictureUrl, d.extendedGiftInfo?.image?.url_list?.[0], d.extendedGiftInfo?.icon?.url_list?.[0]);
      // Every tick of a streak, for live counters ("Rose x1, x2, x3…"); chat and totals only use the final one
      hub.emit('tiktok', { type: 'combo', user: userFrom(d.user), giftName, count, image, done: !(giftType === 1 && !d.repeatEnd) });
      if (giftType === 1 && !d.repeatEnd) return;
      hub.emit('tiktok', { type: 'gift', user: userFrom(d.user), giftId: pick(d.giftId, d.extendedGiftInfo?.id), giftName, count, coins: coins * count, image });
      hub.push({ platform: 'tiktok', kind: 'event', user: userFrom(d.user), text: '',
        event: { type: 'gift', label: `sent ${giftName}${count > 1 ? ' ×' + count : ''}`, amount: count, coins: coins * count } });
    });

    conn.on(WebcastEvent.FOLLOW, d => hub.push({ platform: 'tiktok', kind: 'event',
      user: userFrom(d.user), text: '', event: { type: 'follow', label: 'followed' } }));

    conn.on(WebcastEvent.LIKE, d => {
      const n = Number(pick(d.likeCount, d.count, 1)) || 1;
      hub.emit('tiktok', { type: 'like', user: userFrom(d.user), count: n, total: Number(d.totalLikeCount) || null });
      if (cfg.showLikes) hub.push({ platform: 'tiktok', kind: 'event', user: userFrom(d.user), text: '', event: { type: 'like', label: `sent ${n} likes` } });
    });

    // Someone came into the LIVE (the TikTok LIVE add-on turns these into "joined" lines)
    conn.on(WebcastEvent.MEMBER, d => hub.emit('tiktok', { type: 'join', user: userFrom(d.user) }));

    // 'total' = watching right now ('totalUser' counts everyone who ever joined)
    conn.on(WebcastEvent.ROOM_USER, d => { const n = d?.viewerCount ?? d?.total; if (n != null) hub.setViewers('tiktok', n); });
    conn.on(WebcastEvent.STREAM_END, () => { hub.setViewers('tiktok', null); scheduleRetry('stream ended'); });
    conn.on(ControlEvent?.DISCONNECTED ?? 'disconnected', () => scheduleRetry('disconnected'));
    conn.on(ControlEvent?.ERROR ?? 'error', e => console.warn('[tiktok]', e?.info || e?.message || e));

    try {
      const state = await conn.connect();
      hub.setStatus('tiktok', 'connected', `@${name} (room ${state?.roomId ?? '?'})`);
      hub.emit('tiktok', { type: 'live', roomId: String(state?.roomId ?? '') });
    } catch (e) {
      const msg = String(e?.info || e?.message || e).split('\n')[0];
      scheduleRetry(/offline|not.*live|UserOffline/i.test(msg) ? 'not live' : msg.slice(0, 120));
    }
  }

  return {
    start() { stopped = false; return connect(); },
    stop() { stopped = true; clearTimeout(retry); try { conn?.disconnect(); } catch {} conn = null; }
  };
}
