// The title screen (UI agent), snap.phase === 'title': the painted key art full-bleed, alive (kit/MOTION.md rule 11), the Eternal Wars
// wordmark, a line and two plates: Begin (ctx.run.toHall()) and Settings. Enter / gamepad A begins; arrows / d-pad move.
// Motion, in ms from the screen opening (title.css has the CSS side):
//   0      the key art floods in through the ink (the flood sheet, 10 drawings) and keeps a slow push-in (+3 % over ~26 s)
//          painted light lives on it: the fire below flickers in hard bands, the stone god's eyes smoulder, the bells catch the
//          firelight, a glint runs down the prince's blade now and then; smoke drifts along the foot; embers, ash and faint souls
//          drift on one ambient canvas (fading in from 300)
//   420    wet lacquer ink lands behind the wordmark, the wordmark is revealed in it (470-770), one frame of gold leaf, flecks
//   860    the line under it is drawn by a brush stroke;  1000  the plates arrive together on one stroke;  input opens at 1100
//   idle   the wordmark and the line creep (+3 % over ~9 s, back), every loop on its own random period
// Reduced motion: plain fades, no particles, nothing drifts.
import { useMemo, useRef } from 'react';
import { Glyph } from './Glyph.jsx';
import { ART, TITLE_BG } from './art.js';
import { useMenuInput } from './useMenuInput.js';
import { flushInput } from './flush.js';
import { Divider, Plate, idleStyle } from './kit/Kit.jsx';
import Ambient from './kit/Ambient.jsx';
import { Flecks, Leaf, inkClass, inkStyle } from './kit/ink.js';
import { uiSound } from './kit/sound.js';
import { motionEnv } from './menus/Frame.jsx';
import './title.css';

/** The beats of the title entrance (ms after it opens). */
export const TITLE_BEAT = Object.freeze({ art: 720, logoBlot: 420, logoInk: 470, logoMs: 300, sub: 860, actions: 1000, input: 1100 });
const LANDED = TITLE_BEAT.logoInk + TITLE_BEAT.logoMs;

export function Wordmark({ className = '', style, children }) {
  // the painted logo (assets-source/eternal-wars/keyart/logo-a.png, cut out): carved gold with the Devanagari title
  return (
    <h1 className={`ew-wordmark is-painted ${className}`} style={style} aria-label="Eternal Wars">
      <img className="ew-wordmark-img" src={`${ART}/logo.webp`} alt="" draggable="false" />
      {children}
    </h1>
  );
}

/**
 * Painted light on the key art, placed in the painting's own pixels (title.webp is 1920 x 1081; the box keeps that shape, so a
 * percentage of the box is a percentage of the painting). Flat shapes, hard edges, screen-blended: light, not glow.
 */
function KeyArtLight() {
  return (
    <div className="ew-title-light" aria-hidden="true">
      {/* the fire below the frame: three hard bands, each flickering on its own beat */}
      {[0, 1, 2].map((i) => (
        <i key={`f${i}`} className={`ew-tl-fire is-${i} ew-anim-loop`} style={idleStyle(i + 1, [2300, 1700, 2900][i])} />
      ))}
      {/* the stone god's eyes smoulder */}
      <i className="ew-tl-eye is-l ew-anim-loop" style={idleStyle(11, 5200, 0.2)} />
      <i className="ew-tl-eye is-r ew-anim-loop" style={idleStyle(11, 5200, 0.2)} />
      {/* the bells catch the firelight */}
      <i className="ew-tl-bell is-s ew-anim-loop" style={idleStyle(21, 1900)} />
      <i className="ew-tl-bell is-b ew-anim-loop" style={idleStyle(22, 2400)} />
      {/* a glint runs down the blade from the guard to the hand, now and then */}
      <span className="ew-tl-blade">
        <i className="ew-anim-loop" />
      </span>
    </div>
  );
}

/** A wavy band that repeats every 1600 units (integer frequencies), so two copies side by side slide seamlessly. Pure. */
export function smokePath(base, amp, phase = 0) {
  const pts = [];
  for (let x = 0; x <= 1600; x += 20) {
    const u = (x / 1600) * Math.PI * 2;
    const y = base + amp * (0.6 * Math.sin(2 * u + phase) + 0.4 * Math.sin(5 * u + phase * 1.7));
    pts.push(`${x} ${y.toFixed(1)}`);
  }
  return `M${pts.join('L')}L1600 200L0 200Z`;
}
const SMOKE = [smokePath(112, 26, 0.4), smokePath(150, 18, 2.1)];

/** Smoke drifting along the foot, behind the type: flat lacquer shapes on a strip twice the screen wide, sliding forever. */
function Smoke() {
  return (
    <div className="ew-title-smoke-clip" aria-hidden="true">
      <div className="ew-title-smoke ew-anim-loop">
        {[0, 1].map((k) => (
          <svg key={k} viewBox="0 0 1600 200" preserveAspectRatio="none" focusable="false">
            <path d={SMOKE[0]} fill="#2a1a33" opacity="0.4" />
            <path d={SMOKE[1]} fill="#0b0710" opacity="0.5" />
          </svg>
        ))}
      </div>
    </div>
  );
}

export default function Title({ game, device, active = true, onSettings }) {
  const root = useRef(null);
  const ctx = game.ctx;
  const { reduced, tier } = motionEnv(ctx);
  // the entrance's input lock counts from the mount: coming back from Settings (or a closed pause) must not lock the buttons again
  const mountedAt = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const inputLeft = useMemo(
    () => (reduced || typeof performance === 'undefined' ? 0 : Math.max(0, Math.round(TITLE_BEAT.input - (performance.now() - mountedAt.current)))),
    [active, reduced], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const begin = () => {
    ctx.emit?.('ui:begin', {});
    uiSound(ctx, 'reward', { el: 'begin' });
    flushInput(ctx); // the Enter that clicked Begin is also queued as 'interact' in the core
    ctx.run?.toHall?.();
  };
  useMenuInput({ game, menu: null, rootRef: root, active, inputOpen: inputLeft });
  return (
    <div className="ew-title" ref={root}>
      <div className={`ew-title-art ${inkClass('flood')}`} style={inkStyle(TITLE_BEAT.art)}>
        <div className="ew-title-bg ew-anim-loop" style={{ backgroundImage: `url(${TITLE_BG})` }}>
          {!reduced && <KeyArtLight />}
        </div>
      </div>
      <div className="ew-title-scrim" />
      {!reduced && <Smoke />}
      {!reduced && (
        <div className="ew-title-ambient">
          <Ambient preset="title" tier={tier} reduced={reduced} seed={11} />
        </div>
      )}
      <div className="ew-title-main">
        <div className="ew-title-logo">
          {/* wet lacquer splashes behind the wordmark and dries (its own short splash: the kit blot ends as a block) */}
          <i className="ew-title-splash" aria-hidden="true" />
          <Wordmark className={inkClass('burst-c')} style={inkStyle(TITLE_BEAT.logoMs, TITLE_BEAT.logoInk)}>
            <Leaf delay={LANDED} color="var(--ew-gold-1)" className="ew-wordmark-leaf" />
          </Wordmark>
          <Flecks n={10} seed={5} x="10%" y="62%" dir={-150} arc={110} spread={4} delay={LANDED} />
          <Flecks n={10} seed={8} x="90%" y="48%" dir={-30} arc={110} spread={4} delay={LANDED + 30} />
        </div>
        <div className={`ew-title-sub ${inkClass('stroke')}`} style={inkStyle(280, TITLE_BEAT.sub)}>
          <div className="ew-title-creep ew-anim-loop" style={idleStyle(31, 9000, 0.25)}>
            <Divider size="l" className="ew-title-div" />
            <p className="ew-title-kicker">Fight up through the realms of the afterlife</p>
          </div>
        </div>
        <div className={`ew-title-actions ${inkClass('stroke')}`} style={inkStyle(280, TITLE_BEAT.actions)}>
          <Plate
            tone="quiet"
            size="lg"
            className="ew-title-begin"
            onClick={begin}
            data-autofocus
            data-ui="begin"
            data-sound="none"
            glyph={device !== 'touch' ? <Glyph action="confirm" device={device} /> : null}
          >
            Begin
          </Plate>
          <Plate tone="quiet" size="lg" className="ew-title-settings" onClick={onSettings} data-ui="title-settings">
            Settings
          </Plate>
        </div>
      </div>
      <p className="ew-title-foot">Jalebi Games</p>
    </div>
  );
}
