// The in-game HUD (UI agent), laid out like concept 07: the red brush-stroke health bar with three gem charges under it at bottom left,
// four round ability icons beside it, Punya / gold / Ashtadhatu at top right, the realm + chamber and the held blessings at top left,
// and the "Press E" prompt pill. React renders it from the ~10 Hz snapshot; the health, gem and cooldown fills are written straight to
// the DOM by one requestAnimationFrame loop reading game.ctx.sim.state.player (smooth at 60 fps, no React work per frame).
import { memo, useEffect, useRef } from 'react';
import { HEALTH_STROKE, useSvgId } from './Brush.jsx';
import { Icon, castIcon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { blessingElement, castElement, clamp01, currencies, fmtNum, hpFrac, realmLabel } from './format.js';
import { ELEMENTS, giverInfo, rarityInfo } from './art.js';
import './hud.css';

const ABILITIES = [
  { id: 'strike', icon: 'sword', label: 'Strike' },
  { id: 'cast', icon: null, label: 'Divine cast' },
  { id: 'dash', icon: 'dash', label: 'Dash' },
  { id: 'special', icon: 'special', label: 'Special' },
];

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

function HealthBar({ game, snap }) {
  const id = useSvgId('ewhp');
  const fill = useRef(null);
  const trail = useRef(null);
  const text = useRef(null);
  const gemsRef = useRef(null);
  const root = useRef(null);
  const f0 = hpFrac(snap.hp, snap.maxHp);
  const w = (fr) => (fr > 0 ? 6 + fr * 394 : 0);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let shown = -1;
    let tr = -1;
    let hold = 0;
    let txt = '';
    let gemKey = '';
    let trailW = '';
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const p = game.ctx.sim?.state?.player;
      if (!p) return;
      const fr = hpFrac(p.hp, p.maxHp);
      if (tr < 0) tr = fr;
      if (fr >= tr) {
        tr = fr; // a heal: the trail jumps with it
        hold = 0;
      } else if ((hold += dt) > 0.35) tr = Math.max(fr, tr - dt * 0.6);
      if (Math.abs(fr - shown) > 0.0005) {
        shown = fr;
        fill.current?.setAttribute('width', String(w(fr)));
        root.current?.classList.toggle('is-low', fr > 0 && fr < 0.3);
      }
      const tw = w(tr).toFixed(1);
      if (tw !== trailW) trail.current?.setAttribute('width', (trailW = tw));
      const s = `${Math.ceil(Math.max(0, p.hp))} / ${Math.round(p.maxHp || 0)}`;
      if (s !== txt && text.current) text.current.textContent = txt = s;
      const fills = gemFills(p.gems, p.gemMax, p.gemT);
      const key = fills.map((v) => v.toFixed(2)).join();
      if (key !== gemKey && gemsRef.current) {
        gemKey = key;
        const els = gemsRef.current.children;
        if (els.length !== fills.length) return; // the snapshot re-renders the count
        fills.forEach((v, i) => {
          els[i].style.setProperty('--g', v.toFixed(3));
          els[i].classList.toggle('is-full', v >= 1);
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  const fills = gemFills(snap.gems, snap.gemMax, snap.gemT);
  return (
    <div className={`ew-health ${f0 > 0 && f0 < 0.3 ? 'is-low' : ''}`} ref={root}>
      <svg className="ew-health-bar" viewBox="0 0 400 44" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={id}>
            <path d={HEALTH_STROKE} />
          </clipPath>
        </defs>
        <path d={HEALTH_STROKE} fill="#14101f" transform="translate(2 3)" />
        <path d={HEALTH_STROKE} fill="#2a1a2e" />
        <g clipPath={`url(#${id})`}>
          <rect ref={trail} x="0" y="0" height="44" width={w(f0)} fill="#ffce94" opacity=".8" />
          <rect ref={fill} className="ew-health-fill" x="0" y="0" height="44" width={w(f0)} />
          <path d="M14 15C80 11 200 12 370 12" stroke="#ff9aa6" strokeWidth="3" strokeLinecap="round" opacity=".55" fill="none" />
        </g>
      </svg>
      <svg className="ew-health-cap" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle cx="24" cy="24" r="20" fill="#1a1030" />
        <circle cx="24" cy="24" r="17" fill="#c99540" stroke="#ffe998" strokeWidth="2" />
        <path d="M24 12c4 4 4.6 9 0 15-4.6-6-4-11 0-15Z M24 27c-5-.5-9-3.5-10-8 4.5-.3 8.5 2.4 10 8Z M24 27c5-.5 9-3.5 10-8-4.5-.3-8.5 2.4-10 8Z" fill="#8a2c3a" />
        <path d="M15 33h18" stroke="#8a2c3a" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <span className="ew-health-num" ref={text} aria-label="Health">
        {Math.ceil(snap.hp || 0)} / {Math.round(snap.maxHp || 0)}
      </span>
      <div className="ew-gems" ref={gemsRef} aria-label={`${Math.floor(snap.gems || 0)} of ${fills.length} gem charges`}>
        {fills.map((v, i) => (
          <span key={i} className={`ew-gem ${v >= 1 ? 'is-full' : ''}`} style={{ '--g': v }} />
        ))}
      </div>
    </div>
  );
}

function Abilities({ game, snap, device }) {
  const rootRef = useRef(null);
  const element = castElement(snap);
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
        const cd = cooldownOf(p, id);
        const active = p.action === id || (id === 'special' && p.charge > 0);
        const charge = id === 'special' ? clamp01(p.charge || 0) : 0;
        const key = `${cd.toFixed(3)}|${active}|${charge.toFixed(3)}`;
        if (last[id] === key) continue;
        last[id] = key;
        el.style.setProperty('--cd', cd.toFixed(3));
        el.style.setProperty('--charge', charge.toFixed(3));
        el.classList.toggle('is-active', active);
        el.classList.toggle('is-cooling', cd > 0.001);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return (
    <div className="ew-abilities" ref={rootRef}>
      {ABILITIES.map((a) => (
        <div key={a.id} className={`ew-ability is-${a.id}`} data-ability={a.id} title={a.label} style={{ '--el': a.id === 'cast' && element ? ELEMENTS[element]?.color : undefined }}>
          <span className="ew-ability-disc">
            <Icon name={a.icon || castIcon(element)} size="62%" />
          </span>
          <Glyph action={a.id} device={device} className="ew-ability-key" />
        </div>
      ))}
    </div>
  );
}

const Currency = memo(function Currency({ icon, value, label }) {
  return (
    <div className={`ew-cur is-${icon}`} title={label}>
      <Icon name={icon} size="1.5em" />
      <span className="ew-cur-n" key={value}>
        {fmtNum(value)}
      </span>
      <span className="ew-sr">{label}</span>
    </div>
  );
});

export function Currencies({ snap }) {
  const c = currencies(snap);
  return (
    <div className="ew-currencies">
      <Currency icon="lotus" value={c.punya} label="Punya" />
      <Currency icon="coin" value={c.gold} label="Gold" />
      <Currency icon="ashtadhatu" value={c.ashtadhatu} label="Ashtadhatu" />
    </div>
  );
}

function RealmLabel({ snap }) {
  const { title, sub } = realmLabel(snap);
  return (
    <div className="ew-realm">
      <span className="ew-realm-title">{title}</span>
      {sub && <span className="ew-realm-sub">{sub}</span>}
    </div>
  );
}

function Blessings({ list }) {
  if (!Array.isArray(list) || !list.length) return null;
  return (
    <ul className="ew-blessings" aria-label="Blessings">
      {list.slice(0, 10).map((b, i) => {
        const el = blessingElement(b);
        const giver = giverInfo(b.giver);
        return (
          <li
            key={b.id || i}
            className={`ew-bless is-${giver.side}`}
            style={{ '--el': ELEMENTS[el]?.color, '--rar': rarityInfo(b.rarity).color }}
            title={`${b.name || 'Blessing'}${b.level > 1 ? ` (level ${b.level})` : ''} - ${giver.name}`}
          >
            <Icon name={castIcon(el)} size="70%" />
            {b.level > 1 && <span className="ew-bless-lv">{b.level}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function Prompt({ game, prompt, device }) {
  if (!prompt || !prompt.text) return null;
  if (device === 'touch') {
    const input = game.ctx.input;
    return (
      <button
        type="button"
        className="ew-prompt is-touch"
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
    <div className="ew-prompt" role="status">
      <Glyph action="interact" device={device} keyLabel={prompt.key || 'E'} />
      <span>{prompt.text}</span>
    </div>
  );
}

export default function Hud({ game, snap, device, touch }) {
  return (
    <div className={`ew-hud ${touch ? 'is-touch' : ''}`}>
      <div className="ew-hud-tl">
        <RealmLabel snap={snap} />
        <Blessings list={snap.blessings} />
      </div>
      <div className="ew-hud-tr">
        <Currencies snap={snap} />
      </div>
      <div className="ew-hud-bl">
        <HealthBar game={game} snap={snap} />
        {!touch && <Abilities game={game} snap={snap} device={device} />}
      </div>
      {!touch && !snap.menu && <Prompt game={game} prompt={snap.prompt} device={device} />}
    </div>
  );
}
