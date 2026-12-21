// The beats of the end screens (UI agent; Dead.jsx, end.css), after the death sequence of the motion study (MOTION-SPEC 5.3): the
// screen cuts dark in one frame, holds, the banner arrives, then the keeper, the ledger, the way back. Pure (ui.render.test.js).
import { rand32 } from '../kit/ink.js';
import { BEAT } from '../kit/motion.js';

/**
 * ms after the screen opens. A death holds the dark longer (the world beat already played 1.5 s before it); the slice end, which is
 * a victory of sorts, arrives sooner. Reduced motion: everything at once (a plain fade).
 */
export function endBeats(tone = 'crimson', reduced = false) {
  if (reduced) return { pool: 0, banner: 0, title: 0, seal: 0, sub: 0, keeper: 0, ledger: 0, rows: 0, button: 0, note: 0, input: 0 };
  const banner = tone === 'gold' ? 700 : 1250; // the held beat in the dark
  const halves = BEAT.bannerIn; // each half of the banner sweeps out from the middle
  const title = banner + halves; // the title lands as the band completes (1.2x -> 1 in 120 ms)
  const ledger = title + 520;
  const rows = ledger + BEAT.inkLead + BEAT.panelInk + 60;
  const button = rows + 5 * 220 - 200;
  return {
    pool: 220,
    banner,
    title,
    seal: title + 90,
    sub: title + 220,
    keeper: title + 340,
    ledger,
    rows,
    button,
    note: button + 120,
    input: button + 200,
  };
}

/**
 * A hand-brushed band as a clip-path polygon (% of its box): ragged top and bottom, tapered ends. Deterministic for a seed.
 * `side` 'l' | 'r' | 'both' tapers the left end, the right end or both (a banner made of two halves sweeping out from the middle).
 */
export function bandPolygon(seed = 1, side = 'both', steps = 14) {
  const r = rand32(seed);
  const top = [];
  const bot = [];
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * 100;
    const endL = side !== 'r' && i === 0;
    const endR = side !== 'l' && i === steps;
    const seam = (side === 'r' && i === 0) || (side === 'l' && i === steps); // where two halves meet: the same edge on both
    const t = seam ? 6 : endL || endR ? 30 + r() * 10 : 2 + r() * 9;
    const b = seam ? 94 : endL || endR ? 62 + r() * 10 : 89 + r() * 9;
    top.push(`${x.toFixed(1)}% ${t.toFixed(1)}%`);
    bot.push(`${x.toFixed(1)}% ${b.toFixed(1)}%`);
  }
  return `polygon(${[...top, ...bot.reverse()].join(', ')})`;
}
