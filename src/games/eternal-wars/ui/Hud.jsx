// The in-game HUD (UI agent). Painted bitmap art, read at a glance; it moves by kit/MOTION.md (timings: kit/motion.js BEAT).
//   bottom left   the painted health bar. A blow: the fill drops at once, the pale recent-damage chunk waits 250 ms after the LATEST
//                 blow (a combo grows one chunk), then drains; the number snaps vermilion (back to parchment in 200 ms) and pulses
//                 1.25x (back in 150 ms); a major blow (over a tenth of max health) pulses the bar and its frame to 1.1x. Low health
//                 (35 % or less) is a two-beat heartbeat every 1.65 s on the bar and the number. A heal: a short gold wash, a pale
//                 ghost of where the health is going, the fill sweeps up into it while the number counts up. Then the cast gems and
//                 the dash charges as pips: a regained pip squashes in from 3x tall with one bright frame, a spent one drops out
//   left edge     the blessing tray: the four slots (strike, special, cast, dash) as a column of diamonds, the other blessings in a
//                 second column, "+n" past four. A new blessing lands white-hot and cools with a few gold flecks while the others
//                 glide 250 ms to their new places; a level-up pulses and lights its pip
//   bottom right  the currencies: a gain snaps the count to 1.8x in light gold, waits 750 ms, settles over 1 s while the tint returns
//                 to parchment; a "+N" beside it adds up the gains that keep coming (2.2 s), then fades; a spend shrinks it and ticks;
//                 "can't afford" (event `hud:deny` {currency}, or a "Not enough <currency>" toast) flashes it red and shakes it
//   top centre    the room's title card on entry (hud/InkBanner.jsx: a brush-stroke band, 2.75 s), or the boss bar in boss fights
//   bottom centre the interaction prompt on its plate: slides in in 140 ms, the key cap pops, leaves faster
// Every block slides 20-50 px in from its own edge while it fades (500 ms, smoothstep) when the HUD appears (after a conversation)
// and slides back out when a menu or a cinematic hides it. React renders from the ~10 Hz snapshot; health, gems and dashes are written
// straight to the DOM by a requestAnimationFrame loop reading game.ctx.sim.state.player (no React work per frame); one-shot beats
// are Web Animations on transform, opacity and colour only. Reduced motion: fades only.
import { memo, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { blessingElement, castElement, clamp01, currencies, fmtNum, hpFrac, realmLabel } from './format.js';
import { REALM_DEVA, giverInfo, paletteVars, rarityInfo } from './art.js';
import { ArtIcon } from './kit/Kit.jsx';
import { Flecks } from './kit/ink.js';
import { blessingIconUrl, iconUrl } from './kit/icons.js';
import { BEAT, useCountUp } from './kit/motion.js';
import { uiSound } from './kit/sound.js';
import { InkBanner, useBannerOut } from './hud/InkBanner.jsx';
import {
  HUD_SHOWN,
  ROOM_CARD,
  SLOT_ORDER,
  TRAY_PASSIVES,
  chargePips,
  currencyGain,
  defianceOf,
  deniedCurrency,
  healthTicks,
  hudHidden,
  levelPips,
  lowLevel,
  majorPulse,
  mergeGain,
  promptIcon,
  promptParts,
  reduceHudVisibility,
  roomKey,
  showKeyHints,
  shownCurrencies,
  stepChunk,
  stepHealth,
  trayChanges,
  trayLayout,
  traySig,
} from './hud.js';
import './hud.css';

// the colours a beat passes through (kit/MOTION.md rule 7: colour does half the motion)
const PARCH = '#fbf4e6';
const VERMILION = '#ff6a4e';
const GAIN_GOLD = '#fff064'; // a gain lands light gold...
const GAIN_ORANGE = '#ffb347'; // ...flicks orange, then cools to parchment over 2 s
const HEAL_GOLD = '#ffe39a';
const EASE_LAND = 'cubic-bezier(0.05, 0.9, 0.2, 1)';
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.25, 1)';
const EASE_LEAVE = 'cubic-bezier(0.55, 0, 0.8, 0.3)';

const ACTION_LABEL = { strike: 'Strike', special: 'Special', cast: 'Cast', dash: 'Dash' };
const SLOT_LABEL = { strike: 'Strike', special: 'Special', cast: 'Divine cast', dash: 'Dash' };
const DASH_RECHARGE = 0.55; // s after the last dash ends (sim/tuning.js PLAYER.dash.recharge): the pips' refill sweep

/** 0..1 of an ability's cooldown still to run, from whatever the sim publishes (p.cd[id], or p.<id>Cd / p.<id>CdMax). */
export function cooldownOf(p, id) {
  if (!p) return 0;
  if (p.cd && Number.isFinite(p.cd[id])) return clamp01(p.cd[id]);
  const left = p[`${id}Cd`];
  const max = p[`${id}CdMax`];
  if (Number.isFinite(left) && max > 0) return clamp01(left / max);
  if (id === 'cast') return p.gems >= 1 ? 0 : clamp01(1 - (p.gemT || 0));
  return 0;
}

/** The gem charge fills: [1, 1, 0.4] for 2 full gems and the third 40 % refilled. */
export function gemFills(gems, gemMax, gemT) {
  const n = Math.max(0, Math.min(8, Math.round(gemMax || 0)));
  const g = Math.max(0, Math.floor(gems || 0));
  return Array.from({ length: n }, (_, i) => (i < g ? 1 : i === g ? clamp01(gemT || 0) : 0));
}

/** Hide the combat HUD during cinematics and the last-kill moment (events from the WORLD and game-feel parts). */
export function useHudVisibility(game) {
  const [vis, dispatch] = useReducer(reduceHudVisibility, HUD_SHOWN);
  useEffect(() => {
    const ctx = game.ctx;
    const offs = ['view:cinematic', 'feel:lastkill', 'chamber'].map((type) =>
      ctx.on?.(type, (data) => dispatch({ type, data, now: performance.now() })),
    );
    const t = setInterval(() => dispatch({ type: 'tick', now: performance.now() }), 500);
    return () => {
      clearInterval(t);
      for (const off of offs) off?.();
    };
  }, [game]);
  return vis;
}

/**
 * A one-shot Web Animation (no React, no reflow); skipped when the element is gone. Reduced motion keeps only opacity frames.
 * Returns the Animation (or null).
 */
function play(el, frames, opts, reduced) {
  if (!el?.animate) return null;
  if (reduced) {
    const fade = frames.filter((f) => 'opacity' in f).map((f) => ({ opacity: f.opacity, offset: f.offset }));
    if (fade.length < 2) return null;
    return el.animate(fade, { ...opts, duration: Math.min(220, opts.duration || 220) });
  }
  return el.animate(frames, opts);
}

/** Colour flash: from `from` back to the element's own colour (read after cancelling the last flash, so a combo never sticks). */
function flashColour(el, store, from, duration, reduced, via) {
  if (!el || reduced) return;
  store.colour?.cancel();
  const own = typeof getComputedStyle === 'function' ? getComputedStyle(el).color : PARCH;
  const frames = via ? [{ color: from }, { color: via, offset: 0.07 }, { color: own }] : [{ color: from }, { color: own }];
  store.colour = play(el, frames, { duration, easing: 'linear' }, false);
}

/** A pip regained: squashes in from 3x tall in 200 ms with one bright frame. A pip spent: its lit crystal drops out. */
function pipIn(el, skew, reduced) {
  if (!el) return;
  play(el, [{ transform: `${skew} scaleY(3)` }, { transform: skew || 'none' }], { duration: 200, easing: EASE_OUT }, reduced);
  const fx = el.lastElementChild;
  if (!fx || reduced) return;
  fx.dataset.k = 'flash';
  play(fx, [{ opacity: 1 }, { opacity: 0 }], { duration: 40, easing: 'steps(1, end)' }, false);
}
function pipOut(el, skew, reduced) {
  if (!el) return;
  const fx = el.lastElementChild;
  if (fx) {
    fx.dataset.k = 'drop';
    play(fx, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(0.6em) scale(0.5)' }], { duration: 160, easing: EASE_LEAVE }, reduced);
  }
  play(el, [{ transform: `${skew} scale(0.82)` }, { transform: skew || 'none' }], { duration: 130, easing: EASE_OUT }, reduced);
}

// ---------------------------------------------------------------------------------------------------------------- vitals
function Pip({ kind }) {
  return (
    <i className={`ew-pip-${kind}`} data-s="on" style={{ '--f': 1 }}>
      <b />
      <em aria-hidden="true" />
    </i>
  );
}

const DASH_SKEW = 'skewX(-24deg)';

function Vitals({ game, snap, reduced }) {
  const root = useRef(null);
  const bar = useRef(null);
  const fill = useRef(null);
  const trail = useRef(null);
  const ghost = useRef(null);
  const flash = useRef(null);
  const wash = useRef(null);
  const num = useRef(null);
  const max = useRef(null);
  const gemsRef = useRef(null);
  const dashRef = useRef(null);
  const red = useRef(reduced);
  red.current = reduced;
  const [dashMax, setDashMax] = useState(() => Math.max(0, Math.round(game.ctx.sim?.state?.player?.dashMax || 0)));
  const f0 = hpFrac(snap.hp, snap.maxHp);
  const gemMax = Math.max(0, Math.min(8, Math.round(snap.gemMax || 0)));
  const def = defianceOf(snap);
  const ticks = healthTicks(snap.maxHp, 25);
  const el = castElement(snap) || 'gem';

  useLayoutEffect(() => {
    for (const r of [fill, trail, ghost]) r.current?.style.setProperty('--f', f0.toFixed(4));
    // the first value only: the loop owns these from here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const h = { shown: -1 };
    const w = { fill: '', trail: '', ghost: '', flash: '', bar: '', txt: '', mtxt: '', lvl: -1, heal: false, hp: -1, blows: 0, heals: 0 };
    const numFx = {};
    let gemsHad = -1;
    let dashHad = -1;
    let dashSweep = 1;
    let dmax = -1;
    const pipSet = (box, states) => {
      const kids = box?.children;
      if (!kids) return;
      for (let i = 0; i < kids.length && i < states.length; i++) {
        const k = kids[i];
        const s = states[i];
        if (k.dataset.s !== s.s) k.dataset.s = s.s;
        const f = s.f.toFixed(3);
        if (k._f !== f) {
          k._f = f;
          k.style.setProperty('--f', f);
        }
      }
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      // (ctx.__hudSlow: the debug captures slow the HUD down with the page's animations, to sample them on a slow machine)
      const dt = Math.min(0.1, (t - last) / 1000) * (game.ctx.__hudSlow || 1);
      last = t;
      const p = game.ctx.sim?.state?.player;
      if (!p) return;
      const fr = hpFrac(p.hp, p.maxHp);
      const first = h.shown < 0;
      stepHealth(h, fr, dt);
      const set = (ref, key, v) => {
        if (w[key] !== v) {
          w[key] = v;
          ref.current?.style.setProperty('--f', v);
        }
      };
      set(fill, 'fill', h.shown.toFixed(4));
      set(trail, 'trail', h.trail.toFixed(4));
      set(ghost, 'ghost', h.ghost.toFixed(4));
      // the blow's pale flash on the fill: a hard frame or two, not a fade
      const fl = h.flash > 0.62 ? '0.45' : '0'; // ~2 frames
      if (fl !== w.flash && flash.current) flash.current.style.opacity = w.flash = fl;
      // a major blow pulses the bar and its frame to 1.1x (10 ms up, 90 ms down)
      const ps = red.current ? 1 : majorPulse(h.majorT);
      const bt = ps === 1 ? '' : `scale(${ps.toFixed(3)})`;
      if (bt !== w.bar && bar.current) bar.current.style.transform = w.bar = bt;
      const l = lowLevel(fr);
      if (l !== w.lvl && root.current) {
        w.lvl = l;
        root.current.dataset.low = String(l);
      }
      // a blow: the number snaps vermilion (back in BEAT.hpFlash) and pulses 1.25x (back in BEAT.hpPulse)
      if (!first && h.blows !== w.blows && num.current) {
        flashColour(num.current, numFx, VERMILION, BEAT.hpFlash, red.current);
        numFx.pop?.cancel();
        numFx.pop = play(num.current, [{ transform: 'scale(1.25)' }, { transform: 'none' }], { duration: BEAT.hpPulse, easing: EASE_OUT }, red.current);
      }
      w.blows = h.blows;
      // a heal begins: a short gold wash over the bar (three hard frames) and a gold flick on the number
      if (!first && h.heals !== w.heals) {
        play(wash.current, [{ opacity: 0.85 }, { opacity: 0 }], { duration: 300, easing: 'steps(3, end)' }, red.current);
        if (num.current) {
          flashColour(num.current, numFx, HEAL_GOLD, 600, red.current);
          numFx.pop?.cancel();
          numFx.pop = play(num.current, [{ transform: 'scale(1.15)' }, { transform: 'none' }], { duration: 200, easing: EASE_OUT }, red.current);
        }
      }
      w.heals = h.heals;
      // the number: counts up with the heal sweep, drops at once on a blow
      const hpNow = h.healing ? Math.round(h.shown * (p.maxHp || 0)) : Math.ceil(Math.max(0, p.hp));
      const s = `${hpNow}`;
      if (s !== w.txt && num.current) {
        num.current.textContent = w.txt = s;
        w.hp = hpNow;
      }
      if (h.healing !== w.heal && root.current) root.current.classList.toggle('is-healing', (w.heal = h.healing));
      const m = `${Math.round(p.maxHp || 0)}`;
      if (m !== w.mtxt && max.current) max.current.textContent = w.mtxt = m;

      // cast gems: lit, the refilling one fills bottom-up, a regained one squashes in, a spent one drops out
      const g = Math.max(0, Math.floor(p.gems || 0));
      const box = gemsRef.current;
      if (box) {
        pipSet(box, chargePips(g, p.gemMax, p.gemT || 0));
        if (gemsHad >= 0 && g !== gemsHad) {
          if (g > gemsHad) for (let i = gemsHad; i < g; i++) pipIn(box.children[i], '', red.current);
          else for (let i = g; i < gemsHad; i++) pipOut(box.children[i], '', red.current);
        }
        if (box.classList.contains('is-empty') !== (g < 1)) box.classList.toggle('is-empty', g < 1);
      }
      gemsHad = g;

      // dash charges: the clip refills together a moment after the last dash: the empty pips sweep full, then squash in
      const dm = Math.max(0, Math.round(p.dashMax || 0));
      if (dm !== dmax) {
        dmax = dm;
        setDashMax(dm);
      }
      const dc = Math.max(0, Math.floor(p.dashCharges ?? dm));
      const dashing = p.action === 'dash';
      if (dashing || dc < dashHad) dashSweep = 0;
      else if (dc < dm) dashSweep = Math.min(1, dashSweep + dt / DASH_RECHARGE);
      const dbox = dashRef.current;
      if (dbox) {
        const states = [];
        for (let i = 0; i < dm; i++) states.push(i < dc ? { s: 'on', f: 1 } : { s: 'fill', f: dashing ? 0 : dashSweep });
        pipSet(dbox, states);
        if (dashHad >= 0 && dc > dashHad) for (let i = dashHad; i < dc; i++) pipIn(dbox.children[i], DASH_SKEW, red.current);
        else if (dashHad >= 0 && dc < dashHad) for (let i = dc; i < dashHad; i++) pipOut(dbox.children[i], DASH_SKEW, red.current);
      }
      dashHad = dc;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  return (
    <div className="ew-vitals" ref={root} data-low={lowLevel(f0)}>
      {def && (
        <span className="ew-dd" role="img" aria-label={`${def.left} of ${def.max} death defiance`}>
          {Array.from({ length: def.max }, (_, i) => (
            <i key={i} className={i < def.left ? 'is-on' : 'is-off'} />
          ))}
        </span>
      )}
      <div className="ew-vitals-row">
        <div
          className="ew-hpbar"
          ref={bar}
          role="meter"
          aria-label="Health"
          aria-valuemin={0}
          aria-valuemax={Math.round(snap.maxHp || 0)}
          aria-valuenow={Math.ceil(snap.hp || 0)}
        >
          <span className="ew-hpbar-body">
            <span className="ew-hpbar-well">
              <span className="ew-hpbar-trail" ref={trail} />
              <span className="ew-hpbar-ghost" ref={ghost} />
              <span className="ew-hpbar-fill" ref={fill}>
                <span className="ew-hpbar-flash" ref={flash} />
                <span className="ew-hpbar-beat" aria-hidden="true" />
                <span className="ew-hpbar-wash" ref={wash} aria-hidden="true" />
              </span>
              {ticks.map((x) => (
                <span key={x} className="ew-hpbar-tick" style={{ left: `${x * 100}%` }} />
              ))}
            </span>
            <span className="ew-hpbar-frame" aria-hidden="true" />
          </span>
        </div>
        <span className="ew-hpbar-num ew-num">
          <b ref={num}>{Math.ceil(snap.hp || 0)}</b>
          <span className="ew-hpbar-max">
            {' / '}
            <span ref={max}>{Math.round(snap.maxHp || 0)}</span>
          </span>
        </span>
        {gemMax > 0 && (
          <span className="ew-gems" ref={gemsRef} data-el={el} role="img" aria-label={`${Math.floor(snap.gems || 0)} of ${gemMax} cast gems`}>
            {Array.from({ length: gemMax }, (_, i) => (
              <Pip key={i} kind="gem" />
            ))}
          </span>
        )}
      </div>
      {dashMax > 0 && (
        <div className="ew-dashes" ref={dashRef} aria-hidden="true">
          {Array.from({ length: dashMax }, (_, i) => (
            <Pip key={i} kind="dash" />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- key hints
/** The first chamber teaches the keys: a quiet row of glyph + word. No buttons, no cooldown rings. */
export function KeyHints({ device }) {
  return (
    <div className="ew-hints ew-anim" aria-label="Controls">
      {SLOT_ORDER.map((id) => (
        <span key={id} className="ew-hint" data-ability={id}>
          <Glyph action={id} device={device} />
          <span>{ACTION_LABEL[id]}</span>
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- currencies
const CURRENCY_FALLBACK = {
  punya: 'lotus',
  gold: 'coin',
  ashtadhatu: 'ashtadhatu',
};
const CURRENCY_LABEL = { punya: 'Punya', gold: 'Gold', ashtadhatu: 'Ashtadhatu' };

/**
 * A currency. A gain: the count snaps to 1.8x in light gold, waits BEAT.coinSettleDelay, settles over BEAT.coinSettle while the tint
 * cools to parchment (it counts up meanwhile); "+N" beside it adds up the gains that land within BEAT.deltaMerge of the last one, then
 * fades in BEAT.deltaFade. A spend: a quick shrink and a tick. Can't afford (`deny` changes): a red flash, a 0.2 s shake, the error sound.
 */
const Currency = memo(function Currency({ id, value, reduced, ctx, deny }) {
  const numRef = useRef(null);
  const iconRef = useRef(null);
  const labelRef = useRef(null);
  const prev = useRef(null);
  const fx = useRef({});
  const timers = useRef([]);
  const [label, setLabel] = useState(null);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    const p = prev.current;
    prev.current = value;
    const gain = currencyGain(p, value);
    const spend = p != null && Number(value) < Number(p);
    const n = numRef.current;
    if (gain) {
      setLabel((l) => mergeGain(l && !l.leaving ? l : null, gain, performance.now()));
      fx.current.numW = n?.offsetWidth || 0; // the "+N" rides the big count's left edge (it grows leftward from its right end)
      fx.current.scale?.cancel();
      const total = BEAT.coinSettleDelay + BEAT.coinSettle;
      fx.current.scale = play(
        n,
        [{ transform: 'scale(1.8)' }, { transform: 'scale(1.8)', offset: BEAT.coinSettleDelay / total, easing: EASE_OUT }, { transform: 'none' }],
        { duration: total },
        reduced,
      );
      flashColour(n, fx.current, GAIN_GOLD, 2150, reduced, GAIN_ORANGE);
      play(iconRef.current, [{ transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 260, easing: EASE_OUT }, reduced);
      // the "+N" leaves BEAT.deltaMerge after the LAST gain
      timers.current.forEach(clearTimeout);
      timers.current = [
        setTimeout(() => setLabel((l) => (l ? { ...l, leaving: true } : l)), BEAT.deltaMerge),
        setTimeout(() => setLabel(null), BEAT.deltaMerge + BEAT.deltaFade),
      ];
    } else if (spend) {
      fx.current.scale?.cancel();
      fx.current.scale = play(n, [{ transform: 'scale(0.8)' }, { transform: 'none' }], { duration: 160, easing: EASE_OUT }, reduced);
      uiSound(ctx, 'tick', { el: `spend-${id}` });
    }
  }, [value, reduced, ctx, id]);
  // each gain merged into the "+N" pulses it and starts its gold cooling again (light gold to parchment over 1.6 s)
  useLayoutEffect(() => {
    const el = labelRef.current;
    if (!el || !label || label.leaving || reduced) return;
    fx.current.lpop?.cancel();
    fx.current.lpop = play(el, [{ transform: label.merged ? 'scale(1.25)' : 'translateX(0.5em) scale(0.8)', opacity: label.merged ? 1 : 0 }, { transform: 'none', opacity: 1 }], { duration: label.merged ? 120 : 150, easing: EASE_OUT }, false);
    fx.current.lcol?.cancel();
    fx.current.lcol = play(el, [{ color: GAIN_GOLD }, { color: PARCH }], { duration: 1600, easing: 'linear', fill: 'forwards' }, false);
    // keep clear of the count while it is 1.8x: the same hold and settle, as a translate
    const push = -0.8 * (fx.current.numW || 0);
    const total = BEAT.coinSettleDelay + BEAT.coinSettle;
    fx.current.lride?.cancel();
    fx.current.lride = play(el, [{ translate: `${push}px 0` }, { translate: `${push}px 0`, offset: BEAT.coinSettleDelay / total, easing: EASE_OUT }, { translate: '0 0' }], { duration: total }, false);
  }, [label?.n, label?.key, label?.leaving, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  // can't afford: a red flash and a short shake (3-6 px), the error sound
  useEffect(() => {
    if (!deny) return;
    const n = numRef.current;
    flashColour(n, fx.current, '#ff4a3a', 320, reduced);
    play(n?.parentElement, [{ translate: '0 0' }, { translate: '-0.3em 0' }, { translate: '0.26em 0' }, { translate: '-0.2em 0' }, { translate: '0.12em 0' }, { translate: '0 0' }], { duration: 200, easing: 'linear' }, reduced);
    if (deny.sound) uiSound(ctx, 'error', { el: `deny-${id}` });
  }, [deny]); // eslint-disable-line react-hooks/exhaustive-deps
  useCountUp(numRef, value, { from: value, reduced, fmt: fmtNum });
  return (
    <div className={`ew-cur is-${id}`}>
      {label && (
        <span className={`ew-cur-gain ew-num ${label.leaving ? 'is-leaving' : ''}`} key={label.key} ref={labelRef}>
          +{fmtNum(label.n)}
        </span>
      )}
      <span className="ew-cur-n ew-num" ref={numRef}>
        {fmtNum(value)}
      </span>
      <span className="ew-cur-icon" ref={iconRef}>
        <ArtIcon url={iconUrl('currency', id)} fallback={<Icon name={CURRENCY_FALLBACK[id]} size="100%" />} />
      </span>
      <span className="ew-sr">{CURRENCY_LABEL[id]}</span>
    </div>
  );
});

/** The currencies, bottom right. game: listens for "can't afford" (`hud:deny` {currency}, or a "Not enough <currency>" toast). */
export function Currencies({ snap, reduced = false, game = null }) {
  const c = currencies(snap);
  const [deny, setDeny] = useState(null);
  const ctx = game?.ctx;
  useEffect(() => {
    if (!ctx?.on) return undefined;
    const offs = [
      ctx.on('hud:deny', (d) => d?.currency && setDeny({ id: String(d.currency), key: performance.now(), sound: true })),
      ctx.on('toast', (d) => {
        const id = deniedCurrency(d?.text);
        if (id) setDeny({ id, key: performance.now(), sound: false });
      }),
    ];
    return () => offs.forEach((off) => off?.());
  }, [ctx]);
  return (
    <div className="ew-currencies">
      {shownCurrencies(c)
        .slice()
        .reverse()
        .map((id) => (
          <Currency key={id} id={id} value={c[id]} reduced={reduced} ctx={ctx} deny={deny?.id === id ? deny : null} />
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- room title
/**
 * The room's title card: the realm / chamber name on a brush-stroke band (hud/InkBanner.jsx) for a moment on entry, then it leaves.
 * It waits for a room wipe to finish; a room it already announced (the HUD comes back after every conversation) is not announced again.
 */
export const ROOM_TITLE_MS = ROOM_CARD.ms;
const ROOM_WAIT_MS = 250; // after the wipe has cleared
const roomTitleOf = (snap, key) => {
  const { title, sub } = realmLabel(snap);
  return { key, title, sub, deva: REALM_DEVA[key === 'hall' ? 'hall' : snap.realm] || '' };
};
function RoomTitle({ game, snap }) {
  const key = roomKey(snap);
  const ctx = game.ctx;
  const [shown, setShown] = useState(() => (key && ctx.__roomCardKey !== key ? roomTitleOf(snap, key) : null));
  const out = useBannerOut(shown?.key, ROOM_TITLE_MS);
  useEffect(() => {
    if (!key) return undefined;
    let t = 0;
    let waited = 0;
    const start = () => {
      ctx.__roomCardKey = key;
      setShown((s) => (s && s.key === key ? s : roomTitleOf(snap, key)));
      t = setTimeout(() => setShown(null), ROOM_TITLE_MS);
    };
    if (shown?.key === key) {
      // showing since mount: it is announced; make sure it ends
      ctx.__roomCardKey = key;
      t = setTimeout(() => setShown(null), ROOM_TITLE_MS);
      return () => clearTimeout(t);
    }
    if (ctx.__roomCardKey === key) return undefined; // already announced
    // a wipe (ctx.state.transition) hides the room: wait for it, then a beat
    const poll = () => {
      if (ctx.state?.transition && waited < 4000) {
        waited += 100;
        t = setTimeout(poll, 100);
      } else t = setTimeout(start, ROOM_WAIT_MS);
    };
    poll();
    return () => clearTimeout(t);
    // only a new room re-shows it; the snapshot changes ten times a second
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!shown) return null;
  return (
    <InkBanner
      key={shown.key}
      kind="room"
      prefix="ew-roomtitle"
      deva={shown.deva}
      title={shown.title}
      sub={shown.sub}
      out={out}
      ms={ROOM_TITLE_MS}
      seed={shown.key.length}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------------- blessings
function Diamond({ b, slot, col, row, fresh, up, fxKey = 0, k }) {
  const pips = b ? levelPips(b.level) : [];
  const rar = b ? rarityInfo(b.rarity).id : 'common';
  const g = b ? giverInfo(b.giver) : null;
  const label = b
    ? `${b.name || 'Blessing'}, ${g.name}${b.level > 1 ? `, level ${b.level}` : ''}`
    : `${SLOT_LABEL[slot] || 'Slot'}: no blessing yet`;
  return (
    <li
      className={`ew-bd is-${rar} ${b ? `is-held g-${b.giver || 'none'}` : 'is-empty'} ${col ? 'is-passive' : 'is-slot'} ${fresh ? 'is-new' : ''} ${up ? 'is-up' : ''}`}
      style={{ ...(b ? paletteVars(b.giver) : null), '--c': col, '--r': row }}
      aria-label={label}
      data-k={k}
    >
      <span className="ew-bd-body" key={fxKey}>
        <span className="ew-bd-icon">
          {b ? (
            <ArtIcon url={blessingIconUrl(b)} fallback={<Icon name={castIcon(blessingElement(b))} size="70%" />} />
          ) : (
            <ArtIcon url={iconUrl('slots', slot)} fallback={<Icon name={slot === 'cast' ? 'gem' : slot} size="60%" />} />
          )}
        </span>
        <span className="ew-bd-edge" aria-hidden="true" />
        <span className="ew-bd-frame" aria-hidden="true" />
        {b && <span className="ew-bd-tab" aria-hidden="true" />}
        {(fresh || up) && <span className="ew-bd-flash" aria-hidden="true" />}
      </span>
      {fresh && <span className="ew-bd-burst" key={`b${fxKey}`} aria-hidden="true" />}
      {(fresh || up) && <Flecks key={`f${fxKey}`} n={fresh ? 6 : 4} seed={fxKey + 3} x="50%" y="50%" dir={-90} arc={300} spread={2.1} delay={fresh ? 70 : 40} ms={480} />}
      {pips === null ? (
        <span className="ew-bd-lv ew-num" key={`l${fxKey}`}>
          Lv.{b.level}
        </span>
      ) : (
        pips.length > 0 && (
          <span className="ew-bd-pips" key={`p${fxKey}`} aria-hidden="true">
            {pips.map((_, i) => (
              <i key={i} className={up && i === pips.length - 1 ? 'is-new' : ''} />
            ))}
          </span>
        )
      )}
    </li>
  );
}

// The entrance / level-up marks stay until the next change (their animations run once, `both`); each change bumps `n`, which
// re-keys the animated parts so a second level-up of the same blessing plays again.
const EMPTY_FX = Object.freeze({ fresh: new Set(), up: new Set(), more: false, n: 0 });
// where a diamond sits: its layout box (offsetLeft / Top ignore transforms and running animations) plus the tray's own, which re-centres
// as the tray grows (top 47 %, translateY(-50 %) of its height)
const trayPos = (ul, li) => ({ x: ul.offsetLeft + li.offsetLeft, y: ul.offsetTop - ul.offsetHeight / 2 + li.offsetTop });
const Tray = memo(
  function Tray({ list, reduced = false }) {
    const prev = useRef(null);
    const prevMore = useRef(0);
    const ul = useRef(null);
    const where = useRef(new Map());
    const keys = useRef(new Map()); // blessing id -> the change that last animated it (stable: a diamond is never remounted later)
    const [fx, setFx] = useState(EMPTY_FX);
    const lay = trayLayout(list, TRAY_PASSIVES);
    const sig = traySig(list);
    // the diamonds that changed place glide to it in 250 ms (FLIP: the old place as a translate, then none)
    useLayoutEffect(() => {
      const box = ul.current;
      if (!box) return;
      const seen = new Map();
      for (const li of box.children) {
        const k = li.dataset.k;
        if (!k) continue;
        const at = trayPos(box, li);
        seen.set(k, at);
        const was = where.current.get(k);
        if (!was || reduced) continue;
        const dx = was.x - at.x;
        const dy = was.y - at.y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        if (Math.abs(dx) > 400 || Math.abs(dy) > 400) continue; // (a resize, not a move)
        li.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: 250, easing: EASE_OUT });
      }
      where.current = seen;
    }, [sig, reduced]);
    useEffect(() => {
      const ch = trayChanges(prev.current, list);
      const first = prev.current == null;
      prev.current = ch.seen;
      const moreUp = !first && lay.more > prevMore.current;
      prevMore.current = lay.more;
      if (!ch.fresh.length && !ch.up.length && !moreUp) return;
      setFx((f) => ({ fresh: new Set(ch.fresh), up: new Set(ch.up), more: moreUp, n: f.n + 1 }));
      // the signature stands for the list
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sig]);
    if (!Array.isArray(list) || !list.length) return null;
    for (const id of fx.fresh) keys.current.set(id, fx.n);
    for (const id of fx.up) keys.current.set(id, fx.n);
    if (fx.more) keys.current.set('+more', fx.n);
    const k = (b) => (b ? keys.current.get(b.id) || 0 : 0);
    return (
      <ul className="ew-tray" ref={ul} aria-label="Blessings" style={{ '--rows': Math.max(4, lay.passives.length + (lay.more ? 1 : 0) + 0.5) }}>
        {lay.slots.map((s, i) => (
          <Diamond key={s.slot} k={`s:${s.slot}`} slot={s.slot} b={s.b} col={0} row={i} fresh={!!s.b && fx.fresh.has(s.b.id)} up={!!s.b && fx.up.has(s.b.id)} fxKey={k(s.b)} />
        ))}
        {lay.passives.map((b, j) => (
          <Diamond key={b.id} k={`b:${b.id}`} b={b} col={1} row={j + 0.5} fresh={fx.fresh.has(b.id)} up={fx.up.has(b.id)} fxKey={k(b)} />
        ))}
        {lay.more > 0 && (
          <li className={`ew-bd is-more is-passive ${fx.more ? 'is-up' : ''}`} data-k="more" style={{ '--c': 1, '--r': lay.passives.length + 0.5 }} aria-label={`${lay.more} more blessings`}>
            <span className="ew-bd-body" key={keys.current.get('+more') || 0}>
              <span className="ew-bd-frame" aria-hidden="true" />
              <span className="ew-bd-more ew-num">+{lay.more}</span>
            </span>
          </li>
        )}
      </ul>
    );
  },
  (a, b) => traySig(a.list) === traySig(b.list) && a.reduced === b.reduced,
);

// ---------------------------------------------------------------------------------------------------------------- boss
function BossBar({ game, boss }) {
  const fill = useRef(null);
  const trail = useRef(null);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const c = { hp: -1, trail: 1, wait: 0 };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (t - last) / 1000) * (game.ctx.__hudSlow || 1);
      last = t;
      const e = game.ctx.sim?.state?.enemies?.find((x) => x.boss && x.alive);
      if (!e) return;
      // the fill jumps at once; the boss's recent-damage chunk waits 250 ms after the latest hit, then lingers down at 10 % a second
      stepChunk(c, hpFrac(e.hp, e.maxHp), dt);
      fill.current?.style.setProperty('--f', c.hp.toFixed(4));
      trail.current?.style.setProperty('--f', c.trail.toFixed(4));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  const phases = Math.max(1, Math.min(4, Number(boss.phases) || 3));
  return (
    <div
      className="ew-boss"
      role="meter"
      aria-label={`${boss.name} health`}
      aria-valuenow={Math.ceil(boss.hp || 0)}
      aria-valuemax={Math.round(boss.maxHp || 0)}
    >
      <span className="ew-boss-name">
        <span className="ew-roomtitle-end is-l" aria-hidden="true" />
        {String(boss.name || boss.kind || 'Foe')}
        <span className="ew-roomtitle-end is-r" aria-hidden="true" />
      </span>
      <span className="ew-hpbar is-boss">
        <span className="ew-hpbar-well">
          <span className="ew-hpbar-trail" ref={trail} />
          <span className="ew-hpbar-fill" ref={fill} />
          {Array.from({ length: phases - 1 }, (_, i) => (
            <span key={i} className="ew-hpbar-tick is-phase" style={{ left: `${((i + 1) / phases) * 100}%` }} />
          ))}
        </span>
        <span className="ew-hpbar-frame" aria-hidden="true" />
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- prompt
/** Keep the last prompt on screen `ms` after it clears, flagged as leaving (its exit animation). */
function useLingerPrompt(prompt, ms) {
  const [st, setSt] = useState({ p: prompt?.text ? prompt : null, leaving: false });
  const key = prompt?.text ? `${prompt.id}|${prompt.text}|${prompt.key || ''}` : '';
  useEffect(() => {
    if (key) {
      setSt({ p: prompt, leaving: false });
      return undefined;
    }
    setSt((s) => (s.p ? { ...s, leaving: true } : s));
    const t = setTimeout(() => setSt({ p: null, leaving: false }), ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ms]);
  return st;
}

export function Prompt({ game, prompt, device, raised = false }) {
  const { p, leaving } = useLingerPrompt(prompt, 110);
  if (!p || !p.text) return null;
  const ic = promptIcon(p.text);
  const url = ic ? iconUrl(ic.kind, ic.id) : null;
  if (device === 'touch') {
    if (leaving) return null;
    const input = game.ctx.input;
    return (
      <button
        type="button"
        className="ew-prompt is-touch ew-anim"
        onPointerDown={(e) => {
          e.preventDefault();
          input?.press?.('interact');
        }}
        onPointerUp={() => input?.release?.('interact')}
        onPointerCancel={() => input?.release?.('interact')}
      >
        {url ? (
          <span className="ew-prompt-icon">
            <ArtIcon url={url} fallback={<Icon name="hand" size="100%" />} />
          </span>
        ) : (
          <Icon name="hand" size="1.2em" />
        )}
        <span>{p.text}</span>
      </button>
    );
  }
  const { verb, rest } = promptParts(p.text);
  return (
    <div className={`ew-prompt ${raised ? 'is-raised' : ''} ${leaving ? 'is-leaving' : ''}`} role="status" key={p.id || p.text}>
      <Glyph action="interact" device={device} keyLabel={p.key || 'E'} className="ew-prompt-key" />
      <span className="ew-prompt-text">
        <b>{verb}</b>
        {rest && ` ${rest}`}
      </span>
      {url && (
        <span className={`ew-prompt-icon is-${ic.kind}`} aria-hidden="true">
          <ArtIcon url={url} />
        </span>
      )}
    </div>
  );
}

export default function Hud({ game, snap, device, touch, reduced = false, hints = 'auto' }) {
  const vis = useHudVisibility(game);
  const hidden = hudHidden(vis, snap) || !!(snap.menu && snap.menu !== 'dialogue');
  const keyHints = showKeyHints(snap, hints, touch);
  return (
    <div className={`ew-hud ${touch ? 'is-touch' : ''} ${hidden ? 'is-hidden' : ''}`} aria-hidden={hidden || undefined}>
      <div className="ew-lowedge" aria-hidden="true" />
      {!snap.boss && !snap.menu && <RoomTitle game={game} snap={snap} />}
      <div className="ew-hud-l">
        <Tray list={snap.blessings} reduced={reduced} />
      </div>
      <div className="ew-hud-br">
        <Currencies snap={snap} reduced={reduced} game={game} />
      </div>
      {snap.boss && snap.boss.maxHp > 0 && <BossBar game={game} boss={snap.boss} />}
      <div className="ew-hud-bl">
        <Vitals game={game} snap={snap} reduced={reduced} />
      </div>
      {keyHints && !snap.menu && <KeyHints device={device} />}
      {!touch && !snap.menu && <Prompt game={game} prompt={snap.prompt} device={device} raised={keyHints} />}
    </div>
  );
}
