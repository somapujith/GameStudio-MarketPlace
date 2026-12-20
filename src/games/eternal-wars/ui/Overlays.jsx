// Overlays (UI agent): toasts, the big banners and the hurt edge.
//   toasts   `toast {text, tone, ms}` (any part) as small lines of text with an ink edge at the top; a currency or lotus toast gets its
//            painted icon; a new blessing (`run:blessing`), a Soma level (`run:soma`) and a forge ember (`run:ember`) come on the
//            painted plate with the icon in its rarity diamond, the name and who gave it
//   banners  `run:cleared {punya, gold}` "Chamber Cleared" with what the chamber paid; `kill {boss: true}` "<Boss> Vanquished";
//            `death-defiance` / `player-revive` "Death Defied"; `run:victory` "Victory". Between painted gold ends, over a dark band
//            that opens from the centre, in the upper third; one at a time (hud.js bannerPush)
//   hurt     `player-hurt {amount, hp}`: a crimson painted edge that fades (no blur, no glow)
import { useEffect, useRef, useState } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { blessingElement, fmtNum } from './format.js';
import { giverInfo, rarityInfo } from './art.js';
import { ArtIcon, Divider, IconFrame } from './kit/Kit.jsx';
import { blessingIconUrl, iconUrl } from './kit/icons.js';
import { uiSound } from './kit/sound.js';
import { BANNERS, bannerPush, bannerTick, bossTitle } from './hud.js';
import { installHudDebug } from './hudDebug.js';
import './overlays.css';

let toastId = 0;

/** The painted icon a toast's text calls for: a currency, the lotus (healing) or none. Pure. */
export function toastIcon(text) {
  const t = String(text || '');
  if (/ashtadhatu/i.test(t)) return iconUrl('currency', 'ashtadhatu');
  if (/punya/i.test(t)) return iconUrl('currency', 'punya');
  if (/\bgold\b/i.test(t)) return iconUrl('currency', 'gold');
  if (/lotus|heal/i.test(t)) return iconUrl('misc', 'lotus');
  return null;
}

/** A toast for a run event, or null. Pure. */
export function blessingToast(type, d) {
  const b = d?.blessing || d?.ember;
  if (!b) return null;
  if (type === 'run:soma') return { text: `${b.name} grows stronger`, sub: `Level ${b.level || 2}`, tone: 'gold', blessing: b };
  if (type === 'run:ember')
    return { text: b.name, sub: 'A forge ember from Mayasura', tone: 'gold', blessing: { ...b, kind: 'ember', side: 'forge' } };
  const g = giverInfo(b.giver);
  return {
    text: b.name || 'A blessing',
    sub: d?.replaced ? `Blessing of ${g.name} · replaces ${d.replaced}` : `Blessing of ${g.name}`,
    tone: 'gold',
    blessing: b,
  };
}

function ToastIcon({ t }) {
  if (t.blessing) {
    return (
      <IconFrame rarity={rarityInfo(t.blessing.rarity).id} className="ew-toast-iframe">
        <ArtIcon url={blessingIconUrl(t.blessing)} fallback={<Icon name={castIcon(blessingElement(t.blessing))} size="62%" />} />
      </IconFrame>
    );
  }
  const url = toastIcon(t.text);
  return url ? (
    <span className="ew-toast-icon">
      <ArtIcon url={url} />
    </span>
  ) : null;
}

export function Toasts({ game }) {
  const [list, setList] = useState([]);
  useEffect(() => installHudDebug(game), [game]); // (the toasts are always mounted: the HUD's debug hooks live here)
  useEffect(() => {
    const ctx = game.ctx;
    const timers = new Set();
    const later = (fn, ms) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    const add = (t, ms = 2600) => {
      const id = ++toastId;
      const life = Math.max(1200, Math.min(8000, Number(ms) || 2600));
      setList((l) => [...l.slice(-2), { ...t, id, leaving: false }]);
      later(() => setList((l) => l.map((x) => (x.id === id ? { ...x, leaving: true } : x))), life);
      later(() => setList((l) => l.filter((x) => x.id !== id)), life + 320);
    };
    const offs = [
      ctx.on('toast', (d) => add({ text: String(d?.text ?? ''), tone: d?.tone || 'info' }, d?.ms)),
      ...['run:blessing', 'run:soma', 'run:ember'].map((type) =>
        ctx.on(type, (d) => {
          const t = blessingToast(type, d);
          if (t) add(t, 3000);
        }),
      ),
    ];
    return () => {
      for (const off of offs) off?.();
      for (const t of timers) clearTimeout(t);
    };
  }, [game]);
  if (!list.length) return null;
  return (
    <div className="ew-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`ew-toast is-${t.tone} ${t.leaving ? 'is-leaving' : ''} ${t.blessing ? 'is-blessing' : ''} ew-anim`}>
          <ToastIcon t={t} />
          <span className="ew-toast-text">
            {t.text}
            {t.sub && <small>{t.sub}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

/** What a cleared chamber paid, for the banner: "+12 Punya · +30 gold" (empty when nothing). Pure. */
export function clearedLine(d) {
  const parts = [];
  if (Number(d?.punya) > 0) parts.push(`+${fmtNum(d.punya)} Punya`);
  if (Number(d?.gold) > 0) parts.push(`+${fmtNum(d.gold)} gold`);
  return parts.join('  ·  ');
}
export const BANNER_MS = BANNERS.cleared.ms;

/** The banner a game event calls for, or null. Pure. `bossName` reads the boss's display name (the snapshot's) by kind. */
export function bannerFor(type, d, bossName = () => '') {
  switch (type) {
    case 'run:cleared':
      return { kind: 'cleared', over: '', title: 'Chamber Cleared', sub: clearedLine(d) };
    case 'kill':
      if (!d?.boss) return null;
      return { kind: 'boss', over: bossTitle(d.name || bossName(d.kind), d.kind), title: 'Vanquished', sub: '' };
    case 'run:victory': {
      const realm = d?.summary?.realmName || d?.summary?.realm || d?.realm;
      const name = realm ? String(realm).charAt(0).toUpperCase() + String(realm).slice(1) : '';
      return { kind: 'victory', over: 'The realms bow', title: 'Victory', sub: name ? `${name} is won` : '' };
    }
    case 'death-defiance':
    case 'player-revive':
      return { kind: 'defied', over: '', title: 'Death Defied', sub: '' };
    default:
      return null;
  }
}

/**
 * The big moments, one at a time, between painted gold ends (the room title has its own, in the HUD): "Chamber Cleared" with what
 * it paid, "<Boss> Vanquished" stamped over a seal, "Death Defied", the run's "Victory". A higher moment cuts a lower one short;
 * others wait their turn (hud.js bannerPush). An opened menu (not dialogue) clears it. Exported under its old name for index.jsx.
 */
export function ClearedBanner({ game }) {
  const [st, setSt] = useState(null);
  useEffect(() => {
    const ctx = game.ctx;
    let s = null;
    let timer = 0;
    const apply = (next) => {
      s = next;
      setSt(next);
      clearTimeout(timer);
      if (next?.cur) timer = setTimeout(() => apply(bannerTick(s, performance.now())), Math.max(0, next.until - performance.now()) + 10);
    };
    const bossName = (kind) => {
      const boss = ctx.sim?.state?.enemies?.find((e) => e.boss && e.kind === kind);
      return boss?.name || '';
    };
    const on = (type) =>
      ctx.on(type, (d) => {
        const b = bannerFor(type, d, bossName);
        if (!b) return;
        const was = s?.cur;
        apply(bannerPush(s, b, performance.now()));
        if (s?.cur && s.cur !== was) uiSound(ctx, 'reward', { el: `banner-${b.kind}` });
      });
    const offs = ['run:cleared', 'kill', 'run:victory', 'death-defiance', 'player-revive'].map(on);
    offs.push(ctx.on('menu', (d) => d?.name && d.name !== 'dialogue' && apply(null)));
    return () => {
      clearTimeout(timer);
      for (const off of offs) off?.();
    };
  }, [game]);
  const b = st?.cur;
  if (!b) return null;
  const ms = BANNERS[b.kind]?.ms || BANNER_MS;
  return (
    <div className={`ew-banner is-${b.kind}`} key={b.key} role="status" style={{ '--banner-ms': `${ms}ms` }}>
      <span className="ew-banner-band" aria-hidden="true" />
      {(b.kind === 'boss' || b.kind === 'victory') && <span className="ew-banner-seal" aria-hidden="true" />}
      {b.over && <p className="ew-banner-over">{b.over}</p>}
      <div className="ew-banner-row">
        <span className="ew-banner-end is-l" aria-hidden="true" />
        <p className="ew-banner-title">{b.title}</p>
        <span className="ew-banner-end is-r" aria-hidden="true" />
      </div>
      <Divider size="l" className="ew-banner-div" />
      {b.sub && <p className="ew-banner-sub">{b.sub}</p>}
    </div>
  );
}

/** Strength of the hurt flash: a bigger share of max health flashes harder (0.45..1). */
export const hurtStrength = (amount, maxHp) => Math.max(0.45, Math.min(1, 0.45 + ((Number(amount) || 0) / (maxHp > 0 ? maxHp : 100)) * 3));

export function HurtVignette({ game, reduced }) {
  const ref = useRef(null);
  useEffect(
    () =>
      game.ctx.on('player-hurt', (d) => {
        const el = ref.current;
        if (!el) return;
        const a = hurtStrength(d?.amount, game.ctx.sim?.state?.player?.maxHp);
        el.style.setProperty('--hurt-a', String(reduced ? a * 0.6 : a));
        el.classList.remove('is-on');
        void el.offsetWidth; // restart the animation
        el.classList.add('is-on');
      }),
    [game, reduced],
  );
  return <div className="ew-hurt" ref={ref} aria-hidden="true" />;
}
