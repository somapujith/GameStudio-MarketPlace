// window.__eternalwars debug hooks (lead), installed in dev or with ?debug. Parts add their own under debug.<area>.
export function installDebug(game) {
  if (typeof window === 'undefined') return;
  const { ctx } = game;
  const debug = {
    step: (seconds = 1) => game.advance(seconds),
    pause: () => (ctx.state.paused = true),
    resume: () => (ctx.state.paused = false),
    god(on = true) {
      ctx.state.god = !!on;
      ctx.sim?.debug?.god?.(on);
    },
    killAll: () => ctx.sim?.debug?.killAll?.(),
    teleport(x, z) {
      const p = ctx.sim?.state?.player;
      if (p) Object.assign(p, { x, z, px: x, pz: z });
    },
    goto: (realm, depth = 1) => ctx.run?.debug?.goto?.(realm, depth),
    boss: (kind) => ctx.run?.debug?.boss?.(kind),
    give: (blessingId) => ctx.run?.debug?.give?.(blessingId),
    quality: (tier) => ctx.view?.setQuality?.(tier),
    die: () => ctx.run?.debug?.die?.(),
    clear: () => ctx.run?.debug?.clear?.(),
  };
  Object.defineProperty(debug, 'combat', { get: () => ctx.sim?.debug, enumerable: true });
  window.__eternalwars = { ctx, game, debug };
}
