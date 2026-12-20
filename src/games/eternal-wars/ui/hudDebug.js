// HUD debug hooks (UI agent): window.__eternalwars.debug.hud (dev and ?debug only), for screenshots of the HUD's moments.
//   banner('cleared' | 'boss' | 'victory' | 'defied')   fires the event that shows that banner
//   heal(n) / hurt(n)                                     moves the prince's health (the bar's heal sweep and damage trail)
//   gems(n) / dashes(n)                                   sets the cast gems / dash charges now (the pips' pop and crack)
export function installHudDebug(game) {
  if (typeof window === 'undefined' || !window.__eternalwars?.debug) return () => {};
  const ctx = game.ctx;
  const player = () => ctx.sim?.state?.player;
  const hud = {
    banner(kind = 'cleared', name) {
      const p = player() || { x: 0, z: 0 };
      if (kind === 'cleared') ctx.emit('run:cleared', { depth: 2, chambers: 2, punya: 12, gold: 30 });
      else if (kind === 'boss') ctx.emit('kill', { id: 'debug-boss', kind: name || 'gatekeeper', x: p.x, z: p.z, boss: true, name });
      else if (kind === 'victory') ctx.emit('run:victory', { summary: { realm: 'paataala', chambers: 4 } });
      else if (kind === 'defied') ctx.emit('death-defiance', { x: p.x, z: p.z });
      return kind;
    },
    heal(n = 30) {
      const p = player();
      if (p) p.hp = Math.min(p.maxHp, p.hp + n);
      ctx.emit('heal', { amount: n, hp: p?.hp, x: p?.x, z: p?.z });
      return p?.hp;
    },
    hurt(n = 20) {
      ctx.sim?.debug?.hurt?.(n);
      return player()?.hp;
    },
    gems(n) {
      const p = player();
      if (p) p.gems = Math.max(0, Math.min(p.gemMax, n));
      return p?.gems;
    },
    dashes(n) {
      const p = player();
      if (p) p.dashCharges = Math.max(0, Math.min(p.dashMax, n));
      return p?.dashCharges;
    },
  };
  window.__eternalwars.debug.hud = hud;
  return () => {
    if (window.__eternalwars?.debug?.hud === hud) delete window.__eternalwars.debug.hud;
  };
}
