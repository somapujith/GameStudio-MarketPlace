// The dialogue box's controller (UI agent), kept free of React and the DOM so it is unit-tested (dialogue.test.js).
// One line at a time: the typewriter reveals it; Next first completes the line, then asks the RUN agent's ctx.dialogue.next();
// Skip ends the whole conversation (ctx.dialogue.skip()). Without ctx.dialogue (a stand-in run) both just close the menu.
import { TYPE_CPS, typedCount } from './format.js';
import { uiSound } from './kit/sound.js';

export const NEXT_LOCK_MS = 220; // after asking for the next line: the snapshot needs a moment, a double press must not skip a line

export function createDialogueControl(ctx, { cps = TYPE_CPS } = {}) {
  const line = { key: null, text: '', start: 0, done: false, reduced: false };
  let lockUntil = 0;
  return {
    /** A new line is on screen (call when the id / index / text changes). */
    startLine(key, text, now, reduced = false) {
      if (key === line.key) return;
      line.key = key;
      line.text = String(text || '');
      line.start = now;
      line.reduced = !!reduced;
      line.done = line.reduced || !line.text.length;
      lockUntil = 0;
    },
    /** Characters visible at `now`. */
    count(now) {
      if (line.done) return line.text.length;
      const n = typedCount(line.text, (now - line.start) / 1000, cps, line.reduced);
      if (n >= line.text.length) line.done = true;
      return n;
    },
    get done() {
      return line.done;
    },
    /** Next: 'reveal' (the line was still typing), 'next' (asked for the next line), 'locked' (too soon after the last one). */
    advance(now) {
      if (now < lockUntil) return 'locked';
      if (!line.done) {
        line.done = true;
        return 'reveal';
      }
      lockUntil = now + NEXT_LOCK_MS;
      uiSound(ctx, 'tick', { el: 'dialogue-next' });
      if (typeof ctx?.dialogue?.next === 'function') ctx.dialogue.next();
      else ctx?.closeMenu?.();
      return 'next';
    },
    skip() {
      uiSound(ctx, 'back', { el: 'dialogue-skip' });
      if (typeof ctx?.dialogue?.skip === 'function') ctx.dialogue.skip();
      else ctx?.closeMenu?.();
      return 'skip';
    },
  };
}

/** Keys that advance a line. */
export const NEXT_KEYS = new Set(['KeyE', 'Enter', 'NumpadEnter', 'Space']);
