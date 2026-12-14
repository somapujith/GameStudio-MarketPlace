// In-page long-frame attributor for `lowspec.mjs --inject scripts/perf/tf-floor-hitch.probe.js` (stream floor-hitch, docs/people/floor-hitch.md).
// Evaluated in the page at the reveal, right after lowspec's RECORDER (window.__ls exists). It records the anatomy of EVERY rendered frame without
// allocating per frame (typed arrays), so each frame over 33 ms can be explained afterwards:
//   - when the render call started / ended (gfx.render is wrapped, like the RECORDER does), so an interval between two renders splits into
//     the previous render, the gap after it (the rest of the rAF callback, other tasks: React, timers, GC, idle waiting on the GPU) and this frame's update;
//   - the main-thread ms of each update section before the render (scene.debug.profile, read every frame);
//   - the GL calls that upload, link, re-size or block (texImage / texSubImage / texStorage, bufferData, link / compile / program queries, render
//     buffer storage, readPixels / getError / getParameter / queries ...): ms per kind per frame, inside the render or outside it, and every single
//     call over 4 ms with its size;
//   - renderer.info deltas (programs, geometries, textures), the tier and the render scale, the live customers, the session tick, the crowd's state;
//   - long animation frames (LoAF: the scripts inside each frame over 50 ms) and long tasks;
//   - localStorage writes (the autosave), speechSynthesis.speak, decodeAudioData (when and how long);
//   - the JS heap (a drop of more than 1 MB between two frames is a GC).
// window.__fh.report(fromSec, toSec, overMs) -> { frames, long: [...], totals } (seconds after window.__ls.t0).
(() => {
  if (window.__fh) return true;
  const T = window.__tiffin;
  const d = T.scene.debug;
  const G = d.gfx;
  const R = G.renderer;
  const gl = R.getContext();
  const t0 = window.__ls ? window.__ls.t0 : performance.now();
  const N = 60000;
  const SECT = ['light', 'setLight', 'stall', 'street', 'rig', 'sync', 'fx', 'highlight', 'lightPool'];
  const KINDS = {
    tex: ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'generateMipmap', 'copyTexSubImage2D'],
    buf: ['bufferData', 'bufferSubData'],
    prog: ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation', 'getUniformBlockIndex'],
    rt: ['renderbufferStorage', 'renderbufferStorageMultisample', 'framebufferTexture2D', 'framebufferRenderbuffer', 'checkFramebufferStatus', 'blitFramebuffer', 'invalidateFramebuffer'],
    sync: ['readPixels', 'getError', 'finish', 'flush', 'getQueryParameter', 'getParameter', 'clientWaitSync', 'getSyncParameter', 'getBufferSubData'],
    del: ['deleteTexture', 'deleteBuffer', 'deleteProgram', 'deleteShader', 'deleteFramebuffer', 'deleteRenderbuffer', 'deleteVertexArray'],
  };
  const KN = Object.keys(KINDS);
  const SYNC = ['builds', 'lib', 'stations', 'ops', 'people', 'remove', 'cooks+hands']; // scene/sync.js profile parts (when the build has them)
  const syncProf = d.sync && d.sync.profile ? d.sync.profile : null;
  const TIERS = ['min', 'lite', 'low', 'medium', 'high'];
  const F = {
    rs: new Float64Array(N), re: new Float64Array(N), pre: new Float32Array(N), sec: new Float32Array(N * SECT.length),
    glk: new Float32Array(N * KN.length), glIn: new Float32Array(N), glOut: new Float32Array(N), syn: new Float32Array(N * SYNC.length),
    progs: new Int32Array(N), geos: new Int32Array(N), texs: new Int32Array(N), calls: new Int32Array(N), scale: new Float32Array(N), tier: new Int8Array(N),
    cust: new Int16Array(N), tick: new Int32Array(N), heap: new Float64Array(N), crowd: new Int8Array(N), switching: new Int8Array(N),
  };
  let n = 0;
  const acc = new Float64Array(KN.length);
  let accIn = 0;
  let accOut = 0;
  let inRender = false;
  const big = []; // [t, name, ms, info, inRender]
  const dims = (nm, a) => {
    try {
      if (nm === 'texImage2D') return a.length >= 9 ? `${a[3]}x${a[4]} f${a[2]}` : `${a[5]?.width}x${a[5]?.height} src`;
      if (nm === 'texSubImage2D') return a.length >= 9 ? `${a[4]}x${a[5]} @${a[2]},${a[3]}` : `${a[6]?.width}x${a[6]?.height} src`;
      if (nm === 'texStorage2D') return `${a[3]}x${a[4]} L${a[1]} f${a[2]}`;
      if (nm === 'texImage3D' || nm === 'texStorage3D') return `${a[3]}x${a[4]}x${a[5]}`;
      if (nm === 'bufferData') return `${typeof a[1] === 'number' ? a[1] : a[1]?.byteLength} B`;
      if (nm === 'bufferSubData') return `${a[2]?.byteLength} B`;
      if (nm === 'renderbufferStorageMultisample') return `${a[3]}x${a[4]} s${a[1]}`;
      if (nm === 'renderbufferStorage') return `${a[2]}x${a[3]}`;
      if (nm === 'getParameter' || nm === 'getProgramParameter' || nm === 'getQueryParameter') return `p${a[a.length - 1]}`;
    } catch {
      /* best effort */
    }
    return '';
  };
  KN.forEach((k, ki) => {
    for (const nm of KINDS[k]) {
      const f = gl[nm];
      if (typeof f !== 'function') continue;
      gl[nm] = function (...a) {
        const s = performance.now();
        try {
          return f.apply(gl, a);
        } finally {
          const e = performance.now() - s;
          acc[ki] += e;
          if (inRender) accIn += e;
          else accOut += e;
          if (e > 4 && big.length < 2000) big.push([+(s - t0).toFixed(1), nm, +e.toFixed(1), dims(nm, a), inRender ? 1 : 0]);
        }
      };
    }
  });
  // other main-thread work that can be long: storage writes (autosave), speech, audio decoding
  const misc = []; // [t, what, ms, info]
  try {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      const s = performance.now();
      try {
        return set.call(this, k, v);
      } finally {
        const e = performance.now() - s;
        if (misc.length < 4000) misc.push([+(s - t0).toFixed(1), 'setItem', +e.toFixed(2), `${k} ${String(v).length} ch`]);
      }
    };
  } catch {
    /* no storage */
  }
  try {
    const ss = window.speechSynthesis;
    if (ss && ss.speak) {
      const sp = ss.speak.bind(ss);
      ss.speak = (u) => {
        const s = performance.now();
        try {
          return sp(u);
        } finally {
          misc.push([+(s - t0).toFixed(1), 'speak', +(performance.now() - s).toFixed(2), String(u?.text || '').slice(0, 30)]);
        }
      };
    }
  } catch {
    /* no speech */
  }
  try {
    const AC = window.BaseAudioContext || window.AudioContext;
    const dec = AC.prototype.decodeAudioData;
    AC.prototype.decodeAudioData = function (...a) {
      const s = performance.now();
      const r = dec.apply(this, a);
      misc.push([+(s - t0).toFixed(1), 'decodeAudioData', +(performance.now() - s).toFixed(2), `${a[0]?.byteLength} B`]);
      return r;
    };
  } catch {
    /* no audio */
  }
  // long animation frames and long tasks
  const loaf = [];
  const lt = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (loaf.length > 3000) break;
        loaf.push({
          s: +(e.startTime - t0).toFixed(1), d: Math.round(e.duration), block: Math.round(e.blockingDuration || 0),
          render: e.renderStart ? +(e.renderStart - e.startTime).toFixed(1) : null, style: e.styleAndLayoutStart ? +(e.styleAndLayoutStart - e.startTime).toFixed(1) : null,
          scripts: (e.scripts || []).map((x) => ({ inv: String(x.invoker || '').slice(0, 60), type: x.invokerType, fn: x.sourceFunctionName, url: String(x.sourceURL || '').replace(/^.*\//, ''), pos: x.sourceCharPosition, s: +(x.startTime - t0).toFixed(1), d: Math.round(x.duration), forced: Math.round(x.forcedStyleAndLayoutDuration || 0) })),
        });
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch {
    /* no LoAF */
  }
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (lt.length < 3000) lt.push([+(e.startTime - t0).toFixed(1), Math.round(e.duration)]);
    }).observe({ entryTypes: ['longtask'] });
  } catch {
    /* no long tasks */
  }
  const live = () => {
    const st = T.session && T.session.state;
    if (!st) return 0;
    let c = 0;
    for (const x of st.customers) if (x.st !== 'left') c++;
    return c;
  };
  const CROWD = { off: 0, loading: 1, baking: 2, ready: 3, failed: 4 };
  // every program created after the install: when, and (at report time) which objects / materials draw with it
  const knownProgs = new Set((R.info.programs || []).map((p) => p.id));
  const newProgs = []; // { t, prog }
  let progCount = knownProgs.size;
  const mem = performance.memory;
  // the session's dispatch and the scene's state application: how long each call takes (they run between frames: the "gap")
  const timeCall = (obj, key, what) => {
    const f = obj && obj[key];
    if (typeof f !== 'function') return;
    obj[key] = function (...a) {
      const s = performance.now();
      try {
        return f.apply(this, a);
      } finally {
        const e = performance.now() - s;
        if (e > 2 && misc.length < 4000) misc.push([+(s - t0).toFixed(1), what, +e.toFixed(1), a[0] && a[0].type ? String(a[0].type) : '']);
      }
    };
  };
  timeCall(T.scene, 'setState', 'scene.setState');
  timeCall(T.session, 'dispatch', 'session.dispatch');
  d.profile.start();
  if (syncProf) syncProf.start();
  const orig = G.render;
  G.render = function (...a) {
    const s = performance.now();
    const p = d.profile.stop(); // the sections of this frame's update (the profile restarts below: its own 'render' lap is not used)
    const sp = syncProf ? syncProf.stop() : null;
    if (syncProf) syncProf.start();
    if (n < N && sp) for (let i = 0; i < SYNC.length; i++) F.syn[n * SYNC.length + i] = sp.ms[SYNC[i]] || 0;
    if (n < N) {
      F.rs[n] = s;
      let pre = 0;
      if (p) for (let i = 0; i < SECT.length; i++) {
        const v = p.ms[SECT[i]] || 0;
        F.sec[n * SECT.length + i] = v;
        pre += v;
      }
      F.pre[n] = pre;
      // the GL calls since the previous render started (that render + its tail + this frame's update)
      for (let i = 0; i < KN.length; i++) {
        F.glk[n * KN.length + i] = acc[i];
        acc[i] = 0;
      }
      F.glOut[n] = accOut;
      accOut = 0;
      const info = R.info;
      F.progs[n] = info.programs ? info.programs.length : 0;
      F.geos[n] = info.memory.geometries;
      F.texs[n] = info.memory.textures;
      F.scale[n] = +G.scale;
      F.tier[n] = TIERS.indexOf(G.quality);
      F.cust[n] = live();
      F.tick[n] = T.session && T.session.state ? T.session.state.tick | 0 : -1;
      F.heap[n] = mem ? mem.usedJSHeapSize : 0;
      const cr = d.street && d.street.crowd;
      F.crowd[n] = cr ? CROWD[cr.state] ?? 9 : -1;
      F.switching[n] = d.switching ? 1 : 0;
    }
    inRender = true;
    accIn = 0;
    try {
      return orig.apply(this, a);
    } finally {
      inRender = false;
      const pl = R.info.programs ? R.info.programs.length : 0;
      if (pl !== progCount) {
        progCount = pl;
        for (const p of R.info.programs) if (!knownProgs.has(p.id)) {
          knownProgs.add(p.id);
          newProgs.push({ t: +((s - t0) / 1000).toFixed(2), prog: p });
        }
      }
      if (n < N) {
        F.re[n] = performance.now();
        F.glIn[n] = accIn;
        F.calls[n] = R.info.render.calls;
        n++;
      }
      d.profile.start();
    }
  };
  const r1 = (x) => Math.round(x * 10) / 10;
  window.__fhSync = performance.now();
  try {
    console.timeStamp('fh-sync');
  } catch {
    /* no timeline */
  }
  window.__fh = {
    t0,
    get n() { return n; },
    /** Every interval between two renders over `overMs` whose end lies in [from, to) s after t0, explained. */
    report(from = 0, to = 1e9, overMs = 33.4) {
      const long = [];
      const totals = { frames: 0, gapMs: 0, renderMs: 0, preMs: 0, glInMs: 0, glOutMs: 0 };
      const secTot = new Float64Array(SECT.length);
      for (let k = 1; k < n; k++) {
        const t = (F.rs[k] - t0) / 1000;
        if (t < from || t >= to) continue;
        totals.frames++;
        const dt = F.rs[k] - F.rs[k - 1];
        const prevRender = F.re[k - 1] - F.rs[k - 1];
        const gap = F.rs[k] - F.pre[k] - F.re[k - 1];
        totals.gapMs += gap;
        totals.renderMs += prevRender;
        totals.preMs += F.pre[k];
        totals.glInMs += F.glIn[k - 1];
        totals.glOutMs += F.glOut[k];
        for (let i = 0; i < SECT.length; i++) secTot[i] += F.sec[k * SECT.length + i];
        if (dt <= overMs) continue;
        const secs = {};
        for (let i = 0; i < SECT.length; i++) {
          const v = F.sec[k * SECT.length + i];
          if (v >= 1) secs[SECT[i]] = r1(v);
        }
        const syncParts = {};
        for (let i = 0; i < SYNC.length; i++) {
          const v = F.syn[k * SYNC.length + i];
          if (v >= 1) syncParts[SYNC[i]] = r1(v);
        }
        if (Object.keys(syncParts).length) secs.syncParts = syncParts;
        const glk = {};
        for (let i = 0; i < KN.length; i++) {
          const v = F.glk[k * KN.length + i];
          if (v >= 0.5) glk[KN[i]] = r1(v);
        }
        const a = F.rs[k - 1];
        const b = F.rs[k];
        const tA = a - t0;
        const tB = b - t0;
        const scaleCh = [];
        for (let j = Math.max(1, k - 2); j <= k; j++) if (F.scale[j] !== F.scale[j - 1] || F.tier[j] !== F.tier[j - 1]) scaleCh.push(`${TIERS[F.tier[j - 1]]}@${r1(F.scale[j - 1] * 100) / 100}->${TIERS[F.tier[j]]}@${r1(F.scale[j] * 100) / 100}${j === k ? '' : ` (frame -${k - j})`}`);
        const heapDrop = F.heap[k - 1] - F.heap[k];
        long.push({
          t: +(tB / 1000).toFixed(2), dt: r1(dt), prevRender: r1(prevRender), gap: r1(gap), pre: r1(F.pre[k]), secs, gl: glk, glIn: r1(F.glIn[k - 1]), glOut: r1(F.glOut[k]),
          dProgs: F.progs[k] - F.progs[k - 1], dGeo: F.geos[k] - F.geos[k - 1], dTex: F.texs[k] - F.texs[k - 1], calls: F.calls[k - 1],
          scale: scaleCh.length ? scaleCh.join('; ') : null, tier: TIERS[F.tier[k]], sc: F.scale[k], dCust: F.cust[k] - F.cust[k - 1], cust: F.cust[k],
          tick: F.tick[k] !== F.tick[k - 1] ? `${F.tick[k - 1]}->${F.tick[k]}` : null, heapDropMB: heapDrop > 1e6 ? r1(heapDrop / 1e6) : null, crowd: F.crowd[k], switching: F.switching[k] || F.switching[k - 1] || null,
          bigGl: big.filter((x) => x[0] >= tA - 1 && x[0] < tB).slice(0, 8),
          misc: misc.filter((x) => x[0] >= tA - 1 && x[0] < tB && (x[2] > 0.5 || x[1] !== 'setItem')).slice(0, 8),
          loaf: loaf.filter((x) => x.s < tB && x.s + x.d > tA).map((x) => ({ ...x, scripts: x.scripts.filter((s) => s.d >= 3).slice(0, 6) })).slice(0, 3),
          longTasks: lt.filter((x) => x[0] < tB && x[0] + x[1] > tA).slice(0, 4),
          a: r1(tA), b: r1(tB),
        });
      }
      for (const k of Object.keys(totals)) if (k !== 'frames') totals[k] = r1(totals[k] / Math.max(1, totals.frames));
      totals.sections = Object.fromEntries(SECT.map((s, i) => [s, +(secTot[i] / Math.max(1, totals.frames)).toFixed(2)]));
      // who draws with each new program: the objects whose material's current program it is (scene traversal, report time only)
      const users = new Map();
      G.scene.traverse((o) => {
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) {
          const pr = R.properties.get(m);
          const progs = pr && pr.programs ? [...pr.programs.values()] : pr && pr.currentProgram ? [pr.currentProgram] : [];
          for (const p of progs) {
            if (!newProgs.some((x) => x.prog === p)) continue;
            const a = users.get(p) || [];
            if (a.length < 4) a.push(`${o.type}:${o.name || '?'} <${(o.parent && o.parent.name) || '?'}> mat ${m.type}:${m.name || '?'}${o.visible ? '' : ' (hidden)'}`);
            users.set(p, a);
          }
        }
      });
      const programs = newProgs.map((x) => ({ t: x.t, name: x.prog.name, key: String(x.prog.cacheKey || ''), users: users.get(x.prog) || [] }));
      return { t0, programs, frames: n, long, totals, misc: misc.filter((x) => x[2] > 2 || x[1] !== 'setItem').slice(0, 80), bigGl: big.slice(0, 200), loafCount: loaf.length, ltCount: lt.length, syncPerf: window.__fhSync };
    },
  };
  return true;
})();
