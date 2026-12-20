// The in-game HUD (UI agent). Minimal footprint, maximum clarity:
//   bottom left   the prince's medallion, the health bar (numbers, a damage trail that chips away, segment ticks, a low-health pulse),
//                 the divine-cast gem charges and death-defiance lotuses
//   bottom right  the four ability slots (painted slot icons in gold rings, key glyph plates, cooldown sweeps, a ready ring, the
//                 blessing that fills each slot as a small badge)
//   top left      the realm / chamber plate and the held blessings as a column of rarity-framed icons
//   top right     Punya, gold and Ashtadhatu with painted icons; a gain counts up and pops a "+N"
//   top centre    a boss bar (when the snapshot has one);   lower centre  the interaction prompt plate
// React renders from the ~10 Hz snapshot; health, gems and cooldowns are written straight to the DOM by requestAnimationFrame loops
// reading game.ctx.sim.state.player (60 fps, no React work per frame). The HUD hides during cinematics and the last-kill moment.
import { memo, useEffect, useReducer, useRef, useState } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { blessingElement, castElement, clamp01, currencies, fmtNum, hpFrac, realmLabel } from './format.js';
import { ELEMENTS, giverInfo, rarityInfo } from './art.js';
import { ArtIcon, IconFrame, Pips } from './kit/Kit.jsx';
import { Corner, Lotus, Rosette } from './kit/Ornaments.jsx';
import { blessingIconUrl, iconUrl } from './kit/icons.js';
import { useCountUp } from './kit/motion.js';
import {
  HUD_SHOWN,
  SLOT_ORDER,
  currencyGain,
  defianceOf,
  healthTicks,
  hudHidden,
  lowLevel,
  reduceHudVisibility,
  slotBlessing,
  stepTrail,
} from './hud.js';
import './hud.css';

const ABILITIES = {
  strike: { label: 'Strike', glyph: 'sword' },
  special: { label: 'Special', glyph: 'special' },
  cast: { label: 'Divine cast', glyph: null },
  dash: { label: 'Dash', glyph: 'dash' },
};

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
  const gemsRef = useRef(null);
  const f0 = hpFrac(snap.hp, snap.maxHp);
  const ticks = healthTicks(snap.maxHp);
  const fills = gemFills(snap.gems, snap.gemMax, snap.gemT);
  const def = defianceOf(snap);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let shown = -1;
    let tr = -1;
    let hold = 0;
    let txt = '';
    let gemKey = '';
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
      const gf = gemFills(p.gems, p.gemMax, p.gemT);
      const key = gf.map((v) => v.toFixed(2)).join();
      if (key !== gemKey && gemsRef.current) {
        const els = gemsRef.current.children;
        if (els.length !== gf.length) return; // the snapshot re-renders the count
        gemKey = key;
        gf.forEach((v, i) => {
          els[i].style.setProperty('--g', v.toFixed(3));
          els[i].classList.toggle('is-full', v >= 1);
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  return (
    <div className="ew-vitals ew-anim" ref={root} data-low={lowLevel(f0)}>
      <div className="ew-medal" aria-hidden="true">
        <Rosette className="ew-medal-rosette" />
        <span className="ew-medal-ring" />
        <span className="ew-medal-face">
          <img src="/art/eternal-wars/ui/medal-prince.webp" alt="" draggable="false" />
        </span>
      </div>
      <div className="ew-vitals-main">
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
            {ticks.map((x) => (
              <span key={x} className="ew-hpbar-tick" style={{ left: `${x * 100}%` }} />
            ))}
          </span>
          <span className="ew-hpbar-num ew-num">
            <b ref={num}>{Math.ceil(snap.hp || 0)}</b>
            <span className="ew-hpbar-max">
              {' / '}
              {Math.round(snap.maxHp || 0)}
            </span>
          </span>
        </div>
        <div className="ew-vitals-sub">
          <div className="ew-gems" ref={gemsRef} aria-label={`${Math.floor(snap.gems || 0)} of ${fills.length} gem charges`}>
            {fills.map((v, i) => (
              <span key={i} className={`ew-gem ${v >= 1 ? 'is-full' : ''}`} style={{ '--g': v }} />
            ))}
          </div>
          {def && (
            <Pips n={def.max} on={def.left} kind="lotus" className="ew-defiance" label={`${def.left} of ${def.max} death defiance`} />
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- abilities
function SlotIcon({ id, element }) {
  const fallback = <Icon name={id === 'cast' ? castIcon(element) : ABILITIES[id].glyph} size="62%" />;
  return <ArtIcon url={iconUrl('slots', id)} fallback={fallback} />;
}

function Abilities({ game, snap, device }) {
  const rootRef = useRef(null);
  const element = castElement(snap);
  const gems = Math.floor(snap.gems || 0);
  useEffect(() => {
    let raf = 0;
    const last = {};
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const p = game.ctx.sim?.state?.player;
      const box = rootRef.current;
      if (!p || !box) return;
      for (const el of box.children) {
        const id = el.dataset.ability;
        if (!id) continue;
        const cd = cooldownOf(p, id);
        const active = p.action === id || (id === 'special' && p.charge > 0);
        const charge = id === 'special' ? clamp01(p.charge || 0) : 0;
        const key = `${cd.toFixed(3)}|${active}|${charge.toFixed(3)}`;
        if (last[id] === key) continue;
        last[id] = key;
        el.style.setProperty('--cd', cd.toFixed(3));
        el.style.setProperty('--charge', charge.toFixed(3));
        el.classList.toggle('is-active', active);
        const cooling = cd > 0.001;
        if (!cooling && el.classList.contains('is-cooling')) {
          el.classList.remove('is-ready');
          void el.offsetWidth; // restart the ready ring
          el.classList.add('is-ready');
        }
        el.classList.toggle('is-cooling', cooling);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return (
    <div className="ew-abilities ew-anim" ref={rootRef}>
      {SLOT_ORDER.map((id) => {
        const b = slotBlessing(snap.blessings, id);
        return (
          <div
            key={id}
            className={`ew-slot is-${id} ${id === 'cast' && gems < 1 ? 'is-empty' : ''}`}
            data-ability={id}
            title={ABILITIES[id].label}
            style={{
              '--el': id === 'cast' && element ? ELEMENTS[element]?.color : undefined,
            }}
          >
            <span className="ew-slot-ring" aria-hidden="true" />
            <span className="ew-slot-disc">
              <SlotIcon id={id} element={element} />
              <span className="ew-slot-cd" />
            </span>
            <span className="ew-slot-flash" aria-hidden="true" />
            {b && (
              <IconFrame rarity={b.rarity || 'common'} className="ew-slot-badge">
                <ArtIcon url={blessingIconUrl(b)} fallback={<Icon name={castIcon(blessingElement(b))} size="70%" />} />
              </IconFrame>
            )}
            {id === 'cast' && <span className="ew-slot-count ew-num">{gems}</span>}
            <Glyph action={id} device={device} className="ew-slot-key" />
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- currencies
const CURRENCY_FALLBACK = {
  punya: 'lotus',
  gold: 'coin',
  ashtadhatu: 'ashtadhatu',
};

const Currency = memo(function Currency({ id, value, label, reduced }) {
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
    <div className={`ew-cur is-${id} ${pop ? 'is-pop' : ''}`} title={label}>
      <span className="ew-cur-icon">
        <ArtIcon url={iconUrl('currency', id)} fallback={<Icon name={CURRENCY_FALLBACK[id]} size="100%" />} />
      </span>
      <span className="ew-cur-n ew-num" ref={numRef}>
        {fmtNum(value)}
      </span>
      {pop && (
        <span className="ew-cur-gain ew-num ew-anim" key={pop.key} onAnimationEnd={() => setPop(null)}>
          +{fmtNum(pop.n)}
        </span>
      )}
      <span className="ew-sr">{label}</span>
    </div>
  );
});

export function Currencies({ snap, reduced = false }) {
  const c = currencies(snap);
  return (
    <div className="ew-currencies ew-anim">
      <Currency id="punya" value={c.punya} label="Punya" reduced={reduced} />
      <Currency id="gold" value={c.gold} label="Gold" reduced={reduced} />
      <Currency id="ashtadhatu" value={c.ashtadhatu} label="Ashtadhatu" reduced={reduced} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- realm + blessings
export const DEVANAGARI = Object.freeze({
  paataala: 'पाताल',
  mahatala: 'महातल',
  svarga: 'स्वर्ग',
  hall: 'यमलोक',
});

function RealmPlate({ snap }) {
  const { title, sub } = realmLabel(snap);
  const realm = !snap.realm || snap.phase === 'hall' ? 'hall' : snap.realm;
  return (
    <div className="ew-realm ew-anim">
      <Corner className="ew-realm-corner" bud={false} />
      <span className="ew-realm-deva" lang="sa">
        {DEVANAGARI[realm] || ''}
      </span>
      <span className="ew-realm-title">{title}</span>
      {sub && (
        <span className="ew-realm-sub">
          <i className="ew-realm-dot" aria-hidden="true" />
          {sub}
        </span>
      )}
    </div>
  );
}

function Blessings({ list }) {
  if (!Array.isArray(list) || !list.length) return null;
  return (
    <ul className="ew-blessings" aria-label="Blessings">
      {list.slice(0, 12).map((b, i) => {
        const el = blessingElement(b);
        const giver = giverInfo(b.giver);
        const rar = rarityInfo(b.rarity).id;
        return (
          <li
            key={b.id || i}
            className={`ew-bless is-${giver.side} ew-anim`}
            style={{ '--i': i }}
            title={`${b.name || 'Blessing'}${b.level > 1 ? ` (level ${b.level})` : ''} - ${giver.name}`}
          >
            <IconFrame rarity={rar}>
              <ArtIcon url={blessingIconUrl(b)} fallback={<Icon name={castIcon(el)} size="70%" />} />
            </IconFrame>
            {b.level > 1 && <span className="ew-bless-lv ew-num">{b.level}</span>}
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
  const phases = Math.max(1, Math.min(4, Number(boss.phases) || 3));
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
          {Array.from({ length: phases - 1 }, (_, i) => (
            <span key={i} className="ew-hpbar-tick is-phase" style={{ left: `${((i + 1) / phases) * 100}%` }} />
          ))}
        </span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- prompt
export function Prompt({ game, prompt, device }) {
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
        <Icon name="hand" size="1.3em" />
        <span>{prompt.text}</span>
      </button>
    );
  }
  return (
    <div className="ew-prompt ew-anim" role="status" key={prompt.id || prompt.text}>
      <Lotus className="ew-prompt-fin is-l" />
      <Glyph action="interact" device={device} keyLabel={prompt.key || 'E'} />
      <span className="ew-prompt-text">{prompt.text}</span>
      <Lotus className="ew-prompt-fin is-r" />
    </div>
  );
}

export default function Hud({ game, snap, device, touch, reduced = false }) {
  const vis = useHudVisibility(game);
  const hidden = hudHidden(vis, snap);
  return (
    <div className={`ew-hud ${touch ? 'is-touch' : ''} ${hidden ? 'is-hidden' : ''}`} aria-hidden={hidden || undefined}>
      <div className="ew-hud-tl">
        <RealmPlate snap={snap} />
        <Blessings list={snap.blessings} />
      </div>
      <div className="ew-hud-tr">
        <Currencies snap={snap} reduced={reduced} />
      </div>
      {snap.boss && snap.boss.maxHp > 0 && <BossBar game={game} boss={snap.boss} />}
      <div className="ew-hud-bl">
        <Vitals game={game} snap={snap} />
      </div>
      {!touch && (
        <div className="ew-hud-br">
          <Abilities game={game} snap={snap} device={device} />
        </div>
      )}
      {!touch && !snap.menu && <Prompt game={game} prompt={snap.prompt} device={device} />}
    </div>
  );
}
