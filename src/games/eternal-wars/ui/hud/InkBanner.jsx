// The brush-stroke banner (UI motion, kit/MOTION.md): the room's title card (Hud.jsx RoomTitle) and the big moments ("Chamber Cleared",
// "<Boss> Vanquished", "Death Defied", "Victory": Overlays.jsx). Drawn, not tweened:
//   0 ms       a flat gold flare bursts from the centre (a painted lozenge, stepped frames) and wet ink is flung out from it both
//              ways (two InkBlot halves, 160 ms), then dries away
//   50-330 ms  the lacquer band is painted out from the centre both ways (two halves: 'stroke-r' leftwards, 'stroke' rightwards)
//   150 ms     the title lands from 1.2x in 120 ms (readable by ~270 ms), then creeps ~6 % larger for as long as it stays
//   230 ms     the painted gold end caps flare in; at 330 ms one hard frame of gold leaf and flecks fly off both ends
//   out        (the last BEAT.bannerOut) the words cool to vermilion while they fade, the band is eaten back into the centre
// A rewards line can count its numbers up (<CountUp>). Reduced motion: plain fades (kit/ink.css + banner.css).
import { useEffect, useRef, useState } from 'react';
import { Flecks, InkBlot, Leaf, inkClass, inkStyle } from '../kit/ink.js';
import { BEAT, useCountUp } from '../kit/motion.js';
import { fmtNum } from '../format.js';
import './banner.css';

/** When the band is whole (the leaf and the flecks): the blot leads the band by BEAT.inkLead, the band takes BEAT.panelInk. */
export const BANNER_LANDED = BEAT.inkLead + BEAT.panelInk;

/** true once a banner `ms` long (keyed by `key`) reaches its exit: its last BEAT.bannerOut. */
export function useBannerOut(key, ms) {
  const [out, setOut] = useState(false);
  useEffect(() => {
    setOut(false);
    if (!key || !(ms > 0)) return undefined;
    const t = setTimeout(() => setOut(true), Math.max(0, ms - BEAT.bannerOut));
    return () => clearTimeout(t);
  }, [key, ms]);
  return out;
}

/** A number that counts up from 0 into its place (the rewards line), `delay` ms after it mounts. */
export function CountUp({ value, delay = 0, reduced = false }) {
  const ref = useRef(null);
  useCountUp(ref, value, { from: 0, delay, reduced, fmt: fmtNum });
  return <b ref={ref}>{fmtNum(value)}</b>;
}

/**
 * kind: a tone class (cleared | boss | victory | defied | room); prefix: the class prefix of the parts the callers style (ew-banner,
 * ew-roomtitle); over / title / sub: the lines (sub may be nodes); deva: a line in Devanagari over the title; seal: the painted seal
 * stamped behind (boss, victory); out: playing the exit; ms: the whole life (the title's creep runs over it); seed: the flecks.
 */
export function InkBanner({ kind = 'cleared', prefix = 'ew-banner', over, title, sub, deva, seal = false, out = false, ms = 3000, seed = 1, className = '', style, role = 'status' }) {
  const half = (side) => {
    const k = side === 'l' ? 'stroke-r' : 'stroke';
    return (
      <i
        className={`ew-ib-half is-${side} ${out ? inkClass(k, 'out') : inkClass(k)}`}
        style={out ? inkStyle(BEAT.bannerOut * 0.8, 40) : inkStyle(BEAT.panelInk, BEAT.inkLead)}
      />
    );
  };
  return (
    <div className={`ew-ib ${prefix} is-${kind} ${out ? 'is-out' : ''} ${className}`} role={role} style={{ '--ib-ms': `${ms}ms`, ...style }}>
      <div className="ew-ib-stage">
        {!out && <InkBlot kind="stroke-r" ms={BEAT.blotInk} hold={180} className="ew-ib-blot is-l" inset="-6% 50% -6% -3%" />}
        {!out && <InkBlot kind="stroke" ms={BEAT.blotInk} hold={180} className="ew-ib-blot is-r" inset="-6% -3% -6% 50%" />}
        <span className="ew-ib-band" aria-hidden="true">
          {half('l')}
          {half('r')}
          {!out && <Leaf delay={BANNER_LANDED} className="ew-ib-leaf" />}
        </span>
        {!out && <i className="ew-ib-flare" aria-hidden="true" />}
        {seal && <span className={`ew-ib-seal ${prefix}-seal`} aria-hidden="true" />}
        {deva && (
          <span className={`ew-ib-deva ${prefix}-deva`} lang="sa">
            {deva}
          </span>
        )}
        {over && <p className={`ew-ib-over ${prefix}-over`}>{over}</p>}
        <div className={`ew-ib-row ${prefix}-row`}>
          <span className={`ew-ib-end ${prefix}-end is-l`} aria-hidden="true" />
          <p className={`ew-ib-title ${prefix}-title`}>{title}</p>
          <span className={`ew-ib-end ${prefix}-end is-r`} aria-hidden="true" />
          {!out && <Flecks n={7} seed={seed} x="0%" y="50%" dir={180} arc={120} spread={3} delay={BANNER_LANDED} />}
          {!out && <Flecks n={7} seed={seed + 7} x="100%" y="50%" dir={0} arc={120} spread={3} delay={BANNER_LANDED + 20} />}
        </div>
        <span className="ew-ib-rule" aria-hidden="true" />
        {sub && <p className={`ew-ib-sub ${prefix}-sub`}>{sub}</p>}
      </div>
    </div>
  );
}
