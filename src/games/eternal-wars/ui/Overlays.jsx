// Overlays (UI agent): toasts, the "Chamber cleared" banner and the hurt edge.
//   toasts   `toast {text, tone, ms}` (any part) as lacquer plates with gold rules dropping in at the top; a currency or lotus toast
//            gets its painted icon; a new blessing (`run:blessing`), a Soma level (`run:soma`) and a forge ember (`run:ember`) get a
//            rarity-framed icon, the name and who gave it
//   banner   `run:cleared {punya, gold}`: CHAMBER CLEARED unfurls across the upper third with what the chamber paid
//   hurt     `player-hurt {amount, hp}`: a crimson painted edge that fades (no blur, no glow)
import { useEffect, useRef, useState } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { blessingElement, fmtNum } from './format.js';
import { giverInfo, rarityInfo } from './art.js';
import { ArtIcon, IconFrame } from './kit/Kit.jsx';
import { Flourish } from './kit/Ornaments.jsx';
import { blessingIconUrl, iconUrl } from './kit/icons.js';
import { uiSound } from './kit/sound.js';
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
export const BANNER_MS = 2100;

export function ClearedBanner({ game }) {
  const [b, setB] = useState(null);
  useEffect(() => {
    const ctx = game.ctx;
    let t = 0;
    const off = ctx.on('run:cleared', (d) => {
      clearTimeout(t);
      setB({ key: Date.now(), line: clearedLine(d) });
      uiSound(ctx, 'reward', { el: 'chamber-cleared' });
      t = setTimeout(() => setB(null), BANNER_MS);
    });
    const offMenu = ctx.on('menu', (d) => d?.name && setB(null));
    return () => {
      clearTimeout(t);
      off?.();
      offMenu?.();
    };
  }, [game]);
  if (!b) return null;
  return (
    <div className="ew-banner" key={b.key} role="status" style={{ '--banner-ms': `${BANNER_MS}ms` }}>
      <span className="ew-banner-band" aria-hidden="true" />
      <div className="ew-banner-row">
        <Flourish className="ew-banner-fl is-l" />
        <p className="ew-banner-title">Chamber cleared</p>
        <Flourish className="ew-banner-fl is-r" />
      </div>
      {b.line && <p className="ew-banner-sub">{b.line}</p>}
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
