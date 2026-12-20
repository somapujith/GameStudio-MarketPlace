// Touch controls (UI agent) for phones and tablets: a thumb stick at the left (ctx.input.setTouchStick), strike / dash / cast / special
// at the right (ctx.input.press / release; special is held to charge), the interact pill while a prompt is up, and pause.
// Every control owns its pointer (setPointerCapture), so the stick and a button work together; everything is let go when the
// controls hide (a menu opens), the window blurs or the component unmounts. Targets are 46 px or more.
import { useCallback, useEffect, useRef } from 'react';
import { Icon, castIcon } from './Icons.jsx';
import { ArtIcon } from './kit/Kit.jsx';
import { iconUrl } from './kit/icons.js';
import { castElement } from './format.js';
import { Prompt } from './Hud.jsx';
import { buzz } from '@/lib/haptics.js';
import './touch.css';

/** Pure: stick offset in px -> the stick vector (x right, z down the screen), unit disc, with a small dead zone. */
export function stickVector(dx, dy, radius, dead = 0.12) {
  const r = radius > 0 ? radius : 1;
  let x = dx / r;
  let z = dy / r;
  const len = Math.hypot(x, z);
  if (len < dead) return { x: 0, z: 0, len: 0 };
  if (len > 1) {
    x /= len;
    z /= len;
  }
  return { x, z, len: Math.min(1, len) };
}

function Stick({ input }) {
  const base = useRef(null);
  const knob = useRef(null);
  const st = useRef({ id: null, cx: 0, cy: 0, r: 1 });
  const set = (x, z, px = 0, py = 0) => {
    input?.setTouchStick?.(x, z);
    if (knob.current) knob.current.style.transform = `translate(${px}px, ${py}px)`;
  };
  const move = (e) => {
    const s = st.current;
    if (e.pointerId !== s.id) return;
    const v = stickVector(e.clientX - s.cx, e.clientY - s.cy, s.r);
    set(v.x, v.z, v.x * s.r, v.z * s.r);
  };
  const end = (e) => {
    if (e && e.pointerId !== st.current.id) return;
    st.current.id = null;
    base.current?.classList.remove('is-on');
    set(0, 0);
  };
  useEffect(() => () => input?.setTouchStick?.(0, 0), [input]);
  return (
    <div
      className="ew-stick"
      ref={base}
      onPointerDown={(e) => {
        e.preventDefault();
        const r = base.current.getBoundingClientRect();
        st.current = { id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.width * 0.36 };
        base.current.setPointerCapture?.(e.pointerId);
        base.current.classList.add('is-on');
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span className="ew-stick-ring" />
      <span className="ew-stick-knob" ref={knob} />
    </div>
  );
}

function TouchButton({ input, name, icon, label, className = '', children }) {
  const ref = useRef(null);
  const down = useRef(null);
  const release = useCallback(() => {
    if (down.current == null) return;
    down.current = null;
    ref.current?.classList.remove('is-down');
    input?.release?.(name);
  }, [input, name]);
  useEffect(() => release, [release]);
  return (
    <button
      type="button"
      ref={ref}
      className={`ew-tbtn is-${name} ${className}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        down.current = e.pointerId;
        ref.current.setPointerCapture?.(e.pointerId);
        ref.current.classList.add('is-down');
        input?.press?.(name);
        buzz('tap');
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="ew-tbtn-disc">
        <ArtIcon url={iconUrl('slots', name)} fallback={<Icon name={icon} size="58%" />} />
      </span>
      {children}
    </button>
  );
}

export default function TouchControls({ game, snap }) {
  const input = game.ctx.input;
  useEffect(() => {
    const drop = () => {
      input?.setTouchStick?.(0, 0);
      for (const n of ['strike', 'dash', 'cast', 'special', 'interact']) input?.release?.(n);
    };
    window.addEventListener('blur', drop);
    return () => {
      window.removeEventListener('blur', drop);
      drop();
    };
  }, [input]);
  const el = castElement(snap);
  const gems = Math.floor(snap.gems || 0);
  return (
    <div className="ew-touch" onContextMenu={(e) => e.preventDefault()}>
      <Stick input={input} />
      <div className="ew-tcluster">
        <TouchButton input={input} name="strike" icon="sword" label="Strike" className="is-big" />
        <TouchButton input={input} name="dash" icon="dash" label="Dash" />
        <TouchButton input={input} name="cast" icon={castIcon(el)} label="Divine cast" className={gems < 1 ? 'is-empty' : ''}>
          <span className="ew-tbtn-count">{gems}</span>
        </TouchButton>
        <TouchButton input={input} name="special" icon="special" label="Special (hold)" />
      </div>
      <button
        type="button"
        className="ew-tpause"
        aria-label="Pause"
        onClick={() => {
          if (!game.ctx.state.menu) game.ctx.openMenu('pause');
        }}
      >
        <Icon name="pause" size="55%" />
      </button>
      <Prompt game={game} prompt={snap.prompt} device="touch" />
    </div>
  );
}
