// The dialogue box (UI agent): snapshot `dialogue { id, speaker, name, portrait, text, index, total }` while menu === 'dialogue'.
// Letterbox bars slide in, the speaker's painted portrait stands at the side (NPCs left, the prince right; a name plate only when there is
// no portrait), the line types out. Next: E / Enter / Space / click / gamepad A. Skip: the button, Esc / gamepad Start (the core sends
// them as menu:back) -> ctx.dialogue.skip(). The typewriter writes the DOM in its own requestAnimationFrame (no React work per letter).
import { useEffect, useMemo, useRef, useState } from 'react';
import { InkPanel, BrushUnderline } from './Brush.jsx';
import { Icon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { PORTRAITS, SPEAKERS, portraitUrl } from './art.js';
import { createDialogueControl, NEXT_KEYS } from './dialogue.js';
import { useMenuInput } from './useMenuInput.js';
import './dialogue.css';

/** The portrait to show for a line, or null (no art for that speaker yet: no request, no 404). */
export function portraitFor(d) {
  if (!d) return null;
  if (typeof d.portrait === 'string' && d.portrait.startsWith('/')) return d.portrait;
  const id = String((typeof d.portrait === 'string' && d.portrait) || d.speaker || '').toLowerCase();
  return PORTRAITS.has(id) ? portraitUrl(id) : null;
}

export default function Dialogue({ game, snap, device, reduced, leaving = false }) {
  const ctx = game.ctx;
  const d = snap.dialogue || null;
  const root = useRef(null);
  const shown = useRef(null);
  const rest = useRef(null);
  const ctl = useMemo(() => createDialogueControl(ctx), [ctx]);
  const [done, setDone] = useState(false);
  const [broken, setBroken] = useState(null);

  const text = d?.text || '';
  const key = `${d?.id ?? ''}|${d?.index ?? 0}|${text}`;
  const speaker = String(d?.speaker || '').toLowerCase();
  const name = d?.name || SPEAKERS[speaker]?.name || (speaker ? speaker[0].toUpperCase() + speaker.slice(1) : '');
  const side = SPEAKERS[speaker]?.side || 'left';
  const src = portraitFor(d);
  const hasPortrait = !!src && broken !== src;

  // typewriter
  useEffect(() => {
    ctl.startLine(key, text, performance.now(), reduced);
    setDone(ctl.done);
    let raf = 0;
    let lastN = -1;
    const write = (n) => {
      if (n === lastN) return;
      lastN = n;
      if (shown.current) shown.current.textContent = text.slice(0, n);
      if (rest.current) rest.current.textContent = text.slice(n);
    };
    const tick = () => {
      const n = ctl.count(performance.now());
      write(n);
      if (n >= text.length) {
        setDone(true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [ctl, key, text, reduced]);

  const advance = () => {
    if (leaving) return;
    const r = ctl.advance(performance.now());
    if (r === 'reveal') {
      if (shown.current) shown.current.textContent = text;
      if (rest.current) rest.current.textContent = '';
      setDone(true);
    }
  };
  const skip = () => {
    if (!leaving) ctl.skip();
  };

  useMenuInput({
    game,
    menu: 'dialogue',
    rootRef: root,
    active: !leaving,
    nav: false,
    onBack: skip,
    onKey: (e) => {
      if (!NEXT_KEYS.has(e.code)) return false;
      if (e.code !== 'KeyE' && e.target?.closest?.('.ew-dlg-skip')) return false; // Enter / Space on a focused Skip button skips
      if (!e.repeat) advance();
      return true;
    },
    onPad: (i) => {
      if (i === 0) advance();
      return i === 0 || i === 1;
    },
  });

  return (
    <div className={`ew-dlg ${leaving ? 'is-leaving' : ''} is-${side} ${hasPortrait ? '' : 'no-portrait'}`} ref={root} role="dialog" aria-label={`${name} speaks`}>
      <div className="ew-letterbox is-top" />
      <div className="ew-letterbox is-bottom" />
      <button type="button" className="ew-btn is-ghost is-small ew-dlg-skip" onClick={skip} data-ui="dialogue-skip" tabIndex={-1}>
        <span>Skip</span>
        {device === 'touch' ? <Icon name="skip" size="1em" /> : <Glyph action="pause" device={device} />}
      </button>
      {hasPortrait && <img key={src} className="ew-dlg-portrait" src={src} alt="" draggable="false" onError={() => setBroken(src)} />}
      <div className="ew-dlg-box ew-panel" onClick={advance} data-nav-skip>
        <InkPanel variant={1} />
        <div className="ew-dlg-name">
          <span>{name}</span>
          <BrushUnderline />
        </div>
        <p className="ew-dlg-text" aria-live="polite">
          <span ref={shown} key={`s${key}`} className="ew-dlg-shown" />
          <span ref={rest} key={`r${key}`} className="ew-dlg-rest">
            {text}
          </span>
        </p>
        <div className="ew-dlg-foot">
          {d?.total > 1 && (
            <span className="ew-dlg-count">
              {(d.index ?? 0) + 1} / {d.total}
            </span>
          )}
          <button
            type="button"
            className={`ew-btn is-small ew-dlg-next ${done ? 'is-ready' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              advance();
            }}
            data-ui="dialogue-next"
            tabIndex={-1}
          >
            <span>{done && d?.total && (d.index ?? 0) + 1 >= d.total ? 'Close' : 'Next'}</span>
            {device === 'touch' ? <Icon name="next" size="0.9em" /> : <Glyph action="interact" device={device} keyLabel="E" />}
          </button>
        </div>
      </div>
    </div>
  );
}
