// The dialogue (UI agent): snapshot `dialogue { id, speaker, name, portrait, text, index, total }` while menu === 'dialogue'.
// Motion (kit/MOTION.md rule 8, timings in kit/motion.js BEAT):
//   open     a dark scrim fades in over 200 ms (the world keeps living behind it), the speaker's own particles drift up through it
//            (<Ambient preset="dialogue" giver>), the portrait enters in 150 ms from dark to lit sliding 20 px toward the box; a
//            divine speaker arrives WHITE-HOT and cools over 300 ms, a hard painted flare bursts behind them and slowly turning
//            light-ray shards in their colour keep being born behind them while they stay
//   a line   wet ink lands, the box is revealed inside one brush stroke (280 ms) with the WHOLE line already in it (no typewriter),
//            gold spark streaks ride the stroke's leading edge and gold flecks fly off it as it finishes; the name tab wipes in with
//            its own short stroke in the same beat; the continue mark appears when the reveal ends and bobs 6 px once a second
//   advance  a press is accepted BEAT.minAdvance (210 ms) after the box starts to land; each new line rebuilds the box (the old one is
//            eaten by the ink backwards in 120 ms while the new one lands); a new speaker swaps the portraits (out 150 ms, the new one
//            and its box BEAT.speakerGap later)
//   close    the box is eaten away, the portrait leaves (150 ms) continuing its slide, the scrim goes (100 ms); the HUD returns after
// Next: E / Enter / Space / click / gamepad A. Skip: the plate, Esc / gamepad Start (B is swallowed: it is the world's interact
// button, a reflex press must not end a conversation). Sounds: open / close / hover (useMenuInput), tick on advance, back on skip.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { PORTRAITS, SPEAKERS, paletteVars, portraitUrl } from './art.js';
import {
  NAME_INK_MS,
  NEXT_KEYS,
  breathOf,
  createDialogueControl,
  dropLine,
  dropPor,
  initStage,
  lineBeats,
  nextStage,
  raySpecs,
  starPolygon,
} from './dialogue.js';
import { useMenuInput } from './useMenuInput.js';
import { Frame, Nameplate, Plate } from './kit/Kit.jsx';
import Ambient from './kit/Ambient.jsx';
import { Flecks, InkBlot, inkClass, inkStyle } from './kit/ink.js';
import { BEAT } from './kit/motion.js';
import './dialogue.css';

/** The portrait to show for a line, or null (no art for that speaker yet: no request, no 404). */
export function portraitFor(d) {
  if (!d) return null;
  if (typeof d.portrait === 'string' && d.portrait.startsWith('/')) return d.portrait;
  const id = String((typeof d.portrait === 'string' && d.portrait) || d.speaker || '').toLowerCase();
  return PORTRAITS.has(id) ? portraitUrl(id) : null;
}

/** The line as the stage keeps it (a leaving box keeps showing its own words); null before the run has published one. */
function lineOf(d) {
  if (!d || (!d.text && !d.speaker)) return null;
  const text = d?.text || '';
  const speaker = String(d?.speaker || '').toLowerCase();
  const info = SPEAKERS[speaker];
  const total = Number(d?.total) || 0;
  const index = Number(d?.index) || 0;
  return {
    key: `${d?.id ?? ''}|${index}|${speaker}|${text}`,
    speaker,
    name: d?.name || info?.name || (speaker ? speaker[0].toUpperCase() + speaker.slice(1) : ''),
    title: info?.title || null,
    side: info?.side || 'left',
    src: portraitFor(d),
    text,
    index,
    total,
    last: total > 0 && index + 1 >= total,
  };
}

const hashOf = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const GONE_MS = 1500; // a leaving box / portrait is dropped after this even if its animationend never came (a hidden tab)
// the ray emitter has been running this long when a divine speaker arrives: about half the shards are already alive (the ring
// fades in with the portrait), the rest are born one every 200-250 ms after it
const RAY_PREROLL = 1800;
const RAYS = { low: 12, medium: 20, high: 20 };

// every painted portrait, fetched and decoded once while the player is still on the title / in the hall, so no speaker's first
// entrance waits on a decode (the 150 ms slide would play over nothing)
let warmed = false;
export function warmPortraits() {
  if (warmed || typeof Image === 'undefined') return;
  warmed = true;
  for (const id of PORTRAITS) {
    const im = new Image();
    im.decoding = 'async';
    im.src = portraitUrl(id);
    im.decode?.().catch(() => {});
  }
}
if (typeof window !== 'undefined') {
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 2500));
  idle(() => warmPortraits(), { timeout: 4000 });
}

export default function Dialogue({ game, snap, device, reduced, leaving = false }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const ctl = useMemo(() => createDialogueControl(ctx), [ctx]);
  const tier = ctx.quality?.tier || 'medium';
  const [broken, setBroken] = useState(null);

  // the stage: derived from the snapshot during render (React's "adjust state while rendering"), so a new line never shows a frame late
  const cur = lineOf(snap.dialogue || null);
  const [stage, setStage] = useState(() => initStage(cur));
  let st = stage;
  if (cur && stage.key !== cur.key) {
    st = nextStage(stage, cur);
    setStage((s) => nextStage(s, cur));
  }
  const live = [...st.lines].reverse().find((l) => !l.out);
  const speaker = live?.speaker ?? '';
  const side = !live ? 'solo' : !live.src || live.src === broken ? 'solo' : live.side;

  // the speaker's particles, on their side of the screen in front of their portrait: the old ones fade with the old speaker, then the
  // new speaker's drift in (one canvas at a time)
  const [amb, setAmb] = useState({ giver: speaker, side, out: false });
  const want = useRef(null);
  want.current = { giver: speaker, side };
  if (amb.giver !== speaker && !amb.out) setAmb({ ...amb, out: true });
  const swapAmb = () => setAmb((a) => (a.out ? { ...want.current, out: false } : a));

  useEffect(() => warmPortraits(), []);
  useEffect(() => {
    if (!amb.out) return undefined;
    const t = setTimeout(swapAmb, 600);
    return () => clearTimeout(t);
  }, [amb.out]);

  // the controller learns of each line when its box starts to land (a press is accepted BEAT.minAdvance later)
  useLayoutEffect(() => {
    if (live) ctl.startLine(live.key, performance.now(), { delay: live.delay });
  }, [ctl, live?.key, live?.delay]); // eslint-disable-line react-hooks/exhaustive-deps

  // leaving boxes / portraits are dropped on their animationend; this is the safety net
  useEffect(() => {
    const ids = stage.lines.filter((l) => l.out).map((l) => l.id);
    const pids = stage.pors.filter((p) => p.out).map((p) => p.id);
    if (!ids.length && !pids.length) return undefined;
    const t = setTimeout(
      () =>
        setStage((s) => {
          let x = s;
          for (const id of ids) x = dropLine(x, id);
          for (const id of pids) x = dropPor(x, id);
          return x;
        }),
      GONE_MS,
    );
    return () => clearTimeout(t);
  }, [stage]);

  const advance = () => {
    if (!leaving) ctl.advance(performance.now());
  };
  const skip = (sound = true) => {
    if (!leaving) ctl.skip({ sound });
  };

  useMenuInput({
    game,
    menu: 'dialogue',
    rootRef: root,
    active: !leaving,
    nav: false,
    onBack: () => skip(false), // useMenuInput already played 'back'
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
    <div className={`ew-dlg ${leaving ? 'is-leaving' : ''}`} ref={root} role="dialog" aria-label={live?.name ? `${live.name} speaks` : 'Dialogue'}>
      <div className="ew-dlg-scrim" aria-hidden="true" />
      <div
        className={`ew-dlg-amb is-${amb.side} ${amb.out ? 'is-out' : ''}`}
        aria-hidden="true"
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && amb.out) swapAmb();
        }}
      >
        <Ambient key={amb.giver || '-'} preset="dialogue" giver={amb.giver || null} tier={tier} reduced={reduced} seed={hashOf(amb.giver) % 997} />
      </div>
      <div className="ew-letterbox is-top" />
      <div className="ew-letterbox is-bottom" />
      <Plate
        tone="quiet"
        size="sm"
        className="ew-dlg-skip"
        onClick={() => skip()}
        data-ui="dialogue-skip"
        data-sound="none"
        tabIndex={-1}
        glyph={device === 'touch' ? <Icon name="skip" size="1em" /> : <Glyph action="pause" device={device} />}
      >
        Skip
      </Plate>
      {st.pors.map((p) =>
        p.src === broken ? null : (
          <Portrait
            key={p.id}
            p={p}
            out={p.out || leaving}
            reduced={reduced}
            tier={tier}
            onGone={() => p.out && setStage((s) => dropPor(s, p.id))}
            onBroken={setBroken}
          />
        ),
      )}
      {st.lines.map((l) => (
        <Line
          key={l.id}
          l={l}
          solo={!l.src || l.src === broken}
          out={l.out || leaving}
          device={device}
          reduced={reduced}
          onAdvance={advance}
          onGone={() => l.out && setStage((s) => dropLine(s, l.id))}
        />
      ))}
    </div>
  );
}

/** One line's box: wet ink, the box revealed by a brush stroke (the whole line inside), the name tab's stroke, streaks and flecks. */
function Line({ l, solo, out, device, reduced, onAdvance, onGone }) {
  const right = !solo && l.side === 'right';
  const kind = right ? 'stroke-r' : 'stroke';
  const b = lineBeats(l.delay);
  return (
    <div
      className={`ew-dlg-line is-${solo ? 'solo' : l.side} ${out ? 'is-out' : ''}`}
      style={{ ...paletteVars(l.speaker), '--rev': `${b.end}ms` }}
      aria-hidden={out || undefined}
    >
      {!out && <InkBlot kind={kind} ms={BEAT.blotInk} delay={b.blot} hold={140} />}
      <Frame
        className={`ew-dlg-box ${inkClass(kind, out ? 'out' : 'in')}`}
        style={out ? inkStyle(BEAT.bubbleOut) : inkStyle(BEAT.bubbleIn, b.box)}
        onClick={out ? undefined : onAdvance}
        onAnimationEnd={(e) => {
          if (out && e.target === e.currentTarget) onGone();
        }}
        data-nav-skip
      >
        <p className="ew-dlg-text" aria-live={out ? undefined : 'polite'}>
          {l.text}
        </p>
        <div className="ew-dlg-foot">
          {l.total > 1 && (
            <span className="ew-dlg-count ew-sr">
              {l.index + 1} / {l.total}
            </span>
          )}
          <button
            type="button"
            className="ew-dlg-next"
            onClick={(e) => {
              e.stopPropagation();
              if (!out) onAdvance();
            }}
            data-ui="dialogue-next"
            data-sound="none"
            tabIndex={-1}
          >
            <span className="ew-dlg-next-label">{l.last ? 'Close' : 'Next'}</span>
            {device === 'touch' ? <Icon name="next" size="0.9em" /> : <Glyph action="interact" device={device} keyLabel="E" />}
            <span className="ew-dlg-chev ew-anim-loop" aria-hidden="true" />
          </button>
        </div>
      </Frame>
      {l.name && (
        <Nameplate
          className={`ew-dlg-name ${inkClass(kind, out ? 'out' : 'in')}`}
          sub={l.title}
          style={out ? inkStyle(BEAT.bubbleOut) : inkStyle(NAME_INK_MS, b.name)}
        >
          {l.name}
        </Nameplate>
      )}
      {!out && !reduced && (
        <span className="ew-dlg-edge" style={{ animationDelay: `${b.box}ms` }} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      {!out && <Flecks n={9} seed={l.id * 3 + 1} x={right ? '0%' : '100%'} y="46%" dir={right ? 180 : 0} arc={130} spread={3.4} delay={b.end - 35} />}
      {!out && <Flecks n={6} seed={l.id * 5 + 2} x={right ? '5%' : '95%'} y="2%" dir={right ? -125 : -55} arc={70} spread={2.8} delay={b.end - 15} />}
    </div>
  );
}

/** A speaker's portrait: enters from dark (a divine speaker from white-hot), breathes, leaves the way it came in, still sliding. */
function Portrait({ p, out, reduced, tier, onGone, onBroken }) {
  const seed = p.id * 131 + hashOf(p.speaker);
  const br = useMemo(() => breathOf(seed), [seed]);
  const divine = p.divine && !reduced;
  const rays = useMemo(() => (divine ? raySpecs(RAYS[tier] || RAYS.medium, seed) : null), [divine, tier, seed]);
  const star = useMemo(() => starPolygon(13, seed), [seed]);
  return (
    <span
      className={`ew-dlg-por is-${p.side} ${p.divine ? 'is-divine' : ''} ${out ? 'is-out' : ''}`}
      style={{ ...paletteVars(p.speaker), '--pd': `${p.delay}ms`, '--src': `url("${p.src}")` }}
      aria-hidden="true"
    >
      {rays && (
        <span className="ew-dlg-rays">
          <span className="ew-dlg-rays-turn" style={{ animationDelay: `${-(seed % 60)}s` }}>
            {rays.map((r, i) => (
              <i key={i} className={`ew-dlg-ray is-t${r.tone}`} style={{ transform: `rotate(${r.a}deg) scale(${r.s})`, opacity: r.k }}>
                <b style={{ animationDuration: `${r.life}ms`, animationDelay: `${p.delay + r.at - RAY_PREROLL}ms` }} />
              </i>
            ))}
          </span>
        </span>
      )}
      {divine && !out && <i className="ew-dlg-flare" style={{ '--star': star }} />}
      {divine && !out && <i className="ew-dlg-streak" />}
      <span
        className="ew-dlg-fig"
        onAnimationEnd={(e) => {
          if (out && e.target === e.currentTarget) onGone();
        }}
      >
        <span
          className={`ew-dlg-breath ew-anim-loop ${br.deep ? 'is-deep' : ''}`}
          style={{ animationDuration: `${br.ms}ms`, animationDelay: `${br.delay}ms` }}
        >
          <img className="ew-dlg-portrait" src={p.src} alt="" draggable="false" onError={() => onBroken(p.src)} />
          <i className="ew-dlg-tone" />
        </span>
      </span>
    </span>
  );
}
