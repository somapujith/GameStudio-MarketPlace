// Eternal Wars audio (AUDIO agent): the Indian classical colour of the procedural music. Swaras, ragas, melodic phrases and talas.
// PURE: no Web Audio, no DOM, no Math.random (a seeded `rand` is passed in). Unit-tested in theory.test.js.

/** Semitones above Sa. Lower case = komal (flat), M = tivra (sharp) Ma. */
export const SWARA = Object.freeze({ S: 0, r: 1, R: 2, g: 3, G: 4, m: 5, M: 6, P: 7, d: 8, D: 9, n: 10, N: 11 });

/**
 * The ragas the game uses. scale: the swaras of the raga; nyas: resting notes a phrase may end on; skipUp: notes jumped over when
 * climbing (Yaman and Todi rise past Pa); andolan: notes sung with a slow, wide oscillation (the flute widens its vibrato on them).
 */
export const RAGAS = Object.freeze({
  // the title: Bhairav, a solemn dawn raga (komal Re and Dha), majestic and devotional
  bhairav: Object.freeze({ scale: ['S', 'r', 'G', 'm', 'P', 'd', 'N'], nyas: ['S', 'm', 'P', 'd'], skipUp: [], andolan: ['r', 'd'] }),
  // the hall of Yama: Yaman, calm and ceremonial (all natural notes but tivra Ma)
  yaman: Object.freeze({ scale: ['S', 'R', 'G', 'M', 'P', 'D', 'N'], nyas: ['S', 'G', 'P', 'N'], skipUp: ['P'], andolan: [] }),
  // Paataala: Todi, dark and tense (komal Re, Ga, Dha and tivra Ma)
  todi: Object.freeze({ scale: ['S', 'r', 'g', 'M', 'P', 'd', 'N'], nyas: ['S', 'g', 'd'], skipUp: ['P'], andolan: ['r', 'g', 'd'] }),
});

/** Semitones of a swara in an octave (0 = the middle octave of the theme, -1 = mandra, 1 = taar). */
export const semiOf = (swara, octave = 0) => {
  const s = SWARA[swara];
  if (s === undefined) throw new Error(`unknown swara ${swara}`);
  return s + 12 * octave;
};

/** Frequency of a note `semis` semitones above Sa. */
export const freqOf = (sa, semis) => sa * 2 ** (semis / 12);

/** The octave transposition of `f` closest to `target` (a tabla's Sa near its natural pitch). */
export function nearestOctave(f, target) {
  if (!(f > 0) || !(target > 0)) return f;
  const k = Math.round(Math.log2(target / f));
  return f * 2 ** k;
}

/** Every note of the raga from octave `lowOct` to `highOct`, plus the Sa above: [{ swara, semi }] sorted by pitch. */
export function degrees(raga, lowOct = -1, highOct = 1) {
  const out = [];
  for (let o = lowOct; o <= highOct; o++) for (const sw of raga.scale) out.push({ swara: sw, semi: semiOf(sw, o) });
  out.push({ swara: 'S', semi: 12 * (highOct + 1) });
  return out;
}

const nearestIndex = (deg, semi) => {
  let best = 0;
  for (let i = 1; i < deg.length; i++) if (Math.abs(deg[i].semi - semi) < Math.abs(deg[best].semi - semi)) best = i;
  return best;
};

/**
 * One melodic phrase: a walk over the raga's notes (mostly steps, some leaps, climbing past `skipUp`), ending on a resting note (nyas).
 * density 0..1: 0 = long, slow notes (alap-like), 1 = short, busy notes. Returns [{ swara, semi, len (grid units), glide, andolan }].
 */
export function makePhrase(rand, raga, { low = -5, high = 14, start = 0, density = 0.3, maxNotes = 7 } = {}) {
  const deg = degrees(raga, -1, 1).filter((d) => d.semi >= low && d.semi <= high);
  if (!deg.length) return [];
  const pick = (arr) => arr[Math.floor(rand() * arr.length) % arr.length];
  const lens = density >= 0.66 ? [1, 1, 1, 2, 2, 3] : density >= 0.33 ? [1, 2, 2, 3, 4] : [2, 3, 4, 4, 6];
  let i = nearestIndex(deg, start);
  let dir = rand() < 0.5 ? 1 : -1;
  const count = 2 + Math.floor(rand() * Math.max(1, maxNotes - 2));
  const notes = [];
  const note = (d, len, glide) => ({ swara: d.swara, semi: d.semi, len, glide, andolan: raga.andolan.includes(d.swara) });
  for (let k = 0; k < count; k++) {
    if (rand() < 0.3) dir = -dir;
    if (i <= 0) dir = 1;
    if (i >= deg.length - 1) dir = -1;
    i = Math.max(0, Math.min(deg.length - 1, i + dir * (rand() < 0.8 ? 1 : 2)));
    if (dir > 0 && raga.skipUp.includes(deg[i].swara) && i < deg.length - 1) i++;
    notes.push(note(deg[i], pick(lens), rand() < 0.35));
  }
  // land on the nearest resting note, held
  let end = -1;
  for (let j = 0; j < deg.length; j++) {
    if (!raga.nyas.includes(deg[j].swara)) continue;
    if (end < 0 || Math.abs(j - i) < Math.abs(end - i)) end = j;
  }
  if (end >= 0) notes.push(note(deg[end], Math.max(...lens) + (density < 0.33 ? 2 : 1), true));
  return notes;
}

// ---------------------------------------------------------------- tala (rhythm cycles) for the synthesized tabla

/** Talas: beats per cycle and the theka (the bols, one per beat). */
export const TALAS = Object.freeze({
  keherwa: Object.freeze({ beats: 8, bols: ['dha', 'ge', 'na', 'ti', 'na', 'ke', 'dhi', 'na'] }),
  teentaal: Object.freeze({
    beats: 16,
    bols: ['dha', 'dhin', 'dhin', 'dha', 'dha', 'dhin', 'dhin', 'dha', 'dha', 'tin', 'tin', 'ta', 'ta', 'dhin', 'dhin', 'dha'],
  }),
  dadra: Object.freeze({ beats: 6, bols: ['dha', 'dhi', 'na', 'dha', 'tu', 'na'] }),
});

/** Bol -> the synthesized strokes that make it: ge = the bass drum (bayan) open, ke = bayan closed, na/tin = treble (dayan), te = a dead slap. */
export const BOL_STROKES = Object.freeze({
  dha: ['ge', 'na'], dhi: ['ge', 'tin'], dhin: ['ge', 'tin'], ge: ['ge'], na: ['na'], ta: ['na'], tin: ['tin'], tu: ['tin'],
  ti: ['te'], te: ['te'], ke: ['ke'], ka: ['ke'],
});

/** Every stroke kind the tabla can play (buffers are made for each). 'thom' is the mridangam's deep stroke on sam. */
export const STROKES = Object.freeze(['ge', 'ke', 'na', 'tin', 'te', 'thom']);

const TIRAKITA = ['te', 'te', 'ke', 'na']; // ti-ra-ki-ta, the run into sam

/**
 * Strokes to play at grid step `step` of a tala subdivided `sub` times per beat, at density level 0..3:
 * 0 silence; 1 the theka on alternate beats; 2 the full theka + a filler before each half; 3 fillers on every off-beat,
 * a tirakita run into sam and the mridangam's 'thom' on sam.
 */
export function strokesAt(tala, step, sub, level) {
  if (!tala || level <= 0) return [];
  const beat = Math.floor(step / sub) % tala.beats;
  const off = ((step % sub) + sub) % sub;
  if (off === 0) {
    if (level === 1 && beat % 2 === 1) return [];
    const s = BOL_STROKES[tala.bols[beat]] || [];
    return beat === 0 && level >= 3 ? [...s, 'thom'] : s;
  }
  const half = sub >= 2 && off === Math.floor(sub / 2);
  if (level >= 3 && beat === tala.beats - 1 && sub >= 4) return [TIRAKITA[off % 4]];
  if (level >= 3 && half) return [beat % 2 === 0 ? 'te' : 'ke'];
  if (level >= 2 && half && beat % 4 === 3) return ['ke'];
  return [];
}

/** The number of strokes in one full cycle (tests, and a quick feel for how busy a level is). */
export function strokesPerCycle(tala, sub, level) {
  let n = 0;
  for (let i = 0; i < tala.beats * sub; i++) n += strokesAt(tala, i, sub, level).length;
  return n;
}

/** A small seeded PRNG (mulberry32), so the music is reproducible and never touches the game's own random streams. */
export function prng(seed = 1) {
  let s = seed >>> 0 || 0x2545f491;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
