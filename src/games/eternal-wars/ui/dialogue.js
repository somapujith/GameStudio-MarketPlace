// The dialogue's controller and stage (UI agent), kept free of React and the DOM so they are unit-tested (layout.test.js,
// ui.render.test.js). kit/MOTION.md rule 8: the text never types out. Each line arrives WHOLE inside a brush stroke; a press is
// accepted BEAT.minAdvance after the line's box starts to land; Next asks the RUN agent's ctx.dialogue.next(); Skip ends the whole
// conversation (ctx.dialogue.skip()). Without ctx.dialogue (a stand-in run) both just close the menu.
//
// The stage: the boxes and portraits on screen. Each new line rebuilds the box (the old one is eaten by the ink while the new one
// lands); a new speaker swaps the portrait (the old one leaves, the new one enters BEAT.speakerGap later, with its box).
import { BEAT } from './kit/motion.js';
import { rand32 } from './kit/ink.js';
import { uiSound } from './kit/sound.js';

export const NEXT_LOCK_MS = 220; // after asking for the next line: the snapshot needs a moment, a double press must not skip a line
export const OPEN_BOX_MS = 60; // the first box lands this long after the dialogue opens (the scrim and the portrait lead)
export const NAME_LEAD_MS = 40; // the name tab's stroke starts this long after the box's
export const NAME_INK_MS = 200; // and lands inside the box's beat

/** Speakers who arrive white-hot with painted light rays behind them (the devas and the asura lords; Yama is divine). */
export const DIVINE = new Set(['indra', 'agni', 'varuna', 'vishasura', 'yama', 'mayasura', 'soma']);
export const isDivine = (speaker) => DIVINE.has(String(speaker || '').toLowerCase());

export function createDialogueControl(ctx, { minAdvance = BEAT.minAdvance } = {}) {
  const line = { key: null, start: 0 };
  let lockUntil = 0;
  return {
    /** A new line is on screen (call when the id / index / text changes). `delay`: ms before its box starts to land. */
    startLine(key, now, { delay = 0 } = {}) {
      if (key === line.key) return false;
      line.key = key;
      line.start = now + Math.max(0, delay);
      lockUntil = 0;
      return true;
    },
    /** When a press is accepted (ms, the clock of `now`). */
    get readyAt() {
      return Math.max(line.start + minAdvance, lockUntil);
    },
    /** Next: 'next' (asked for the next line), 'early' (before minAdvance: ignored), 'locked' (just asked for one). */
    advance(now) {
      if (now < lockUntil) return 'locked';
      if (now - line.start < minAdvance) return 'early';
      lockUntil = now + NEXT_LOCK_MS;
      uiSound(ctx, 'tick', { el: 'dialogue-next' });
      if (typeof ctx?.dialogue?.next === 'function') ctx.dialogue.next();
      else ctx?.closeMenu?.();
      return 'next';
    },
    /** Skip the conversation. `sound: false` when the caller already played one (Esc / B play 'back' in useMenuInput). */
    skip({ sound = true } = {}) {
      if (sound) uiSound(ctx, 'back', { el: 'dialogue-skip' });
      if (typeof ctx?.dialogue?.skip === 'function') ctx.dialogue.skip();
      else ctx?.closeMenu?.();
      return 'skip';
    },
  };
}

/** Keys that advance a line. */
export const NEXT_KEYS = new Set(['KeyE', 'Enter', 'NumpadEnter', 'Space']);

// ---------------------------------------------------------------------------- the stage

/**
 * The beats of a line, in ms after it arrives: the wet ink behind the box, the box's stroke, the name tab's stroke, the end of the
 * reveal (the continue mark appears, flecks fly off the leading edge).
 */
export function lineBeats(delay) {
  const box = Math.max(0, Math.round(delay));
  return {
    blot: Math.max(0, box - BEAT.inkLead),
    box,
    name: box + NAME_LEAD_MS,
    end: box + BEAT.bubbleIn,
  };
}

/**
 * The first stage of a conversation. `cur`: { key, speaker, src (portrait url or null), side, ... the line's own fields }.
 * Lines: [{ ...cur, id, delay, out }]; portraits: [{ id, src, speaker, side, divine, delay, out }].
 */
export function initStage(cur, n = 0) {
  // the run opens the menu a snapshot before it publishes the first line: an empty stage waits for it (no empty box)
  if (!cur) return { key: null, n, lines: [], pors: [] };
  return {
    key: cur.key,
    n: n + 1,
    lines: [{ ...cur, id: n + 1, delay: OPEN_BOX_MS, out: false }],
    pors: cur.src ? [porOf(cur, n + 1, 0)] : [],
  };
}

function porOf(cur, id, delay) {
  return { id, src: cur.src, speaker: cur.speaker, side: cur.side, divine: isDivine(cur.speaker), delay, out: false };
}

/** The stage after a new line arrives (the same stage when the line did not change). */
export function nextStage(stage, cur) {
  if (!stage) return initStage(cur);
  if (!cur || cur.key === stage.key) return stage; // no line (the menu closing, or not published yet): keep what is on stage
  const prevLine = [...stage.lines].reverse().find((l) => !l.out);
  if (!prevLine && !stage.pors.some((p) => !p.out)) {
    // nothing live on stage (the first line, or a conversation after an empty one): the opening, not a swap
    const open = initStage(cur, stage.n);
    return { ...open, lines: [...stage.lines.slice(-2), ...open.lines], pors: [...stage.pors.slice(-2), ...open.pors] };
  }
  const n = stage.n + 1;
  const prevPor = stage.pors.find((p) => !p.out);
  const swap = (prevPor?.src || null) !== (cur.src || null) || (prevLine ? prevLine.speaker !== cur.speaker : false);
  // a swap: the old portrait leaves, the new one and its box arrive BEAT.speakerGap later; the same speaker: the box rebuilds
  const boxDelay = swap && (prevPor || cur.src) ? BEAT.speakerGap : BEAT.bubbleOut;
  const leaving = stage.lines.map((l) => (l.out ? l : { ...l, out: true })).slice(-2);
  let pors = stage.pors;
  if (swap) {
    pors = stage.pors.map((p) => (p.out ? p : { ...p, out: true })).slice(-2);
    if (cur.src) pors = [...pors, porOf(cur, n, prevPor ? BEAT.speakerGap : BEAT.bubbleOut)];
  }
  return { key: cur.key, n, lines: [...leaving, { ...cur, id: n, delay: boxDelay, out: false }], pors };
}

/** Forget a line / portrait whose exit has played. */
export const dropLine = (stage, id) => (stage.lines.some((l) => l.id === id && l.out) ? { ...stage, lines: stage.lines.filter((l) => l.id !== id) } : stage);
export const dropPor = (stage, id) => (stage.pors.some((p) => p.id === id && p.out) ? { ...stage, pors: stage.pors.filter((p) => p.id !== id) } : stage);

// ---------------------------------------------------------------------------- a divine speaker's painted light

/**
 * The light-ray shards behind a divine speaker: a new shard every 200-250 ms, each living 3-4 s at a random angle, growing long and
 * thin as it fades (then it is reborn: the ring behind it turns slowly, so no two lives line up). Pure and deterministic for a seed.
 * [{ a: deg, s: scale 0.6-1.2, k: peak alpha, life: ms, at: first birth ms, tone: 0 | 1 | 2 }]
 */
export function raySpecs(n, seed = 1) {
  const r = rand32(seed);
  const out = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    out.push({
      a: Math.round(r() * 360),
      s: +(0.6 + r() * 0.6).toFixed(2),
      k: +(0.42 + r() * 0.4).toFixed(2),
      life: Math.round(3000 + r() * 1000),
      at: Math.round(at),
      tone: i % 5 === 4 ? 2 : i % 2,
    });
    at += 200 + r() * 50;
  }
  return out;
}

/** A hard-edged star as a CSS polygon (the white-hot flare of a divine arrival): `points` long rays of uneven length. */
export function starPolygon(points = 12, seed = 1, inner = 0.16) {
  const r = rand32(seed);
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const rad = i % 2 ? inner * (0.8 + r() * 0.5) : 0.62 + r() * 0.38;
    pts.push(`${(50 + Math.cos(a) * rad * 50).toFixed(1)}% ${(50 + Math.sin(a) * rad * 50).toFixed(1)}%`);
  }
  return `polygon(${pts.join(', ')})`;
}

/** Idle breathing of a portrait, out of phase with every other loop: 3-5 s, a negative start, one of two depths (0.6 / 1 %). */
export function breathOf(seed) {
  const r = rand32(seed * 7919 + 13);
  return { ms: Math.round(3000 + r() * 2000), delay: -Math.round(r() * 3000), deep: r() < 0.5 };
}
