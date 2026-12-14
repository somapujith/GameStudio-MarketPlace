// floor-cpu timeline (sync body for lowspec --ab, one variant, --rounds 1 --leg 60): per second of the window, the rendered frames (mean / max ms), the
// scene's own sections (scene.debug.profile), the long animation frames by script (who filled the frame), customers, draw calls, the people / crowd loading.
(() => {
  const D = window.__tiffin.scene.debug; const X = window.__lsExtra = window.__lsExtra || {}; X.tl = [];
  const L = window.__ls; let n0 = L.rt.length;
  const loafs = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) loafs.push(e); }).observe({ type: 'long-animation-frame', buffered: false }); } catch {}
  D.profile.start();
  const iv = setInterval(() => {
    const p = D.profile.stop(); D.profile.start();
    const rt = L.rt; const n1 = rt.length; const dts = []; for (let i = Math.max(1, n0); i < n1; i++) dts.push(rt[i] - rt[i - 1]); n0 = n1;
    const mean = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length); const mx = Math.max(0, ...dts);
    const by = {};
    for (const e of loafs.splice(0)) for (const s of e.scripts || []) { const k = (s.invokerType || '') + ':' + (s.sourceFunctionName || s.invoker || '?'); by[k] = (by[k] || 0) + s.duration; }
    const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => k + '=' + Math.round(v));
    const st = window.__tiffin.session && window.__tiffin.session.state;
    const pl = D.people; const cr = D.street && D.street.crowd;
    const sec = {}; if (p && p.ms) for (const [k, v] of Object.entries(p.ms)) if (v >= 0.3) sec[k] = +v.toFixed(1);
    X.tl.push({ t: +((performance.now() - L.t0) / 1000).toFixed(0), n: dts.length, mean: +mean.toFixed(1), max: Math.round(mx), sec, loaf: top.join(' '),
      cust: st ? st.customers.filter((c) => c.st !== 'left').length : -1, calls: D.gfx.renderer.info.render.calls, scale: D.gfx.scale,
      ppl: pl && pl.stats ? pl.stats.uploads + '/' + pl.stats.files : '', crowd: cr && cr.stats ? (cr.stats.readyAt ? 'ready' : cr.stats.bakeFrames) : '' });
  }, 1000);
  X.stopTl = () => clearInterval(iv);
})();
