// Eternal Wars audio (AUDIO agent): voice limiting. A heavy hit can fire a dozen events in one step; these keep the sound to a
// fixed number of simultaneous voices (stealing the least important, oldest one) and drop repeats of one sound within a short window.
// PURE (time is passed in): unit-tested in voices.test.js.

/**
 * A pool of at most `max` voices. acquire({ priority, now, dur, stop }) -> a voice id, or 0 when every playing voice matters more.
 * When full, the lowest-priority voice (oldest among equals) whose priority is <= the newcomer's is stolen: its `stop(now)` runs.
 */
export function createVoicePool(max = 16) {
  const live = []; // { id, priority, start, end, stop }
  let nextId = 1;
  let cap = Math.max(1, max | 0);
  const stats = { played: 0, stolen: 0, rejected: 0 };

  function prune(now) {
    for (let i = live.length - 1; i >= 0; i--) if (live[i].end <= now) live.splice(i, 1);
  }

  function steal(now) {
    let v = -1;
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      if (v < 0 || a.priority < live[v].priority || (a.priority === live[v].priority && a.start < live[v].start)) v = i;
    }
    return v;
  }

  return {
    stats,
    get max() {
      return cap;
    },
    set max(n) {
      cap = Math.max(1, n | 0);
    },
    acquire({ priority = 1, now = 0, dur = 0.5, stop = null } = {}) {
      prune(now);
      while (live.length >= cap) {
        const v = steal(now);
        if (v < 0 || live[v].priority > priority) {
          stats.rejected++;
          return 0;
        }
        const [gone] = live.splice(v, 1);
        stats.stolen++;
        try {
          gone.stop?.(now);
        } catch {
          /* a stopped node */
        }
      }
      const id = nextId++;
      live.push({ id, priority, start: now, end: now + Math.max(0.01, dur), stop });
      stats.played++;
      return id;
    },
    release(id) {
      const i = live.findIndex((v) => v.id === id);
      if (i >= 0) live.splice(i, 1);
    },
    active(now) {
      prune(now);
      return live.length;
    },
    clear(now = 0) {
      for (const v of live.splice(0)) {
        try {
          v.stop?.(now);
        } catch {
          /* gone */
        }
      }
    },
  };
}

/**
 * Per-sound rate limits: rules[key] = { window (s), burst (sounds per window) }. allow(key, now) -> bool.
 * A key without a rule always passes.
 */
export function createThrottle(rules = {}) {
  const seen = new Map(); // key -> { start, count }
  const dropped = {};
  return {
    dropped,
    allow(key, now) {
      const r = rules[key];
      if (!r) return true;
      let s = seen.get(key);
      if (!s || now - s.start >= r.window || now < s.start) {
        s = { start: now, count: 0 };
        seen.set(key, s);
      }
      if (s.count >= r.burst) {
        dropped[key] = (dropped[key] || 0) + 1;
        return false;
      }
      s.count++;
      return true;
    },
    reset() {
      seen.clear();
    },
  };
}
