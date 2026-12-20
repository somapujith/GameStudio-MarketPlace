// The dialogue (UI agent): snapshot `dialogue { id, speaker, name, portrait, text, index, total }` while menu === 'dialogue'.
// Ink letterbox bars close in, the speaker's painted portrait strides in at the side over a wash of their colours (NPCs left, the
// prince right; a nameplate only when there is no art), the line types out in a gilded lacquer panel under a speaker-coloured
// nameplate banner. A press completes the line first, the next press advances (dialogue.js). A temple bell bobs when the line is
// done; pips count the lines. Next: E / Enter / Space / click / gamepad A. Skip: the plate, Esc / gamepad Start (B is swallowed:
// it is the world's interact button, a reflex press must not end a conversation).
// The typewriter writes the DOM in its own requestAnimationFrame (no React work per letter).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { PORTRAITS, SPEAKERS, paletteVars, portraitUrl } from './art.js';
import { createDialogueControl, NEXT_KEYS } from './dialogue.js';
import { useMenuInput } from './useMenuInput.js';
import { Frame, Nameplate, Pips, Plate } from './kit/Kit.jsx';
import { Bell } from './kit/Ornaments.jsx';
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
  const info = SPEAKERS[speaker];
  const name = d?.name || info?.name || (speaker ? speaker[0].toUpperCase() + speaker.slice(1) : '');
  const side = info?.side || 'left';
  const src = portraitFor(d);
  const hasPortrait = !!src && broken !== src;
  const total = Number(d?.total) || 0;
  const index = Number(d?.index) || 0;
  const last = total > 0 && index + 1 >= total;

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
    <div
      className={`ew-dlg ${leaving ? 'is-leaving' : ''} is-${side} ${hasPortrait ? '' : 'no-portrait'}`}
      ref={root}
      role="dialog"
      aria-label={`${name} speaks`}
      style={paletteVars(speaker)}
    >
      <div className="ew-letterbox is-top" />
      <div className="ew-letterbox is-bottom" />
      <div className="ew-dlg-wash" key={`w${speaker}`} aria-hidden="true" />
      <Plate
        tone="quiet"
        size="sm"
        className="ew-dlg-skip"
        onClick={skip}
        data-ui="dialogue-skip"
        data-sound="none"
        tabIndex={-1}
        glyph={device === 'touch' ? <Icon name="skip" size="1em" /> : <Glyph action="pause" device={device} />}
      >
        Skip
      </Plate>
      {hasPortrait && (
        <img key={src} className="ew-dlg-portrait ew-anim" src={src} alt="" draggable="false" onError={() => setBroken(src)} />
      )}
      <Frame className="ew-dlg-box ew-anim" onClick={advance} data-nav-skip>
        <Nameplate className="ew-dlg-name" sub={info?.title} key={`n${speaker}`}>
          {name}
        </Nameplate>
        <p className="ew-dlg-text" aria-live="polite">
          <span ref={shown} key={`s${key}`} className="ew-dlg-shown" />
          <span ref={rest} key={`r${key}`} className="ew-dlg-rest">
            {text}
          </span>
        </p>
        <div className="ew-dlg-foot">
          {total > 1 && total <= 12 && <Pips n={total} on={index + 1} className="ew-dlg-count" label={`${index + 1} / ${total}`} />}
          {total > 12 && (
            <span className="ew-dlg-count ew-num">
              {index + 1} / {total}
            </span>
          )}
          <button
            type="button"
            className={`ew-dlg-next ${done ? 'is-ready' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              advance();
            }}
            data-ui="dialogue-next"
            data-sound="none"
            tabIndex={-1}
          >
            <span className="ew-dlg-next-label">{done && last ? 'Close' : 'Next'}</span>
            {device === 'touch' ? <Icon name="next" size="0.9em" /> : <Glyph action="interact" device={device} keyLabel="E" />}
            <Bell className="ew-dlg-bell ew-anim-loop" />
          </button>
        </div>
      </Frame>
    </div>
  );
}
