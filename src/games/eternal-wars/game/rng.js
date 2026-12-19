// Seeded random numbers (mulberry32). Pure: no Math.random anywhere in sim/ or run/.
//   const rng = createRng(1234); rng() -> [0,1); rng.int(a, b) -> a..b inclusive; rng.pick(arr); rng.fork('sim') -> an independent stream
export function createRng(seed = 1) {
  let s = seed >>> 0 || 0x9e3779b9;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = () => next();
  rng.int = (a, b) => a + Math.floor(next() * (b - a + 1));
  rng.range = (a, b) => a + next() * (b - a);
  rng.pick = (arr) => arr[Math.floor(next() * arr.length)];
  rng.chance = (p) => next() < p;
  rng.seed = () => s;
  rng.fork = (label = '') => {
    let h = s ^ 0x85ebca6b;
    for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193) >>> 0;
    return createRng(h >>> 0);
  };
  return rng;
}
