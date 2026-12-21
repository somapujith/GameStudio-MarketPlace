// <Halo active /> (UI motion): the halo of small gold flecks round the focused blessing (kit/MOTION.md rule 5, instead of a bigger
// scale). Place it inside the card's positioned box. While active, a fleck is born every 100-200 ms somewhere on the box's edge; each
// lives 1-2 s, drifting outward and spinning (offer/fx.js haloSpec). When the focus leaves, no new fleck is born and the living ones
// finish their flight. A pool of n DOM diamonds on Web Animations (transform + opacity); nothing under reduced motion.
import { useEffect, useRef } from 'react';
import { HALO, haloKeyframes, haloSpec, prefersReduced } from './fx.js';

export default function Halo({ active = false, reduced = false, n = 10 }) {
  const ref = useRef(null);
  const all = useRef(new Set());
  useEffect(
    () => () => {
      for (const a of all.current) a.cancel();
      all.current.clear();
    },
    [],
  );
  useEffect(() => {
    const box = ref.current;
    if (!active || !box || reduced || prefersReduced() || typeof box.animate !== 'function') return undefined;
    const host = box.parentElement;
    const w = host?.offsetWidth || 0;
    const h = host?.offsetHeight || 0;
    if (!w || !h) return undefined;
    const k = Math.max(0.5, (window.innerHeight || 1080) / 1080);
    const r = Math.random;
    const mine = new Set();
    let dead = false;
    const play = (el, delay) => {
      if (dead) return;
      const f = haloSpec(r, w, h, k);
      el.dataset.t = f.tone;
      const a = el.animate(haloKeyframes(f), { duration: f.life, delay, easing: 'linear' });
      mine.add(a);
      all.current.add(a);
      a.onfinish = () => {
        mine.delete(a);
        all.current.delete(a);
        play(el, 0);
      };
    };
    let t = 0;
    for (const el of box.children) {
      play(el, Math.round(t));
      t += HALO.every[0] + r() * (HALO.every[1] - HALO.every[0]);
    }
    return () => {
      dead = true;
      // flecks not born yet never are; the ones in flight finish it
      for (const a of mine) {
        const delay = a.effect?.getTiming?.().delay || 0;
        if ((a.currentTime ?? 0) < delay) {
          a.cancel();
          all.current.delete(a);
        }
      }
    };
  }, [active, reduced]);
  if (reduced) return null;
  return (
    <span ref={ref} className="ew-bhalo" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
