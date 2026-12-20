// Small overlays (UI agent): toasts (`toast {text, tone, ms}`) and the red hurt vignette (`player-hurt {amount, hp}`).
import { useEffect, useRef, useState } from 'react';
import { InkPanel } from './Brush.jsx';

let toastId = 0;

export function Toasts({ game }) {
  const [list, setList] = useState([]);
  useEffect(() => {
    const timers = new Set();
    const later = (fn, ms) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    const off = game.ctx.on('toast', (d) => {
      const id = ++toastId;
      const ms = Math.max(1200, Math.min(8000, Number(d?.ms) || 2600));
      setList((l) => [...l.slice(-2), { id, text: String(d?.text ?? ''), tone: d?.tone || 'info', leaving: false }]);
      later(() => setList((l) => l.map((x) => (x.id === id ? { ...x, leaving: true } : x))), ms);
      later(() => setList((l) => l.filter((x) => x.id !== id)), ms + 320);
    });
    return () => {
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [game]);
  if (!list.length) return null;
  return (
    <div className="ew-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`ew-toast is-${t.tone} ${t.leaving ? 'is-leaving' : ''}`}>
          <InkPanel variant={t.id % 4} tone="#120e24e6" edge={null} />
          {t.text}
        </div>
      ))}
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
