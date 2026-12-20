// Eternal Wars (ACTORS / vfx): fixed-capacity particle pools in typed arrays (PURE, no three), drawn by one InstancedMesh each.
// Spawning past capacity recycles the oldest particle; dead ones are swap-removed. No allocation after creation.

export function createPool(cap) {
  const f = () => new Float32Array(cap);
  const p = {
    cap,
    n: 0,
    x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(),
    age: f(), life: f(), size: f(), grow: f(), drag: f(), grav: f(), stretch: f(),
    r: f(), g: f(), b: f(), spin: f(),
    born: new Float64Array(cap),
    clock: 0,
  };
  return p;
}

const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'size', 'grow', 'drag', 'grav', 'stretch', 'r', 'g', 'b', 'spin', 'born'];

function copy(p, from, to) {
  for (let k = 0; k < FIELDS.length; k++) {
    const a = p[FIELDS[k]];
    a[to] = a[from];
  }
}

/**
 * Add one particle; returns its index. o: { x, y, z, vx, vy, vz, life, size, grow, drag, grav, stretch, r, g, b, spin } (missing = 0,
 * life defaults to 0.5, size to 0.1). When full, the oldest particle is replaced.
 */
export function spawn(p, x, y, z, vx, vy, vz, life, size, r, g, b, grow = 0, drag = 0, grav = 0, stretch = 0, spin = 0) {
  let i = p.n;
  if (i >= p.cap) {
    // recycle the oldest
    let oldest = 0;
    for (let k = 1; k < p.n; k++) if (p.born[k] < p.born[oldest]) oldest = k;
    i = oldest;
  } else p.n++;
  p.x[i] = x; p.y[i] = y; p.z[i] = z;
  p.vx[i] = vx; p.vy[i] = vy; p.vz[i] = vz;
  p.age[i] = 0; p.life[i] = life > 0 ? life : 0.5; p.size[i] = size || 0.1; p.grow[i] = grow;
  p.drag[i] = drag; p.grav[i] = grav; p.stretch[i] = stretch;
  p.r[i] = r; p.g[i] = g; p.b[i] = b; p.spin[i] = spin;
  p.born[i] = p.clock;
  p.clock += 1;
  return i;
}

/** Advance every particle by dt; remove the dead (swap with the last). */
export function stepPool(p, dt) {
  let i = 0;
  while (i < p.n) {
    p.age[i] += dt;
    if (p.age[i] >= p.life[i]) {
      p.n--;
      if (i !== p.n) copy(p, p.n, i);
      continue;
    }
    const d = p.drag[i] > 0 ? Math.exp(-p.drag[i] * dt) : 1;
    p.vx[i] *= d;
    p.vz[i] *= d;
    p.vy[i] = p.vy[i] * d - p.grav[i] * dt;
    p.x[i] += p.vx[i] * dt;
    p.y[i] += p.vy[i] * dt;
    p.z[i] += p.vz[i] * dt;
    if (p.y[i] < 0.02 && p.grav[i] > 0) {
      p.y[i] = 0.02;
      p.vy[i] *= -0.3;
      p.vx[i] *= 0.6;
      p.vz[i] *= 0.6;
    }
    i++;
  }
  return p.n;
}

/** 0..1 remaining life of particle i, for fades. */
export const remaining = (p, i) => 1 - p.age[i] / p.life[i];
