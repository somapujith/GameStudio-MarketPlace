// <Rays n={16} className="..." /> (UI motion): slowly turning painted light shards behind a giver or round the gift's orb. A pool of n
// shards, each replayed with a fresh random angle, size and life when it ends (offer/fx.js raySpec), so the starburst never repeats:
// with the default pool a new shard is born every 200-250 ms and lives 3-4 s. Web Animations on transform + opacity only (a slowed
// document timeline slows them too). A shard only gets its layer when it is born (a timer, not an animation delay), so opening the
// screen does not ask the GPU to raster the whole pool in one frame. The container's own CSS sets the position (--rx, --ry), shard
// size (--rl, --rt), overall opacity, entrance and slow turn. Nothing under reduced motion.
import { useEffect, useRef } from 'react';
import { RAYS, prefersReduced, rayKeyframes, raySpec } from './fx.js';

export default function Rays({ n = 16, className = '', life = RAYS.life, scale = RAYS.scale, every = RAYS.every, live = 3, start = 0, reduced = false }) {
  const ref = useRef(null);
  const cfg = useRef({ life, scale, every, live, start });
  cfg.current = { life, scale, every, live, start };
  useEffect(() => {
    const box = ref.current;
    if (!box || reduced || prefersReduced() || typeof box.animate !== 'function') return undefined;
    const { life: lf, scale: sc, every: ev, live: lv, start: st } = cfg.current;
    const r = Math.random;
    const anims = new Set();
    const timers = [];
    let dead = false;
    const play = (el, age = 0) => {
      if (dead) return;
      const s = raySpec(r, { life: lf, scale: sc });
      el.dataset.t = String(s.tone);
      // a negative delay starts a shard part-way through its life (the light is there the moment it is shown)
      const a = el.animate(rayKeyframes(s), { duration: s.life, delay: -Math.round(age * s.life), easing: 'linear' });
      anims.add(a);
      a.onfinish = () => {
        anims.delete(a);
        play(el);
      };
    };
    let t = st;
    [...box.children].forEach((el, i) => {
      if (i < lv) timers.push(setTimeout(() => play(el, 0.2 + r() * 0.3), st));
      else {
        t += ev[0] + r() * (ev[1] - ev[0]);
        timers.push(setTimeout(() => play(el), Math.round(t)));
      }
    });
    return () => {
      dead = true;
      timers.forEach(clearTimeout);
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
