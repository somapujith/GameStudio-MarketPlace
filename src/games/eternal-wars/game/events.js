// A tiny synchronous event bus. on(fn) hears everything as fn(type, data); on(type, fn) hears one type as fn(data).
export function createEvents() {
  const all = new Set();
  const byType = new Map();
  return {
    emit(type, data = {}) {
      const list = byType.get(type);
      if (list) for (const fn of [...list]) safe(() => fn(data), type);
      for (const fn of [...all]) safe(() => fn(type, data), type);
    },
    on(typeOrFn, fn) {
      if (typeof typeOrFn === 'function') {
        all.add(typeOrFn);
        return () => all.delete(typeOrFn);
      }
      if (!byType.has(typeOrFn)) byType.set(typeOrFn, new Set());
      byType.get(typeOrFn).add(fn);
      return () => byType.get(typeOrFn)?.delete(fn);
    },
    clear() {
      all.clear();
      byType.clear();
    },
  };
}

function safe(fn, type) {
  try {
    fn();
  } catch (err) {
    console.error(`[eternal-wars] listener for "${type}" failed`, err);
  }
}
