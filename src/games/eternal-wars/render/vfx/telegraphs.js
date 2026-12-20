// Eternal Wars (vfx): enemy attack telegraphs as crisp painted floor marks (one instanced mesh, one draw call), OUTLINE FIRST: each wind-up is
// a THIN red outline (a constant ~1.5 px on screen whatever the zoom, signed-distance anti-aliased, a dark rim outside it for the busy painted
// floors) of the exact shape that will be hit: a circle, a line (the spear's throw) or a cone (the dancer's slash). The timing reads from the
// outline itself, never from a fill: the part of it the wind-up has reached turns thicker and brighter (a circle closes from its front round
// both sides, a line or cone fills from the attacker outward) while a thin sweep line runs out to the edge; the last 15 % throbs hotter with a
// breath of wash. When the blow lands the mark flashes and snaps away in 0.14 s. Shapes come from enemy.telegraph
// { shape, x, z, fx, fz, r, len, w, arc, t } (sim/enemies.js).
import * as THREE from 'three';
import { coneAngle } from './shapes.js';

const STRIDE = 16;
export const TELE = Object.freeze({ cap: 16, after: 0.14, y: 0.035, margin: 0.2 });

const VERT = /* glsl */ `
attribute vec4 b0; // x, z, fx, fz
attribute vec4 b1; // r, len, w, half-angle
attribute vec4 b2; // t, alpha, shape (0 circle 1 line 2 cone), hot
attribute vec4 b3; // local quad bounds: minX, maxX, minZ, maxZ
uniform float floorY;
varying vec2 vP;
varying vec4 vS;
varying vec4 vT;
void main() {
  vec2 l = vec2(mix(b3.x, b3.y, position.x + 0.5), mix(b3.z, b3.w, position.y + 0.5));
  // local +z = the facing (fx, fz); local +x = (fz, -fx)  (rotYFor convention)
  vec3 w = vec3(b0.x + l.x * b0.w + l.y * b0.z, floorY, b0.y - l.x * b0.z + l.y * b0.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  vP = l;
  vS = b1;
  vT = b2;
}`;

const FRAG = /* glsl */ `
uniform vec3 edgeColor;
uniform vec3 fillColor;
uniform vec3 hotColor;
varying vec2 vP;
varying vec4 vS;
varying vec4 vT;
float sdBox(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}
void main() {
  float shape = vT.z;
  float r = vS.x;
  float d;
  float prog;
  if (shape < 0.5) {
    d = length(vP) - r;
    prog = length(vP) / max(r, 1e-3);
  } else if (shape < 1.5) {
    d = sdBox(vP - vec2(0.0, vS.y * 0.5), vec2(vS.z * 0.5, vS.y * 0.5));
    prog = vP.y / max(vS.y, 1e-3);
  } else {
    // a pie of radius r and half-angle a around +z (Inigo Quilez's sdPie)
    vec2 c = vec2(sin(vS.w), cos(vS.w));
    vec2 q = vec2(abs(vP.x), vP.y);
    float l = length(q) - r;
    float m = length(q - c * clamp(dot(q, c), 0.0, r));
    d = max(l, m * sign(c.y * q.x - c.x * q.y));
    prog = length(vP) / max(r, 1e-3);
  }
  float px = max(fwidth(d), 1e-4); // metres per pixel
  float t = vT.x;
  float hot = min(vT.w, 1.0);
  float landed = step(1.5, vT.w);
  float inside = clamp(0.5 - d / px, 0.0, 1.0);
  // how far round the outline the wind-up has run: a circle closes from its front round both sides to the back, a line or a cone
  // fills from the attacker outward
  float s = shape < 0.5 ? abs(atan(vP.x, vP.y)) / 3.14159265 : clamp(prog, 0.0, 1.0);
  float ps = max(fwidth(s), 1e-4);
  float lit = clamp((t - s) / ps + 0.5, 0.0, 1.0) * step(0.01, t);
  // the outline: a thin crisp line, thicker and brighter where the wind-up has reached, throbbing in the last 15 %
  float w = mix(0.85, 1.3, lit) + hot * 0.55;
  float line = clamp(w + 0.5 - abs(d) / px, 0.0, 1.0);
  // a big ring (a boss's area, r >= 3.5 m) is drawn as painted dashes round its edge, solid where the wind-up has reached
  if (shape < 0.5 && r >= 3.5) {
    float u = fract(atan(vP.x, vP.y) / 6.2831853 * floor(r * 7.0));
    float fu = max(fwidth(u), 1e-4);
    float dash = smoothstep(0.0, fu, u) * (1.0 - smoothstep(0.62 - fu, 0.62, u));
    line *= max(dash, lit);
  }
  // a dark rim just outside it keeps it readable over a busy painted floor
  float rim = clamp(1.0 - abs(d / px - (w + 1.6)) / 1.1, 0.0, 1.0) * (1.0 - line);
  // the sweep: a thin line running out from the attacker (a ring growing inside a circle) to the outline as t -> 1
  float pp = max(fwidth(prog), 1e-4);
  float front = inside * clamp(0.9 - abs(prog - t) / pp, 0.0, 1.0) * step(0.02, t) * step(t, 0.985);
  // no fill while it winds up: only a breath of it in the last beat, and a flash when the blow lands (after: alpha falls to 0)
  float wash = inside * (hot * (0.05 + 0.04 * sin(t * 60.0)) + landed * 0.28);
  float a = max(max(line * mix(0.7, 1.0, lit), front * 0.8), max(wash, rim * 0.5));
  vec3 col = mix(fillColor, edgeColor, max(line, front));
  col = mix(col, hotColor, hot * 0.5 * line);
  col = mix(col, vec3(0.08, 0.01, 0.02), rim * (1.0 - max(line, front)));
  a *= vT.y;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}`;

/** The local quad bounds of a telegraph shape (metres, local frame: +z forward). Pure: writes [minX, maxX, minZ, maxZ] into out. */
export function teleBounds(shape, r, len, w, half, out) {
  const m = TELE.margin;
  if (shape === 1) {
    out[0] = -w / 2 - m;
    out[1] = w / 2 + m;
    out[2] = -m;
    out[3] = len + m;
  } else if (shape === 2) {
    const sx = half >= Math.PI / 2 ? r : Math.sin(half) * r;
    out[0] = -sx - m;
    out[1] = sx + m;
    out[2] = half > Math.PI / 2 ? -r - m : -m;
    out[3] = r + m;
  } else {
    out[0] = -r - m;
    out[1] = r + m;
    out[2] = -r - m;
    out[3] = r + m;
  }
  return out;
}

export function shapeCode(shape) {
  return shape === 'line' ? 1 : shape === 'cone' ? 2 : 0;
}

/** The cone's half-angle: the sim gives `arc` (full angle, radians); older payloads a width `w`. */
export function coneHalf(tg) {
  if (tg.arc > 0) return Math.min(Math.PI, tg.arc / 2);
  return coneAngle(tg) / 2;
}

export function createTelegraphs({ root }) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const arr = new Float32Array(TELE.cap * STRIDE);
  const ib = new THREE.InstancedInterleavedBuffer(arr, STRIDE, 1);
  ib.setUsage(THREE.DynamicDrawUsage);
  for (let k = 0; k < 4; k++) geo.setAttribute(`b${k}`, new THREE.InterleavedBufferAttribute(ib, 4, k * 4));
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    name: 'ew-telegraph',
    uniforms: {
      floorY: { value: TELE.y },
      edgeColor: { value: new THREE.Color('#ff2438') },
      fillColor: { value: new THREE.Color('#e0102a') },
      hotColor: { value: new THREE.Color('#ff8a5a') },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide, // the local quad's +y runs along +z on the floor: its face points down
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.name = 'ew-telegraphs';
  mesh.visible = false;
  root.add(mesh);

  // slots keyed by attacker id: the live shape, then a short after-flash once the telegraph is gone
  const slots = [];
  for (let i = 0; i < TELE.cap; i++) {
    slots.push({ id: null, seen: false, after: 0, x: 0, z: 0, fx: 0, fz: 1, r: 1, len: 0, w: 0, half: 0, shape: 0, t: 0 });
  }
  const bounds = new Float32Array(4);
  let n = 0;
  let warm = 0;

  function slotFor(id) {
    let free = null;
    let stale = null;
    for (const s of slots) {
      if (s.id === id) return s;
      if (s.id === null && !free) free = s;
      if (!s.seen && s.after <= 0 && !stale) stale = s;
    }
    return free || stale;
  }

  return {
    mesh,
    begin() {
      for (const s of slots) s.seen = false;
    },
    /** One live telegraph of entity e this frame. */
    show(e) {
      const tg = e.telegraph;
      const s = slotFor(e.id);
      if (!s) return;
      s.id = e.id;
      s.seen = true;
      s.after = TELE.after;
      s.shape = shapeCode(tg.shape);
      s.x = tg.x ?? e.x;
      s.z = tg.z ?? e.z;
      let fx = tg.fx ?? e.fx ?? 0;
      let fz = tg.fz ?? e.fz ?? 1;
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
      s.fx = s.shape === 0 ? 0 : fx;
      s.fz = s.shape === 0 ? 1 : fz;
      s.r = tg.r || 1.5;
      s.len = tg.len || 6;
      s.w = tg.w || 0.8;
      s.half = s.shape === 2 ? coneHalf(tg) : 0;
      s.t = Math.max(0, Math.min(1, tg.t || 0));
    },
    end(dt) {
      n = 0;
      for (const s of slots) {
        if (s.id === null) continue;
        let alpha = 1;
        let hot = s.t > 0.85 ? (s.t - 0.85) / 0.15 : 0;
        if (!s.seen) {
          s.after -= dt;
          if (s.after <= 0) {
            s.id = null;
            continue;
          }
          // the blow landed: a flash (hot 2 = landed), then gone
          s.t = 1;
          hot = 2;
          alpha = s.after / TELE.after;
        }
        teleBounds(s.shape, s.r, s.len, s.w, s.half, bounds);
        const o = n * STRIDE;
        arr[o] = s.x;
        arr[o + 1] = s.z;
        arr[o + 2] = s.fx;
        arr[o + 3] = s.fz;
        arr[o + 4] = s.r;
        arr[o + 5] = s.len;
        arr[o + 6] = s.w;
        arr[o + 7] = s.half;
        arr[o + 8] = s.t;
        arr[o + 9] = alpha;
        arr[o + 10] = s.shape;
        arr[o + 11] = hot;
        arr[o + 12] = bounds[0];
        arr[o + 13] = bounds[1];
        arr[o + 14] = bounds[2];
        arr[o + 15] = bounds[3];
        n++;
      }
      geo.instanceCount = n;
      // drawn empty for the first frames: the program compiles at load, not on the first wind-up
      mesh.visible = n > 0 || warm < 12;
      warm++;
      if (n) {
        ib.clearUpdateRanges();
        ib.addUpdateRange(0, n * STRIDE);
        ib.needsUpdate = true;
      }
    },
    count: () => n,
    clear() {
      for (const s of slots) s.id = null;
      n = 0;
      geo.instanceCount = 0;
      mesh.visible = false;
    },
    dispose() {
      root.remove(mesh);
      quad.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
