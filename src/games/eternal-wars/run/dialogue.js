// Dialogue (RUN agent: data + logic; the UI agent draws it). ARCHITECTURE.md "Dialogue". PURE: the caller injects the menu,
// events and the save.
//
// A record: { id, topics: [..], priority, playOnce, requires: { flagsTrue, flagsFalse, minRuns, maxRuns, seen, notSeen },
//             sets: { flag: value } (applied when it ends or is skipped), lines: [{ speaker, text }] }
// play(idOrTopic) chooses the highest priority record (matching the id or one of its topics) whose requirements hold; among equal
// priorities the one never played (list order), else the one played longest ago, so repeat lines rotate.
// Text may use {runs} {deaths} {kills} {bestDepth} {punya}: filled from vars() when the line is shown.
// Saved in ctx.save under 'story': { seen: [ids], flags: {}, runs, plays: { id: n }, n }.

export const SPEAKERS = Object.freeze({
  yama: Object.freeze({ id: 'yama', name: 'Yama', portrait: 'yama' }),
  chitragupta: Object.freeze({ id: 'chitragupta', name: 'Chitragupta', portrait: 'chitragupta' }),
  vishasura: Object.freeze({ id: 'vishasura', name: 'Vishasura', portrait: 'vishasura' }),
  prince: Object.freeze({ id: 'prince', name: 'Baahubali', portrait: 'prince' }),
});

const L = (speaker, text) => ({ speaker, text });

export const DIALOGUE = Object.freeze([
  // ---------------------------------------------------------------- Yama: the first greeting (plays by itself the first time)
  {
    id: 'yama-first', topics: ['yama', 'hall-arrival'], priority: 100, playOnce: true, sets: { metYama: true },
    lines: [
      L('yama', 'Amarendra Baahubali. Every soul comes before me once.'),
      L('yama', 'Your life was taken by the very sword sworn to guard it.'),
      L('prince', 'Then send me back. My people still need me.'),
      L('yama', 'Death returns no one. And yet your soul refuses to rest.'),
      L('yama', 'Below this hall, Devas and Asuras wage a war that never ends.'),
      L('yama', 'Take up your sword at the rack. Then go down through the gate, to Paataala.'),
    ],
  },
  // ---------------------------------------------------------------- Yama after a run (one fresh line per return)
  {
    id: 'yama-post-gate', topics: ['yama', 'yama-post'], priority: 30, playOnce: true, sets: { yamaFresh: false },
    requires: { flagsTrue: ['yamaFresh', 'sawGatekeeper'] },
    lines: [L('yama', 'You reached the iron gate of Tripura. Mayasura built its keeper well.'), L('prince', 'Then I will learn how well.')],
  },
  {
    id: 'yama-post-1', topics: ['yama', 'yama-post'], priority: 25, playOnce: true, sets: { yamaFresh: false },
    requires: { minRuns: 1, flagsTrue: ['yamaFresh', 'lastDied'] },
    lines: [L('yama', 'Every soul comes to me once. You insist on coming back.')],
  },
  {
    id: 'yama-post-2', topics: ['yama', 'yama-post'], priority: 20, playOnce: true, sets: { yamaFresh: false },
    requires: { minRuns: 2, flagsTrue: ['yamaFresh'] },
    lines: [L('prince', 'Again, Yama? Then I will climb again.'), L('yama', 'Climb, then. The pool will be waiting.')],
  },
  {
    id: 'yama-post-3', topics: ['yama', 'yama-post'], priority: 20, playOnce: true, sets: { yamaFresh: false },
    requires: { minRuns: 3, flagsTrue: ['yamaFresh'] },
    lines: [L('yama', 'The war below is not my concern. You, unfortunately, are.')],
  },
  {
    id: 'yama-post-4', topics: ['yama', 'yama-post'], priority: 20, playOnce: true, sets: { yamaFresh: false },
    requires: { minRuns: 4, flagsTrue: ['yamaFresh'] },
    lines: [L('yama', 'Chitragupta says your record keeps growing. He is far too pleased.')],
  },
  {
    id: 'yama-post-5', topics: ['yama', 'yama-post'], priority: 20, playOnce: true, sets: { yamaFresh: false },
    requires: { minRuns: 5, flagsTrue: ['yamaFresh'] },
    lines: [L('yama', 'A soul that will not rest troubles the law. It begins to trouble me.')],
  },
  {
    id: 'yama-idle', topics: ['yama'], priority: 0, playOnce: false,
    lines: [L('yama', 'The war will not wait for you, prince. Nor will I.')],
  },
  // ---------------------------------------------------------------- Chitragupta (4)
  {
    id: 'chitra-first', topics: ['chitragupta'], priority: 30, playOnce: true, sets: { metChitragupta: true },
    lines: [
      L('chitragupta', 'Ah! The irregular soul. Your record was finished, and now it keeps growing.'),
      L('prince', 'Is that a problem?'),
      L('chitragupta', 'Most irregular. I will need more palm leaves.'),
    ],
  },
  {
    id: 'chitra-fall', topics: ['chitragupta'], priority: 20, playOnce: true, requires: { minRuns: 1, flagsTrue: ['died'] },
    lines: [L('chitragupta', 'Felled in Paataala. I have written it down very neatly, at least.')],
  },
  {
    id: 'chitra-busy', topics: ['chitragupta'], priority: 20, playOnce: true, requires: { minRuns: 2 },
    lines: [L('chitragupta', 'Every Asura you strike down, I record. My wrist has never been busier.')],
  },
  {
    id: 'chitra-records', topics: ['chitragupta'], priority: 0, playOnce: false,
    lines: [L('chitragupta', 'Your record: {runs} descents, {kills} foes defeated, deepest chamber {bestDepth}.')],
  },
  // ---------------------------------------------------------------- Vishasura at the Paataala arrival
  {
    id: 'vish-intro', topics: ['vishasura-arrival', 'vishasura'], priority: 100, playOnce: true, sets: { metVishasura: true },
    lines: [
      L('vishasura', 'So. The dead prince of Mahishmati. Welcome to Paataala.'),
      L('prince', 'Who are you?'),
      L('vishasura', 'Vishasura, an Asura. I have fought this war longer than your kingdom stood.'),
      L('vishasura', 'The Devas fight for Order, my kind for Chaos. Neither side ever wins.'),
      L('vishasura', 'Both will offer you blessings: lightning, fire, water, shadow. Power, at a price.'),
      L('vishasura', 'Take from the gods, take from the Asuras. Choose a side, or choose both.'),
      L('prince', 'I fight for no throne. Only for those who cannot fight.'),
      L('vishasura', 'Then begin at that shrine. The war will teach you the rest.'),
    ],
  },
  {
    id: 'vish-again-1', topics: ['vishasura-arrival', 'vishasura'], priority: 10, requires: { seen: ['vish-intro'] },
    lines: [L('vishasura', 'Back again? Death suits you less each time.')],
  },
  {
    id: 'vish-again-2', topics: ['vishasura-arrival', 'vishasura'], priority: 10, requires: { seen: ['vish-intro'] },
    lines: [L('vishasura', 'Gods and demons, prince. Different crowns, same hunger.')],
  },
  {
    id: 'vish-again-3', topics: ['vishasura-arrival', 'vishasura'], priority: 10, requires: { seen: ['vish-intro'] },
    lines: [L('vishasura', 'The shrine is waiting. Choose well, or at least choose quickly.')],
  },
  {
    id: 'vish-again-4', topics: ['vishasura-arrival', 'vishasura'], priority: 10, requires: { seen: ['vish-intro'] },
    lines: [L('vishasura', 'You died well, I am told. Try to live better.')],
  },
  // ---------------------------------------------------------------- the end of slice 1: the sealed gate
  {
    id: 'slice-end', topics: ['slice-end'], priority: 20, playOnce: true, sets: { sawGatekeeper: true },
    lines: [
      L('vishasura', 'Stop, prince. This gate is sealed.'),
      L('vishasura', 'Beyond it waits Lohapala, the Iron Gatekeeper of Tripura.'),
      L('prince', 'Then let him come.'),
      L('vishasura', 'Not yet. Go back to Yama and grow stronger. Until next time.'),
    ],
  },
  {
    id: 'slice-end-again', topics: ['slice-end'], priority: 10, requires: { seen: ['slice-end'] },
    lines: [L('vishasura', 'The gate still holds, and so does its keeper. Until next time, prince.')],
  },
]);

/** A story record read back from the save (always well-formed). */
export function loadStory(save) {
  const raw = save?.get?.('story', null);
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    seen: Array.isArray(s.seen) ? s.seen.filter((x) => typeof x === 'string') : [],
    flags: s.flags && typeof s.flags === 'object' ? { ...s.flags } : {},
    runs: Number.isFinite(s.runs) ? s.runs : 0,
    plays: s.plays && typeof s.plays === 'object' ? { ...s.plays } : {},
    n: Number.isFinite(s.n) ? s.n : 0,
  };
}

/** Do a record's requirements hold for story state `s` ({ seen: Set|array, flags, runs })? */
export function eligible(rec, s) {
  const seen = s.seen instanceof Set ? s.seen : new Set(s.seen || []);
  if (rec.playOnce && seen.has(rec.id)) return false;
  const q = rec.requires || {};
  const flags = s.flags || {};
  const runs = s.runs || 0;
  if ((q.flagsTrue || []).some((f) => !flags[f])) return false;
  if ((q.flagsFalse || []).some((f) => flags[f])) return false;
  if (q.minRuns != null && runs < q.minRuns) return false;
  if (q.maxRuns != null && runs > q.maxRuns) return false;
  if ((q.seen || []).some((id) => !seen.has(id))) return false;
  if ((q.notSeen || []).some((id) => seen.has(id))) return false;
  return true;
}

const matches = (rec, key) => rec.id === key || rec.topic === key || (rec.topics || []).includes(key);

/** The record to play for an id or topic, or null. */
export function selectDialogue(records, key, s) {
  let best = null;
  const plays = s.plays || {};
  const rank = (r) => (plays[r.id] == null ? -1 : plays[r.id]);
  for (const r of records) {
    if (!matches(r, key) || !eligible(r, s)) continue;
    if (!best || r.priority > best.priority || (r.priority === best.priority && rank(r) < rank(best))) best = r;
  }
  return best;
}

export function fillText(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

/**
 * The conversation player behind ctx.dialogue.
 * deps: { records, save, emit, openMenu, closeMenu, menu() -> current menu name, runs() -> runs started, vars() -> template values,
 *         onLine(line), onEnd(record, skipped) }
 */
export function createDialogue(deps = {}) {
  const { records = DIALOGUE, save = null, emit = () => {}, openMenu = () => {}, closeMenu = () => {}, menu = () => null, runs = null, vars = () => ({}), onLine = null, onEnd = null } = deps;
  const story = loadStory(save);
  let active = null; // { rec, index, resolve }
  let current = null;

  const view = () => ({ seen: new Set(story.seen), flags: story.flags, runs: runs ? runs() : story.runs, plays: story.plays });
  const persist = () => save?.set?.('story', story);

  function show() {
    const { rec, index } = active;
    const line = rec.lines[index];
    const sp = SPEAKERS[line.speaker] || { id: line.speaker, name: line.speaker, portrait: line.speaker };
    current = { id: rec.id, speaker: sp.id, name: sp.name, portrait: sp.portrait, text: fillText(line.text, vars()), index, total: rec.lines.length };
    emit('dialogue:line', { ...current });
    onLine?.(current);
  }

  function finish(skipped) {
    const { rec, resolve } = active;
    active = null;
    current = null;
    if (!story.seen.includes(rec.id)) story.seen.push(rec.id);
    story.n += 1;
    story.plays[rec.id] = story.n;
    if (runs) story.runs = runs();
    for (const [k, v] of Object.entries(rec.sets || {})) story.flags[k] = v;
    persist();
    if (menu() === 'dialogue') closeMenu();
    emit('dialogue:end', { id: rec.id, skipped });
    onEnd?.(rec, skipped);
    resolve(rec.id);
  }

  return {
    story,
    records,
    get current() {
      return current;
    },
    get playing() {
      return !!active;
    },
    /** The record play(key) would choose now (no side effects). */
    select: (key) => selectDialogue(records, key, view()),
    /** Play a conversation by record id or topic; resolves with the record id when it ends (null when nothing was eligible or busy). */
    play(key, { force = false } = {}) {
      if (active) return Promise.resolve(null);
      const rec = force ? records.find((r) => r.id === key) : selectDialogue(records, key, view());
      if (!rec || !rec.lines?.length) return Promise.resolve(null);
      return new Promise((resolve) => {
        active = { rec, index: 0, resolve };
        openMenu('dialogue');
        emit('dialogue:start', { id: rec.id, total: rec.lines.length, speakers: [...new Set(rec.lines.map((l) => l.speaker))] });
        show();
      });
    },
    next() {
      if (!active) return;
      active.index += 1;
      if (active.index >= active.rec.lines.length) finish(false);
      else show();
    },
    skip() {
      if (active) finish(true);
    },
    flag: (name) => !!story.flags[name],
    setFlags(obj) {
      Object.assign(story.flags, obj);
      persist();
    },
    seen: (id) => story.seen.includes(id),
    setRuns(n) {
      story.runs = n;
      persist();
    },
  };
}
