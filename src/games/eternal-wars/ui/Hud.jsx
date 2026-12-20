// The in-game HUD (UI agent). Painted bitmap art, read at a glance, every piece animated in, out and on change.
//   bottom left   the painted health bar: a blow drops the fill at once, the lost chunk lingers in parchment then drains, the bar
//                 flashes and jolts by the size of the blow; a heal shows a pale ghost of where the health is going and the fill
//                 sweeps up into it while the number counts up. "77 / 100" beside it, then the cast gems as pips (the one refilling
//                 fills from the bottom; a spent gem cracks, a refilled one pops), the dash charges as slanted pips under the bar,
//                 and the death-defiance lotus buds above it
//   left edge     the blessing tray: the four slots (strike, special, cast, dash) as a column of diamonds, empty ones as dim
//                 emblems; the other blessings in a second column between them, "+n" past four. The frame's metal is the rarity,
//                 the icon and the tab are the giver's colours, pips under the tip are the level. A new blessing drops in with a
//                 burst; a level-up pulses and lights its pip
//   bottom right  the currencies: number + icon, a pop, a count-up and "+n" on a gain
//   top centre    the room's title for a moment on entry, between painted gold ends; a boss bar in boss fights
//   bottom centre the interaction prompt on its plate: it slides in when something is in reach and out when it is not; key glyph,
//                 the verb in gold and the target's icon
// React renders from the ~10 Hz snapshot; health, gems and dashes are written straight to the DOM by a requestAnimationFrame loop
// reading game.ctx.sim.state.player (no React work per frame). The HUD hides during cinematics and the last-kill moment.
import { memo, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { blessingElement, castElement, clamp01, currencies, fmtNum, hpFrac, realmLabel } from './format.js';
import { REALM_DEVA, giverInfo, paletteVars, rarityInfo } from './art.js';
import { ArtIcon } from './kit/Kit.jsx';
import { blessingIconUrl, iconUrl } from './kit/icons.js';
import { useCountUp } from './kit/motion.js';
import {
  HUD_SHOWN,
  SLOT_ORDER,
  TRAY_PASSIVES,
  chargePips,
  currencyGain,
  defianceOf,
  healthTicks,
  hudHidden,
  joltOffset,
  levelPips,
  lowLevel,
  promptIcon,
  promptParts,
  reduceHudVisibility,
  roomKey,
  showKeyHints,
  shownCurrencies,
  stepHealth,
  stepTrail,
  trayChanges,
  trayLayout,
  traySig,
} from './hud.js';
import './hud.css';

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

/** A one-shot Web Animation (no React, no reflow); skipped when the element is gone. Reduced motion keeps only opacity frames. */
function play(el, frames, opts, reduced) {
  if (!el?.animate) return;
  if (reduced) {
    const fade = frames.filter((f) => 'opacity' in f).map((f) => ({ opacity: f.opacity, offset: f.offset }));
    if (fade.length < 2) return;
    el.animate(fade, { ...opts, duration: Math.min(220, opts.duration || 220) });
    return;
  }
  el.animate(frames, opts);
}

// ---------------------------------------------------------------------------------------------------------------- vitals
function Pip({ kind }) {
  return (
    <i className={`ew-pip-${kind}`} data-s="on" style={{ '--f': 1 }}>
      <b />
    </i>
  );
}

function Vitals({ game, snap, reduced }) {
  const root = useRef(null);
  const bar = useRef(null);
  const fill = useRef(null);
  const trail = useRef(null);
  const ghost = useRef(null);
  const flash = useRef(null);
  const numBox = useRef(null);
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
    const w = { fill: '', trail: '', ghost: '', flash: '', jolt: '', txt: '', mtxt: '', lvl: -1, heal: false, hp: -1 };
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
      const wasShown = h.shown;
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
      const fl = (h.flash * h.flash * 0.8).toFixed(2);
      if (fl !== w.flash && flash.current) flash.current.style.opacity = w.flash = fl;
      const jx = red.current ? 0 : joltOffset(h.jolt, t / 1000, 4);
      const jo = Math.abs(jx) < 0.05 ? '' : `translateX(${jx.toFixed(1)}px)`;
      if (jo !== w.jolt && bar.current) bar.current.style.transform = w.jolt = jo;
      const l = lowLevel(fr);
      if (l !== w.lvl && root.current) {
        w.lvl = l;
        root.current.dataset.low = String(l);
      }
      // the number: counts up with the heal sweep, drops at once on a blow (and flashes)
      const hpNow = h.healing ? Math.round(h.shown * (p.maxHp || 0)) : Math.ceil(Math.max(0, p.hp));
      const s = `${hpNow}`;
      if (s !== w.txt && num.current) {
        if (w.hp >= 0 && hpNow < w.hp && wasShown >= 0) {
          play(num.current, [{ transform: 'translateY(-0.14em) scale(1.22)', color: '#ff7a66' }, { transform: 'none', color: '#fbf4e6' }], { duration: 360, easing: 'cubic-bezier(.2,.8,.25,1)' }, red.current);
        }
        num.current.textContent = w.txt = s;
        w.hp = hpNow;
      }
      if (h.healing !== w.heal && root.current) root.current.classList.toggle('is-healing', (w.heal = h.healing));
      const m = `${Math.round(p.maxHp || 0)}`;
      if (m !== w.mtxt && max.current) max.current.textContent = w.mtxt = m;

      // cast gems: lit, the refilling one fills bottom-up, a refill pops, a cast cracks the spent one
      const g = Math.max(0, Math.floor(p.gems || 0));
      const box = gemsRef.current;
      if (box) {
        pipSet(box, chargePips(g, p.gemMax, p.gemT || 0));
        if (gemsHad >= 0 && g !== gemsHad) {
          if (g > gemsHad) for (let i = gemsHad; i < g; i++) play(box.children[i], [{ transform: 'scale(1.6)', filter: 'brightness(2.2)' }, { transform: 'scale(0.92)', offset: 0.55 }, { transform: 'none', filter: 'none' }], { duration: 380, easing: 'ease-out' }, red.current);
          else for (let i = g; i < gemsHad; i++) play(box.children[i], [{ transform: 'scale(1.25) rotate(8deg)', filter: 'brightness(2)' }, { transform: 'scale(0.8) rotate(-6deg)', offset: 0.4 }, { transform: 'none', filter: 'none' }], { duration: 300, easing: 'ease-out' }, red.current);
        }
        if (box.classList.contains('is-empty') !== (g < 1)) box.classList.toggle('is-empty', g < 1);
      }
      gemsHad = g;

      // dash charges: the clip refills together a moment after the last dash: the empty pips sweep full, then pop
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
        if (dashHad >= 0 && dc > dashHad) for (let i = dashHad; i < dc; i++) play(dbox.children[i], [{ transform: 'skewX(-24deg) scale(1.45)', filter: 'brightness(2)' }, { transform: 'skewX(-24deg)', filter: 'none' }], { duration: 300, easing: 'ease-out' }, red.current);
      }
      dashHad = dc;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  return (
    <div className="ew-vitals ew-anim" ref={root} data-low={lowLevel(f0)}>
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
          <span className="ew-hpbar-well">
            <span className="ew-hpbar-trail" ref={trail} />
            <span className="ew-hpbar-ghost" ref={ghost} />
            <span className="ew-hpbar-fill" ref={fill}>
              <span className="ew-hpbar-flash" ref={flash} />
            </span>
            {ticks.map((x) => (
              <span key={x} className="ew-hpbar-tick" style={{ left: `${x * 100}%` }} />
            ))}
          </span>
          <span className="ew-hpbar-frame" aria-hidden="true" />
        </div>
        <span className="ew-hpbar-num ew-num" ref={numBox}>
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

/** A currency: a gain swells the number gold while it counts up, bounces the icon and floats "+n" beside it; a spend dips it. */
const Currency = memo(function Currency({ id, value, reduced }) {
  const numRef = useRef(null);
  const iconRef = useRef(null);
  const prev = useRef(null);
  const [pop, setPop] = useState(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = value;
    const gain = currencyGain(p, value);
    const spend = p != null && Number(value) < Number(p) ? Math.round(Number(p) - Number(value)) : 0;
    if (!gain && !spend) return;
    setPop({ n: gain || spend, up: gain > 0, key: performance.now() });
    if (gain) {
      play(numRef.current, [{ transform: 'none' }, { transform: 'scale(1.38)', color: '#ffe39a', offset: 0.18 }, { transform: 'scale(1.3)', color: '#ffe39a', offset: 0.72 }, { transform: 'none' }], { duration: 1000, easing: 'ease-out' }, reduced);
      play(iconRef.current, [{ transform: 'none' }, { transform: 'translateY(-0.28em) rotate(-12deg) scale(1.22)', offset: 0.25 }, { transform: 'translateY(0.04em) rotate(4deg) scale(0.96)', offset: 0.55 }, { transform: 'none' }], { duration: 620, easing: 'ease-out' }, reduced);
    } else {
      play(numRef.current, [{ transform: 'translateY(0.12em)', color: '#ff9c84' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' }, reduced);
    }
  }, [value, reduced]);
  useCountUp(numRef, value, { from: value, reduced, fmt: fmtNum });
  return (
    <div className={`ew-cur is-${id}`}>
      {pop && (
        <span className={`ew-cur-gain ew-num ${pop.up ? '' : 'is-spend'}`} key={pop.key} onAnimationEnd={() => setPop(null)}>
          {pop.up ? '+' : '\u2212'}
          {fmtNum(pop.n)}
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

export function Currencies({ snap, reduced = false }) {
  const c = currencies(snap);
  return (
    <div className="ew-currencies ew-anim">
      {shownCurrencies(c)
        .slice()
        .reverse()
        .map((id) => (
          <Currency key={id} id={id} value={c[id]} reduced={reduced} />
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- room title
/** The realm / chamber name between painted gold ends, for a moment on room entry; then it fades. Nothing permanent. */
export const ROOM_TITLE_MS = 2800;
const roomTitleOf = (snap, key) => {
  const { title, sub } = realmLabel(snap);
  return { key, title, sub, deva: REALM_DEVA[key === 'hall' ? 'hall' : snap.realm] || '' };
};
function RoomTitle({ snap }) {
  const key = roomKey(snap);
  const [shown, setShown] = useState(() => (key ? roomTitleOf(snap, key) : null));
  useEffect(() => {
    if (!key) return undefined;
    setShown((s) => (s && s.key === key ? s : roomTitleOf(snap, key)));
    const t = setTimeout(() => setShown(null), ROOM_TITLE_MS);
    return () => clearTimeout(t);
    // only a new room re-shows it; the snapshot changes ten times a second
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!shown) return null;
  return (
    <div className="ew-roomtitle" key={shown.key} role="status" style={{ '--title-ms': `${ROOM_TITLE_MS}ms` }}>
      {shown.deva && (
        <span className="ew-roomtitle-deva" lang="sa">
          {shown.deva}
        </span>
      )}
      <span className="ew-roomtitle-row">
        <span className="ew-roomtitle-end is-l" aria-hidden="true" />
        <span className="ew-roomtitle-name">{shown.title}</span>
        <span className="ew-roomtitle-end is-r" aria-hidden="true" />
      </span>
      <span className="ew-roomtitle-rule" aria-hidden="true" />
      {shown.sub && <span className="ew-roomtitle-sub">{shown.sub}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- blessings
function Diamond({ b, slot, col, row, fresh, up, fxKey = 0 }) {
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
        {fresh && <span className="ew-bd-flash" aria-hidden="true" />}
      </span>
      {fresh && <span className="ew-bd-burst" key={`b${fxKey}`} aria-hidden="true" />}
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
const Tray = memo(
  function Tray({ list }) {
    const prev = useRef(null);
    const prevMore = useRef(0);
    const [fx, setFx] = useState(EMPTY_FX);
    const lay = trayLayout(list, TRAY_PASSIVES);
    const sig = traySig(list);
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
    const k = (b) => (b && (fx.fresh.has(b.id) || fx.up.has(b.id)) ? fx.n : 0);
    return (
      <ul className="ew-tray" aria-label="Blessings" style={{ '--rows': Math.max(4, lay.passives.length + (lay.more ? 1 : 0) + 0.5) }}>
        {lay.slots.map((s, i) => (
          <Diamond key={s.slot} slot={s.slot} b={s.b} col={0} row={i} fresh={!!s.b && fx.fresh.has(s.b.id)} up={!!s.b && fx.up.has(s.b.id)} fxKey={k(s.b)} />
        ))}
        {lay.passives.map((b, j) => (
          <Diamond key={b.id} b={b} col={1} row={j + 0.5} fresh={fx.fresh.has(b.id)} up={fx.up.has(b.id)} fxKey={k(b)} />
        ))}
        {lay.more > 0 && (
          <li className={`ew-bd is-more is-passive ${fx.more ? 'is-up' : ''}`} style={{ '--c': 1, '--r': lay.passives.length + 0.5 }} aria-label={`${lay.more} more blessings`}>
            <span className="ew-bd-body" key={fx.more ? fx.n : 0}>
              <span className="ew-bd-frame" aria-hidden="true" />
              <span className="ew-bd-more ew-num">+{lay.more}</span>
            </span>
          </li>
        )}
      </ul>
    );
  },
  (a, b) => traySig(a.list) === traySig(b.list),
);

// ---------------------------------------------------------------------------------------------------------------- boss
function BossBar({ game, boss }) {
  const fill = useRef(null);
  const trail = useRef(null);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let tr = -1;
    let hold = 0;
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const e = game.ctx.sim?.state?.enemies?.find((x) => x.boss && x.alive);
      if (!e) return;
      const fr = hpFrac(e.hp, e.maxHp);
      ({ trail: tr, hold } = stepTrail(tr, hold, fr, dt));
      fill.current?.style.setProperty('--f', fr.toFixed(4));
      trail.current?.style.setProperty('--f', tr.toFixed(4));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  const phases = Math.max(1, Math.min(4, Number(boss.phases) || 3));
  return (
    <div
      className="ew-boss ew-anim"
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
  const { p, leaving } = useLingerPrompt(prompt, 220);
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
      {!snap.boss && !snap.menu && <RoomTitle snap={snap} />}
      <Tray list={snap.blessings} />
      <div className="ew-hud-br">
        <Currencies snap={snap} reduced={reduced} />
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
