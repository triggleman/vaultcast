// Viewer count widget settings: which platforms to show, in what order, and the look.
// The OBS widget (/widgets/viewers.html) follows these live, so you never need a new link.
export default {
  name: 'Viewer Count',
  description: 'Live viewers on each platform for your OBS scene. Pick platforms and their order on the Widgets page.',
  defaults: {
    order: ['twitch', 'youtube', 'kick', 'tiktok', 'rumble', 'x'],
    hidden: [],                 // platforms you never want shown
    style: 'row',               // row · stack · pills
    showOffline: false          // show platforms that aren't live (as "–")
  },
  setup(ctx) {
    const s = ctx.settings;
    const ALL = ['twitch', 'youtube', 'kick', 'tiktok', 'rumble', 'x'];
    const order = [...new Set([...(s.order || []).filter(p => ALL.includes(p)), ...ALL])];
    ctx.setState({ order, hidden: (s.hidden || []).filter(p => ALL.includes(p)), style: s.style, showOffline: !!s.showOffline });
  }
};
