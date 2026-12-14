// in-page: all depth-program cache keys at the start, then wait for late ones and diff them token by token against the nearest existing one
const R = gfx.renderer;
const keysNow = () => R.info.programs.filter((p) => /^depth/.test(String(p.cacheKey)) || /depth/.test(p.name || '')).map((p) => ({ id: p.id, key: String(p.cacheKey) }));
const before = keysNow();
const t0 = performance.now();
while (performance.now() - t0 < ((args && args.sec) || 40) * 1000 && scene.debug.reveal.count === 0) await h.sleep(250);
const after = keysNow().filter((k) => !before.some((b) => b.id === k.id));
const diff = after.map((a) => {
  const ta = a.key.split(',');
  let best = null;
  for (const b of before) {
    const tb = b.key.split(',');
    const d = [];
    for (let i = 0; i < Math.max(ta.length, tb.length); i++) if (ta[i] !== tb[i]) d.push(`${i}:${tb[i]}->${ta[i]}`);
    if (!best || d.length < best.d.length) best = { id: b.id, d };
  }
  return { id: a.id, nearest: best && best.id, diffs: best && best.d.slice(0, 20), len: ta.length };
});
return { before: before.map((b) => b.key.split(',').length), n: before.length, diff, late: scene.debug.reveal.late };
