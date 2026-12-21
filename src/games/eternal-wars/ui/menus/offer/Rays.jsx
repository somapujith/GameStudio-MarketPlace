// <Rays n={16} className="..." /> (UI motion): slowly turning painted light shards behind a giver or round the gift's orb. A pool of n
// shards, each replayed with a fresh random angle, size and life when it ends (offer/fx.js raySpec), so the starburst never repeats:
// with the default pool a new shard is born every 200-250 ms and lives 3-4 s. Web Animations on transform + opacity only (a slowed
// document timeline slows them too). The container's own CSS sets the position (--rx, --ry), shard size (--rl, --rt), overall
// opacity, entrance and slow turn. Nothing under reduced motion.
import { useEffect, useRef } from 'react';
import { RAYS, prefersReduced, rayKeyframes, raySpec } from './fx.js';

export default function Rays({ n = 16, className = '', life = RAYS.life, scale = RAYS.scale, every = RAYS.every, live = 4, reduced = false }) {
  const ref = useRef(null);
  const cfg = useRef({ life, scale, every, live });
  cfg.current = { life, scale, every, live };
  useEffect(() => {
    const box = ref.current;
    if (!box || reduced || prefersReduced() || typeof box.animate !== 'function') return undefined;
    const { life: lf, scale: sc, every: ev, live: lv } = cfg.current;
    const r = Math.random;
    const anims = new Set();
    let dead = false;
    const play = (el, delay) => {
      if (dead) return;
      const s = raySpec(r, { life: lf, scale: sc });
      el.dataset.t = String(s.tone);
      const a = el.animate(rayKeyframes(s), { duration: s.life, delay, easing: 'linear' });
      anims.add(a);
      a.onfinish = () => {
        anims.delete(a);
        play(el, 0);
      };
    };
    // a few shards are already part-way through their life (the light is there the moment it is shown), the rest are born one by one
    let t = 0;
    [...box.children].forEach((el, i) => {
      if (i < lv) play(el, -Math.round((0.2 + r() * 0.3) * lf[1]));
      else {
        t += ev[0] + r() * (ev[1] - ev[0]);
        play(el, Math.round(t));
      }
    });
    return () => {
      dead = true;
      for (const a of anims) a.cancel();
    };
  }, [n, reduced]);
  if (reduced) return null;
  return (
    <span ref={ref} className={`ew-rays ${className}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
