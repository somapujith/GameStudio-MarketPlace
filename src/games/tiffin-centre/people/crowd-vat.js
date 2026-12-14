// Vertex-animation textures (VAT) for the street crowd: the layout of the baked frames, the per-instance frame maths, the speed -> playback
// mapping that keeps the feet planted, and the GLSL that reads it all back. Pure (no three.js): unit-tested in node.
//
// Texture: RGBA32F, VAT_WIDTH texels a row. One texel per vertex per baked frame: (x, y, z, packed normal). Avatar `a` owns a block of
// frames[a] x V[a] texels starting at base[a]; frame f of that avatar starts at texel base + f * V. Its clips are runs of frames in the block.
// Instance data (a second, tiny RGBA32F texture, 2 texels an instance): (frameA0, frameA1, tA, wA) (frameB0, frameB1, tB, far):
// clip A at its two neighbouring frames and the blend between them, the same for clip B (a cross-fade: the shader mixes B into A by 1 - wA).
export const VAT_WIDTH = 2048;
export const VAT_SHIFT = 11; // log2(VAT_WIDTH): the shader splits a texel index with & and >>

// ---- normals packed into one float32: octahedral, 12 + 12 bits (integers below 2^24 are exact) -------------------------------------------------------
const Q = 4095;
export function octPack(x, y, z) {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z);
  if (!(l > 0)) return 2048 * 4096 + 2048;
  let u = x / l;
  let v = y / l;
  if (z < 0) {
    const ou = u;
    u = (1 - Math.abs(v)) * (ou >= 0 ? 1 : -1);
    v = (1 - Math.abs(ou)) * (v >= 0 ? 1 : -1);
  }
  const qu = Math.round((u * 0.5 + 0.5) * Q);
  const qv = Math.round((v * 0.5 + 0.5) * Q);
  return qu * 4096 + qv;
}

export function octUnpack(p, out = [0, 0, 0]) {
  const qu = Math.floor(p / 4096);
  const qv = p - qu * 4096;
  const ex = (qu / Q) * 2 - 1;
  const ey = (qv / Q) * 2 - 1;
  let x = ex;
  let y = ey;
  const z = 1 - Math.abs(ex) - Math.abs(ey);
  const t = Math.max(-z, 0);
  x += x >= 0 ? -t : t;
  y += y >= 0 ? -t : t;
  const l = Math.hypot(x, y, z) || 1;
  out[0] = x / l;
  out[1] = y / l;
  out[2] = z / l;
  return out;
}

// ---- how many frames a clip gets --------------------------------------------------------------------------------------------------------------------
/**
 * Baked frames for a clip of `dur` seconds: `fps` frames a second (the tier's crowdFrames for locomotion, half of it for idles), at least 6 and at most
 * `max`. A looping clip's frames sample [0, dur) (frame n would equal frame 0); a one-shot samples [0, dur] inclusive.
 */
export function framesFor(dur, fps, { loop = true, max = 64, min = 6 } = {}) {
  const n = Math.round(Math.max(0, dur) * fps) + (loop ? 0 : 1);
  return Math.max(min, Math.min(max, n));
}

/** Sample time of baked frame k of a clip. */
export function frameTime(clip, k) {
  return clip.loop ? (k * clip.dur) / clip.frames : (k * clip.dur) / Math.max(1, clip.frames - 1);
}

/**
 * The texture layout: `entries` = [{ id, V, clips: [{ name, frames, dur, loop, speed }] }] -> { width, height, texels, avatars: [{ id, V, base, frames,
 * clips: { name: { start, frames, dur, loop, speed } } }] }. Blocks are consecutive; every block starts where the last ended.
 */
export function planLayout(entries, width = VAT_WIDTH) {
  let texels = 0;
  const avatars = entries.map(({ id, V, clips }) => {
    const base = texels;
    let f = 0;
    const table = {};
    for (const c of clips) {
      table[c.name] = { name: c.name, start: f, frames: c.frames, dur: c.dur, loop: c.loop !== false, speed: c.speed || 0 };
      f += c.frames;
    }
    texels += f * V;
    return { id, V, base, frames: f, clips: table };
  });
  const height = Math.max(1, Math.ceil(texels / width));
  if (texels >= 1 << 24) throw new Error('crowd-vat: more than 2^24 texels (the shader indexes them with floats)');
  return { width, height, texels, avatars };
}

/** Bytes of the VAT texture for a layout (RGBA32F). */
export const layoutBytes = (layout) => layout.width * layout.height * 16;

// ---- per instance, per frame ------------------------------------------------------------------------------------------------------------------------
/**
 * The two baked frames around clip phase `phase` (cycles: 0..1 is one loop; a one-shot clamps) and the blend between them. `nearest` (the far LOD)
 * snaps to one frame: one texture fetch instead of two in the shader.
 */
export function framePair(clip, phase, out = { f0: 0, f1: 0, t: 0 }, nearest = false) {
  const n = clip.frames;
  if (clip.loop) {
    const p = phase - Math.floor(phase);
    const x = p * n;
    let i = Math.floor(x);
    if (i >= n) i = 0;
    const t = x - Math.floor(x);
    if (nearest) {
      const k = t >= 0.5 ? (i + 1) % n : i;
      out.f0 = out.f1 = clip.start + k;
      out.t = 0;
    } else {
      out.f0 = clip.start + i;
      out.f1 = clip.start + ((i + 1) % n);
      out.t = t;
    }
    return out;
  }
  const p = Math.min(Math.max(phase, 0), 1);
  const x = p * (n - 1);
  const i = Math.min(Math.floor(x), n - 2);
  const t = Math.min(1, x - i);
  if (nearest) {
    out.f0 = out.f1 = clip.start + (t >= 0.5 ? i + 1 : i);
    out.t = 0;
  } else {
    out.f0 = clip.start + i;
    out.f1 = clip.start + i + 1;
    out.t = t;
  }
  return out;
}

// ---- walking without sliding -------------------------------------------------------------------------------------------------------------------------
/**
 * A locomotion clip (in place) covers `speed * dur` metres of ground per cycle at its natural rate. Walking at `v` m/s the cycle advances `v / stride`
 * cycles a second, which keeps the planted foot still on the ground. Returns cycles per second (0 for a non-locomotion clip or v = 0).
 */
export function cycleRate(clip, v) {
  const stride = (clip.speed || 0) * clip.dur;
  return stride > 1e-4 ? Math.max(0, v) / stride : 0;
}

/**
 * The gait for a ground speed: among the locomotion clips (`speed` > 0), the one whose natural speed is nearest in RATIO (a slow walk played fast looks
 * wrong sooner than a walk played a little slow). Hysteresis: the current clip is kept while its playback rate stays within [0.78, 1.28].
 */
export function pickGait(gaits, v, current = null) {
  if (current && current.speed > 0) {
    const r = v / current.speed;
    if (r >= 0.78 && r <= 1.28) return current;
  }
  let best = null;
  let bestD = Infinity;
  for (const g of gaits) {
    if (!(g.speed > 0)) continue;
    const d = Math.abs(Math.log(Math.max(1e-3, v) / g.speed));
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

// ---- GLSL ---------------------------------------------------------------------------------------------------------------------------------------------
// Injected into MeshStandardMaterial with BatchedMesh (USE_BATCHING): the instance id comes from the batch's indirect index.
export const VAT_PARS = /* glsl */ `
attribute vec3 vatRef; // (vertex index in its avatar, the avatar's vertex count, the avatar's first texel)
uniform highp sampler2D vatTex;
uniform highp sampler2D vatInst;
vec3 vatN;
vec3 vatP;
vec4 vatFetch(int f) {
  int idx = int(vatRef.z) + f * int(vatRef.y) + int(vatRef.x);
  return texelFetch(vatTex, ivec2(idx & ${VAT_WIDTH - 1}, idx >> ${VAT_SHIFT}), 0);
}
vec3 vatNormal(float p) {
  float qu = floor(p * (1.0 / 4096.0));
  float qv = p - qu * 4096.0;
  vec2 e = vec2(qu, qv) * (2.0 / 4095.0) - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-n.z, 0.0);
  n.xy += mix(vec2(t), vec2(-t), step(vec2(0.0), n.xy));
  return normalize(n);
}
void vatSample(float inst) {
  int i = int(inst) * 2;
  int size = textureSize(vatInst, 0).x;
  vec4 a = texelFetch(vatInst, ivec2(i % size, i / size), 0);
  vec4 b = texelFetch(vatInst, ivec2((i + 1) % size, (i + 1) / size), 0);
  vec4 p0 = vatFetch(int(a.x));
  vec3 pos = p0.xyz;
  vec3 nrm = vatNormal(p0.w);
  if (a.z > 0.0) {
    vec4 p1 = vatFetch(int(a.y));
    pos = mix(pos, p1.xyz, a.z);
    nrm = mix(nrm, vatNormal(p1.w), a.z);
  }
  if (a.w < 1.0) {
    vec4 q0 = vatFetch(int(b.x));
    vec3 posB = q0.xyz;
    vec3 nrmB = vatNormal(q0.w);
    if (b.z > 0.0) {
      vec4 q1 = vatFetch(int(b.y));
      posB = mix(posB, q1.xyz, b.z);
      nrmB = mix(nrmB, vatNormal(q1.w), b.z);
    }
    pos = mix(posB, pos, a.w);
    nrm = mix(nrmB, nrm, a.w);
  }
  vatP = pos;
  vatN = normalize(nrm);
}
`;

// replaces #include <beginnormal_vertex> (after batching_vertex, so the batch's instance id is known)
export const VAT_BEGIN_NORMAL = /* glsl */ `
#ifdef USE_BATCHING
  vatSample(getIndirectIndex(gl_DrawID));
#else
  vatSample(0.0);
#endif
  vec3 objectNormal = vatN;
#ifdef USE_TANGENT
  vec3 objectTangent = vec3(tangent.xyz);
#endif
`;

// replaces #include <begin_vertex>
export const VAT_BEGIN = /* glsl */ `
  vec3 transformed = vatP;
#ifdef USE_ALPHAHASH
  vPosition = vec3(position);
#endif
`;
