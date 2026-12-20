// The hurtbox overlay (COMBAT agent, dev / ?debug only): draws on the floor what the sim tests blows against, so what the blade
// visibly covers can be checked against what hits.
//   - every enemy's hurtbox parts (sim/hurtbox.js): body cyan, shield gold, arm orange; its movement circle as a faint grey ring
//   - the prince's body circle (white)
//   - each blow's shape for a few frames after its active frame: the swing's sector / box / circle (red), the special's circle
//   - each hit's contact point (a cross: white = landed, gold = blocked, magenta = critical)
//   - projectiles' circles, enemy telegraph shapes (violet)
// Toggle: F9 (in dev or with ?debug), or window.__eternalwars.debug.combat.hitboxes(on). Costs nothing while off (one flag check per frame).
// Wired by render/view.js with one call: attachHitboxes({ scene, ctx }).
import * as THREE from 'three';
import { partsOf } from '../sim/hurtbox.js';

const SEG = 40; // points per circle
const MAXP = 72; // points per line
const Y = 0.06; // just above the floor
const SHOW = 0.3; // s a blow's shape stays on screen
const COLORS = { body: 0x3fe0ff, shield: 0xffc640, arm: 0xff8a3d, blades: 0xff8a3d, move: 0x8a8a8a, prince: 0xffffff, swing: 0xff3b3b, special: 0xff6b1a, hit: 0xffffff, blocked: 0xffd700, crit: 0xff40ff, proj: 0x9dff6b, tele: 0xb070ff };

export function attachHitboxes({ scene, ctx }) {
  if (typeof window === 'undefined') return null;
  if (!(import.meta.env?.DEV || /[?&]debug\b/.test(window.location?.search || ''))) return null;
  const group = new THREE.Group();
  group.name = 'ew-debug-hitboxes';
  group.renderOrder = 1000;
  group.visible = false;
  scene.add(group);
  const mats = new Map();
  const matOf = (color, opacity = 1) => {
    const k = `${color}:${opacity}`;
    let m = mats.get(k);
    if (!m) {
      m = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
      mats.set(k, m);
    }
    return m;
  };
  const pool = [];
  let used = 0;
  function line(color, opacity = 1) {
    let l = pool[used];
    if (!l) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
      l = new THREE.Line(g, matOf(color));
      l.frustumCulled = false;
      l.renderOrder = 1000;
      pool.push(l);
      group.add(l);
    }
    used++;
    l.material = matOf(color, opacity);
    l.visible = true;
    l.geometry.setDrawRange(0, 0);
    return l;
  }
  function setPts(l, pts, n) {
    const a = l.geometry.attributes.position.array;
    for (let i = 0; i < n; i++) {
      a[i * 3] = pts[i * 2];
      a[i * 3 + 1] = Y;
      a[i * 3 + 2] = pts[i * 2 + 1];
    }
    l.geometry.attributes.position.needsUpdate = true;
    l.geometry.setDrawRange(0, n);
  }
  const pts = new Float32Array(MAXP * 2);
  function circle(x, z, r, color, opacity = 1) {
    for (let i = 0; i <= SEG; i++) {
      const t = (i / SEG) * Math.PI * 2;
      pts[i * 2] = x + Math.cos(t) * r;
      pts[i * 2 + 1] = z + Math.sin(t) * r;
    }
    setPts(line(color, opacity), pts, SEG + 1);
  }
  function sector(x, z, fx, fz, R, half, color, opacity = 1) {
    const base = Math.atan2(fz, fx);
    let n = 0;
    pts[n++] = x;
    pts[n++] = z;
    const steps = Math.max(4, Math.min(MAXP - 3, Math.round((half * 2 * SEG) / (Math.PI * 2)) + 2));
    for (let i = 0; i <= steps; i++) {
      const t = base - half + (i / steps) * half * 2;
      pts[n++] = x + Math.cos(t) * R;
      pts[n++] = z + Math.sin(t) * R;
    }
    pts[n++] = x;
    pts[n++] = z;
    setPts(line(color, opacity), pts, n / 2);
  }
  function rect(x, z, fx, fz, a0, a1, w, color, opacity = 1) {
    const lx = -fz;
    const lz = fx;
    const hw = w / 2;
    const c = [[a0, -hw], [a1, -hw], [a1, hw], [a0, hw], [a0, -hw]];
    for (let i = 0; i < 5; i++) {
      pts[i * 2] = x + fx * c[i][0] + lx * c[i][1];
      pts[i * 2 + 1] = z + fz * c[i][0] + lz * c[i][1];
    }
    setPts(line(color, opacity), pts, 5);
  }
  function cross(x, z, s, color) {
    pts[0] = x - s;
    pts[1] = z - s;
    pts[2] = x + s;
    pts[3] = z + s;
    setPts(line(color), pts, 2);
    pts[0] = x - s;
    pts[1] = z + s;
    pts[2] = x + s;
    pts[3] = z - s;
    setPts(line(color), pts, 2);
  }

  // blows and contacts seen lately: { kind, t, ...shape }
  const recent = [];
  const offEv = ctx.on((type, d) => {
    if (!group.visible || !d) return;
    if (type === 'swing') {
      recent.push({ kind: 'swing', t: 0, shape: d.shape, x: d.x, z: d.z, fx: d.fx, fz: d.fz, range: d.range, arc: d.arc, w: d.w, r: d.r, ahead: d.ahead, near: d.near });
    } else if (type === 'slam') {
      recent.push({ kind: 'special', t: 0, shape: 'circle', x: d.x, z: d.z, fx: 0, fz: 1, r: d.r, ahead: 0 });
    } else if (type === 'burst') {
      recent.push({ kind: 'special', t: 0, shape: 'circle', x: d.x, z: d.z, fx: 0, fz: 1, r: d.r, ahead: 0 });
    } else if (type === 'hit' && d.target === 'enemy' && Number.isFinite(d.hx)) {
      recent.push({ kind: 'hit', t: 0, x: d.hx, z: d.hz, color: d.blocked ? COLORS.blocked : d.crit ? COLORS.crit : COLORS.hit });
    }
    if (recent.length > 64) recent.splice(0, recent.length - 64);
  });

  // F9 toggles it (debug builds only: the hooks exist only in dev or with ?debug)
  const onKey = (e) => {
    if (e.code !== 'F9' || !window.__eternalwars) return;
    e.preventDefault();
    const st = ctx.sim?.state;
    if (st) st.debugHitboxes = !st.debugHitboxes;
  };
  window.addEventListener('keydown', onKey);

  const lerp = (a, b, t) => a + (b - a) * t;
  const P = { x: 0, z: 0 };
  const offFrame = ctx.addFrame((dt, alpha) => {
    const st = ctx.sim?.state;
    const on = !!st?.debugHitboxes;
    group.visible = on;
    if (!on) {
      recent.length = 0;
      return;
    }
    used = 0;
    const p = st.player;
    if (p) circle(lerp(p.px, p.x, alpha), lerp(p.pz, p.z, alpha), p.r, COLORS.prince, 0.9);
    for (const e of st.enemies) {
      if (!e.alive) continue;
      const ex = lerp(e.px, e.x, alpha);
      const ez = lerp(e.pz, e.z, alpha);
      circle(ex, ez, e.r, COLORS.move, 0.35);
      const parts = partsOf(e);
      for (const part of parts) {
        P.x = ex + e.fx * part.a + e.fz * part.c;
        P.z = ez + e.fz * part.a - e.fx * part.c;
        circle(P.x, P.z, part.r, COLORS[part.name] ?? COLORS.body, e.spawn < 1 ? 0.35 : 1);
      }
      // its facing
      pts[0] = ex;
      pts[1] = ez;
      pts[2] = ex + e.fx * 0.9;
      pts[3] = ez + e.fz * 0.9;
      setPts(line(COLORS.move, 0.8), pts, 2);
      const tg = e.telegraph;
      if (tg) {
        if (tg.shape === 'circle') circle(tg.x, tg.z, tg.r, COLORS.tele, 0.8);
        else if (tg.shape === 'line') rect(tg.x, tg.z, tg.fx, tg.fz, 0, tg.len, tg.w, COLORS.tele, 0.8);
        else if (tg.shape === 'cone') sector(tg.x, tg.z, tg.fx, tg.fz, tg.r, tg.arc / 2, COLORS.tele, 0.8);
      }
    }
    for (const pr of st.projectiles) circle(lerp(pr.px, pr.x, alpha), lerp(pr.pz, pr.z, alpha), pr.r, COLORS.proj, 0.9);
    const show = st.debugHitboxHold || SHOW;
    for (let i = recent.length - 1; i >= 0; i--) {
      const b = recent[i];
      b.t += dt;
      if (b.t > (b.kind === 'hit' ? show * 1.6 : show)) {
        recent.splice(i, 1);
        continue;
      }
      const o = 1 - b.t / (show * 1.7);
      if (b.kind === 'hit') cross(b.x, b.z, 0.14, b.color);
      else if (b.shape === 'rect') rect(b.x, b.z, b.fx, b.fz, b.near || 0, b.range, b.w, COLORS.swing, o);
      else if (b.shape === 'circle') circle(b.x + b.fx * (b.ahead || 0), b.z + b.fz * (b.ahead || 0), b.r, b.kind === 'special' ? COLORS.special : COLORS.swing, o);
      else if (b.shape === 'arc') sector(b.x, b.z, b.fx, b.fz, b.range, b.arc / 2, COLORS.swing, o);
    }
    for (let i = used; i < pool.length; i++) pool[i].visible = false;
  });

  const handle = {
    dispose() {
      offEv?.();
      offFrame?.();
      window.removeEventListener('keydown', onKey);
      scene.remove(group);
      for (const l of pool) l.geometry.dispose();
      for (const m of mats.values()) m.dispose();
    },
  };
  // the game disposes its systems on the way out: clean up with it
  ctx.addSystem?.({ update() {}, dispose: () => handle.dispose() });
  return handle;
}
