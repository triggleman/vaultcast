// VaultCast+ · Theme packs: one pick restyles the chat overlay, alerts, goals, pinned, polls, hype train and giveaways.
export const PACKS = {
  cdark: 'Clean Dark', clight: 'Clean Light', cline: 'Clean Outline', ccolor: 'Clean Color',
  neon: 'Neon Arcade', tac: 'Tactical HUD', gold: 'Gold Vault', cozy: 'Cozy Café', pix: 'Retro Pixel', glass: 'Frosted Glass', snow: 'Winter'
};
const CLEAN = ['cdark', 'clight', 'cline', 'ccolor'];

export default {
  name: 'Theme Packs',
  description: 'VaultCast+: one click restyles your chat overlay, alerts, goals, polls, hype train and more.',
  enabledByDefault: true,
  defaults: { pack: '', accent: '#F7C948' },     // '' = no pack (each widget keeps its own look)
  setup(ctx) {
    const has = () => ctx.plus?.has('packs');
    const publish = () => {
      const s = ctx.settings, pack = PACKS[s.pack] ? s.pack : '';
      // The clean packs use your color; the others have their own colors built in
      ctx.setState(has() ? { locked: false, pack, accent: CLEAN.includes(pack) ? s.accent : null } : { locked: true, pack: '' });
    };
    ctx.action('set', ({ pack, accent } = {}) => {
      if (!has()) throw new Error('Theme packs are part of VaultCast+.');
      const patch = {};
      if (pack !== undefined) patch.pack = PACKS[pack] ? pack : '';
      if (accent !== undefined && /^#[0-9a-f]{6}$/i.test(accent)) patch.accent = accent;
      ctx.saveSettings(patch); publish(); return { ok: true };
    });
    const off = ctx.plus?.onChange(publish);
    publish();
    return () => off?.();
  }
};
