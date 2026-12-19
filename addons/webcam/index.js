// VaultCast+ · Webcam borders. One OBS source (widgets/webcam.html) that you lay over your camera.
// Change the style, color, thickness or 4:3 / 16:9 here and OBS updates live, with no new link.
export const STYLES = ['solid', 'glow', 'double', 'gradient', 'neon', 'tactical', 'reactive', 'hype', 'plate'];

export default {
  name: 'Webcam Border',
  description: 'VaultCast+: a frame for your camera in 9 styles, in 4:3 or 16:9.',
  enabledByDefault: true,
  defaults: {
    style: 'solid',
    color: '#F7C948',
    thickness: 10,            // px at 1080p
    ratio: '16:9',            // 16:9 or 4:3
    plate: ['twitch.tv/ToadFx', '@ToadFx on TikTok'],   // name plate lines (cycles)
    plateEvery: 4             // seconds per name plate line
  },
  setup(ctx) {
    const has = () => ctx.plus?.has('webcam');
    const publish = () => {
      const s = ctx.settings;
      ctx.setState(has() ? {
        locked: false,
        style: STYLES.includes(s.style) ? s.style : 'solid',
        color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#F7C948',
        thickness: Math.min(Math.max(Number(s.thickness) || 6, 1), 40),
        ratio: s.ratio === '4:3' ? '4:3' : '16:9',
        plate: (s.plate || []).map(x => String(x).slice(0, 60)).filter(Boolean).slice(0, 8),
        plateEvery: Math.min(Math.max(Number(s.plateEvery) || 4, 2), 30)
      } : { locked: true });
    };
    // Live tweaks from the dashboard: saved right away, OBS updates without a reload
    ctx.action('set', patch => {
      if (!has()) throw new Error('Webcam borders are part of VaultCast+.');
      const ok = {};
      for (const k of ['style', 'color', 'thickness', 'ratio', 'plate', 'plateEvery']) if (patch?.[k] !== undefined) ok[k] = patch[k];
      ctx.saveSettings(ok); publish(); return { ok: true };
    });
    const off = ctx.plus?.onChange(publish);
    publish();
    return () => off?.();
  }
};
