// The in-game HUD (UI agent). It stays out of the way: about 6 % of the screen, all of it painted bitmap art, nothing framed.
//   bottom left   a thin painted health bar (a damage trail chips away behind the fill), "77 / 100" beside it, the divine-cast
//                 counter, and the death-defiance lotus buds above the bar when the run grants any
//   left edge     the held blessings: a narrow column of small diamond frames at mid-height (the frame's metal is the rarity) with
//                 tiny level tags; the names and texts live in the pause screen
//   bottom right  the currencies, tiny: number + icon, a soft pop and "+N" on a gain
//   top centre    the room's painted title for two seconds on entry (no permanent plate); a boss bar in boss fights
//   bottom centre a quiet interaction prompt; in the first chamber only (or with control hints on) a strip of key hints
// React renders from the ~10 Hz snapshot; health and the cast counter are written straight to the DOM by a requestAnimationFrame
// loop reading game.ctx.sim.state.player (60 fps, no React work per frame). The HUD hides during cinematics and the last-kill moment.
import { memo, useEffect, useReducer, useRef, useState } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { blessingElement, clamp01, currencies, fmtNum, hpFrac, realmLabel } from './format.js';
import { REALM_DEVA, rarityInfo } from './art.js';
import { ArtIcon } from './kit/Kit.jsx';
import { blessingIconUrl, iconUrl } from './kit/icons.js';
import { useCountUp } from './kit/motion.js';
import {
  HUD_SHOWN,
  SLOT_ORDER,
  currencyGain,
  defianceOf,
  hudHidden,
  lowLevel,
  reduceHudVisibility,
  roomKey,
  showKeyHints,
  shownCurrencies,
  stepTrail,
} from './hud.js';
import './hud.css';

const ACTION_LABEL = { strike: 'Strike', special: 'Special', cast: 'Cast', dash: 'Dash' };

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

// ---------------------------------------------------------------------------------------------------------------- vitals
function Vitals({ game, snap }) {
  const root = useRef(null);
  const fill = useRef(null);
  const trail = useRef(null);
  const num = useRef(null);
  const max = useRef(null);
  const cast = useRef(null);
  const f0 = hpFrac(snap.hp, snap.maxHp);
  const gemMax = Math.max(0, Math.round(snap.gemMax || 0));
  const gems = Math.max(0, Math.min(gemMax, Math.floor(snap.gems || 0)));
  const def = defianceOf(snap);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let shown = -1;
    let tr = -1;
    let hold = 0;
    let txt = '';
    let mtxt = '';
    let ctxt = '';
    let lvl = -1;
    let trW = '';
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const p = game.ctx.sim?.state?.player;
      if (!p) return;
      const fr = hpFrac(p.hp, p.maxHp);
      ({ trail: tr, hold } = stepTrail(tr, hold, fr, dt));
      if (Math.abs(fr - shown) > 0.0005) {
        shown = fr;
        fill.current?.style.setProperty('--f', fr.toFixed(4));
      }
      const tw = tr.toFixed(4);
      if (tw !== trW) trail.current?.style.setProperty('--f', (trW = tw));
      const l = lowLevel(fr);
      if (l !== lvl && root.current) {
        lvl = l;
        root.current.dataset.low = String(l);
      }
      const s = `${Math.ceil(Math.max(0, p.hp))}`;
      if (s !== txt && num.current) num.current.textContent = txt = s;
      const m = `${Math.round(p.maxHp || 0)}`;
      if (m !== mtxt && max.current) max.current.textContent = mtxt = m;
      const g = Math.max(0, Math.floor(p.gems || 0));
      const c = `${g}`;
      if (c !== ctxt && cast.current) {
        ctxt = c;
        const b = cast.current.querySelector('b');
        if (b) b.textContent = c;
        cast.current.classList.toggle('is-empty', g < 1);
      }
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
          role="meter"
          aria-label="Health"
          aria-valuemin={0}
          aria-valuemax={Math.round(snap.maxHp || 0)}
          aria-valuenow={Math.ceil(snap.hp || 0)}
        >
          <span className="ew-hpbar-well">
            <span className="ew-hpbar-trail" ref={trail} style={{ '--f': f0 }} />
            <span className="ew-hpbar-fill" ref={fill} style={{ '--f': f0 }} />
          </span>
          <span className="ew-hpbar-frame" aria-hidden="true" />
        </div>
        <span className="ew-hpbar-num ew-num">
          <b ref={num}>{Math.ceil(snap.hp || 0)}</b>
          <span className="ew-hpbar-max">
            {' / '}
            <span ref={max}>{Math.round(snap.maxHp || 0)}</span>
          </span>
        </span>
        {gemMax > 0 && (
          <span
            className={`ew-cast ew-num ${gems < 1 ? 'is-empty' : ''}`}
            ref={cast}
            role="img"
            aria-label={`${gems} of ${gemMax} gem charges`}
          >
            <span className="ew-cast-gem" aria-hidden="true">
              <i />
            </span>
            <span className="ew-cast-n">
              <b>{gems}</b>
              <span className="ew-cast-max">/{gemMax}</span>
            </span>
          </span>
        )}
      </div>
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

const Currency = memo(function Currency({ id, value, reduced }) {
  const numRef = useRef(null);
  const prev = useRef(null);
  const [pop, setPop] = useState(null);
  useEffect(() => {
    const g = currencyGain(prev.current, value);
    prev.current = value;
    if (g > 0) setPop({ n: g, key: performance.now() });
  }, [value]);
  useCountUp(numRef, value, { from: value, reduced, fmt: fmtNum });
  return (
    <div className={`ew-cur is-${id} ${pop ? 'is-pop' : ''}`}>
      {pop && (
        <span className="ew-cur-gain ew-num" key={pop.key} onAnimationEnd={() => setPop(null)}>
          +{fmtNum(pop.n)}
        </span>
      )}
      <span className="ew-cur-n ew-num" ref={numRef}>
        {fmtNum(value)}
      </span>
      <span className="ew-cur-icon">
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
/** The realm / chamber name, painted, for a moment on room entry; then it fades. Nothing permanent. */
export const ROOM_TITLE_MS = 2600;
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
    <div className="ew-roomtitle" key={shown.key} role="status">
      {shown.deva && (
        <span className="ew-roomtitle-deva" lang="sa">
          {shown.deva}
        </span>
      )}
      <span className="ew-roomtitle-name">{shown.title}</span>
      <span className="ew-roomtitle-rule" aria-hidden="true" />
      {shown.sub && <span className="ew-roomtitle-sub">{shown.sub}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- blessings
function Blessings({ list }) {
  if (!Array.isArray(list) || !list.length) return null;
  return (
    <ul className="ew-blessings" aria-label="Blessings">
      {list.slice(0, 16).map((b, i) => {
        const rar = rarityInfo(b.rarity).id;
        return (
          <li
            key={b.id || i}
            className={`ew-bless is-${rar}`}
            style={{ '--i': i }}
            aria-label={`${b.name || 'Blessing'}${b.level > 1 ? `, level ${b.level}` : ''}`}
          >
            <span className="ew-bless-icon">
              <ArtIcon url={blessingIconUrl(b)} fallback={<Icon name={castIcon(blessingElement(b))} size="70%" />} />
            </span>
            <span className="ew-bless-frame" aria-hidden="true" />
            {b.level > 1 && <span className="ew-bless-lv ew-num">Lv.{b.level}</span>}
          </li>
        );
      })}
    </ul>
  );
}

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
  const f0 = hpFrac(boss.hp, boss.maxHp);
  return (
    <div
      className="ew-boss ew-anim"
      role="meter"
      aria-label={`${boss.name} health`}
      aria-valuenow={Math.ceil(boss.hp || 0)}
      aria-valuemax={Math.round(boss.maxHp || 0)}
    >
      <span className="ew-boss-name">{String(boss.name || boss.kind || 'Foe')}</span>
      <span className="ew-hpbar is-boss">
        <span className="ew-hpbar-well">
          <span className="ew-hpbar-trail" ref={trail} style={{ '--f': f0 }} />
          <span className="ew-hpbar-fill" ref={fill} style={{ '--f': f0 }} />
        </span>
        <span className="ew-hpbar-frame" aria-hidden="true" />
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- prompt
export function Prompt({ game, prompt, device, raised = false }) {
  if (!prompt || !prompt.text) return null;
  if (device === 'touch') {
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
        <Icon name="hand" size="1.2em" />
        <span>{prompt.text}</span>
      </button>
    );
  }
  return (
    <div className={`ew-prompt ew-anim ${raised ? 'is-raised' : ''}`} role="status" key={prompt.id || prompt.text}>
      <Glyph action="interact" device={device} keyLabel={prompt.key || 'E'} />
      <span className="ew-prompt-text">{prompt.text}</span>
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
      <Blessings list={snap.blessings} />
      <div className="ew-hud-br">
        <Currencies snap={snap} reduced={reduced} />
      </div>
      {snap.boss && snap.boss.maxHp > 0 && <BossBar game={game} boss={snap.boss} />}
      <div className="ew-hud-bl">
        <Vitals game={game} snap={snap} />
      </div>
      {keyHints && !snap.menu && <KeyHints device={device} />}
      {!touch && !snap.menu && <Prompt game={game} prompt={snap.prompt} device={device} raised={keyHints} />}
    </div>
  );
}
