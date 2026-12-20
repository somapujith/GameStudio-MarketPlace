// Procedural painted textures (WORLD agent), drawn once in code on a 2D canvas: no image files, no network.
//   brushTexture()          256 px tileable: R = short criss-cross brush strokes (top faces), G = vertical streaks (walls)
//   floorTexture(spec)      the painted floor of a room: slabs, grout, cracks, stains, a faded mandala (Paataala) or black stone with brass
//                           inlay (the hall). Mapped over the floor's bounds plus a margin (see floorUv in arena/geometry.js).
import * as THREE from 'three';

/** A small deterministic PRNG (mulberry32): the same room always paints the same. */
export function prng(seed = 1) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const makeCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

let brush = null;
/** The shared brush texture (cached for the page). */
export function brushTexture() {
  if (brush) return brush;
  const S = 256;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const r = prng(7);
  // R channel: short strokes in two directions on a mid grey; G channel: vertical streaks. Drawn separately then merged.
  const layer = (draw) => {
    const lc = makeCanvas(S, S);
    const lg = lc.getContext('2d');
    lg.fillStyle = 'rgb(128,128,128)';
    lg.fillRect(0, 0, S, S);
    draw(lg);
    return lg.getImageData(0, 0, S, S).data;
  };
  const wrapStroke = (lg, x, y, fn) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(lg, x + ox, y + oy);
  };
  const strokes = layer((lg) => {
    for (let i = 0; i < 520; i++) {
      const x = r() * S;
      const y = r() * S;
      const len = 10 + r() * 26;
      const ang = (r() < 0.5 ? 0.6 : -0.7) + (r() - 0.5) * 0.5;
      const v = Math.round(128 + (r() - 0.5) * 150);
      lg.strokeStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
      lg.lineWidth = 2 + r() * 5;
      lg.lineCap = 'round';
      wrapStroke(lg, x, y, (gg, px, py) => {
        gg.beginPath();
        gg.moveTo(px, py);
        gg.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
        gg.stroke();
      });
    }
  });
  const streaks = layer((lg) => {
    for (let i = 0; i < 260; i++) {
      const x = r() * S;
      const y = r() * S;
      const len = 18 + r() * 60;
      const v = Math.round(128 + (r() - 0.5) * 130);
      lg.strokeStyle = `rgba(${v},${v},${v},${0.2 + r() * 0.35})`;
      lg.lineWidth = 2 + r() * 6;
      wrapStroke(lg, x, y, (gg, px, py) => {
        gg.beginPath();
        gg.moveTo(px, py);
        gg.lineTo(px + (r() - 0.5) * 6, py + len);
        gg.stroke();
      });
    }
    // a few horizontal block joints
    for (let i = 0; i < 9; i++) {
      const y = r() * S;
      lg.strokeStyle = 'rgba(60,60,60,0.35)';
      lg.lineWidth = 2;
      lg.beginPath();
      lg.moveTo(0, y);
      lg.lineTo(S, y + (r() - 0.5) * 4);
      lg.stroke();
    }
  });
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S * 4; i += 4) {
    img.data[i] = strokes[i];
    img.data[i + 1] = streaks[i];
    img.data[i + 2] = 128;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  brush = new THREE.CanvasTexture(c);
  brush.wrapS = brush.wrapT = THREE.RepeatWrapping;
  brush.colorSpace = THREE.NoColorSpace;
  brush.anisotropy = 2;
  brush.needsUpdate = true;
  return brush;
}

const hex = (h, a = 1) => {
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const shadeHex = (h, k, r = 0) => {
  const n = parseInt(h.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k + r)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

/** Irregular slabs on a grid: rows of `cell` m, some merged in pairs, rows offset (a laid stone floor). World rects { x0, z0, x1, z1 }. */
export function slabLayout(rect, cell, rnd) {
  const out = [];
  let row = 0;
  for (let z = rect.z0; z < rect.z1 - 1e-6; z += cell, row++) {
    let x = rect.x0 - (row % 2 ? cell * 0.5 : 0);
    while (x < rect.x1 - 1e-6) {
      const w = cell * (rnd() < 0.3 ? 2 : 1);
      out.push({ x0: x, z0: z, x1: Math.min(x + w, rect.x1 + cell), z1: z + cell });
      x += w;
    }
  }
  return out;
}

/**
 * The painted floor of a room. spec = { realm, seed, rect: {x0, z0, x1, z1} (world metres the texture covers), size (px), mandala: {x, z, r} | null,
 * inlay: bool (the hall's brass lines), pool: {x, z, r} | null }. Returns a THREE.CanvasTexture (sRGB).
 */
export function floorTexture(spec) {
  const { realm = 'paataala', seed = 1, rect, size = 1024, mandala = null, pool = null } = spec;
  const hall = realm === 'hall';
  const W = rect.x1 - rect.x0;
  const D = rect.z1 - rect.z0;
  const aspect = W / D;
  const cw = aspect >= 1 ? size : Math.round(size * aspect);
  const ch = aspect >= 1 ? Math.round(size / aspect) : size;
  const c = makeCanvas(cw, ch);
  const g = c.getContext('2d');
  const r = prng(seed);
  const px = cw / W; // pixels per metre
  const X = (x) => (x - rect.x0) * px;
  const Z = (z) => (z - rect.z0) * px;

  const pal = hall
    ? { base: '#2a2236', slab: ['#30283e', '#282034', '#362c46', '#251e30'], grout: '#120e18', crack: '#100c16', stain: '#4a3458', light: '#7a6a9a', motif: '#e0ac48' }
    : { base: '#6b4a72', slab: ['#74507a', '#6a466f', '#7c5784', '#634368', '#82607f'], grout: '#3a2440', crack: '#2c1a33', stain: '#4a2d52', light: '#a27c9a', motif: '#e0a560' };

  g.fillStyle = pal.base;
  g.fillRect(0, 0, cw, ch);

  // slabs: each its own tone, a lighter worn top edge, a dark grout line
  const cell = hall ? 2.5 : 1.9;
  for (const s of slabLayout(rect, cell, r)) {
    const col = pal.slab[Math.floor(r() * pal.slab.length)];
    const k = 0.8 + r() * 0.38;
    g.fillStyle = shadeHex(col, k);
    g.fillRect(X(s.x0), Z(s.z0), (s.x1 - s.x0) * px, (s.z1 - s.z0) * px);
    // a few broad brush strokes inside the slab
    for (let i = 0; i < 3; i++) {
      g.strokeStyle = shadeHex(col, 0.8 + r() * 0.45, 0) + '';
      g.globalAlpha = 0.18 + r() * 0.15;
      g.lineWidth = px * (0.25 + r() * 0.35);
      g.lineCap = 'round';
      const sx = X(s.x0 + r() * (s.x1 - s.x0));
      const sz = Z(s.z0 + r() * (s.z1 - s.z0));
      g.beginPath();
      g.moveTo(sx, sz);
      g.lineTo(sx + (r() - 0.3) * px * 1.2, sz + (r() - 0.5) * px * 0.5);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.strokeStyle = hex(pal.light, hall ? 0.18 : 0.25);
    g.lineWidth = Math.max(1, px * 0.05);
    g.beginPath();
    g.moveTo(X(s.x0) + 2, Z(s.z0) + 2);
    g.lineTo(X(s.x1) - 2, Z(s.z0) + 2);
    g.stroke();
    g.strokeStyle = pal.grout;
    g.lineWidth = Math.max(1.5, px * (hall ? 0.05 : 0.08));
    g.strokeRect(X(s.x0), Z(s.z0), (s.x1 - s.x0) * px, (s.z1 - s.z0) * px);
  }

  // stains and worn patches (soft radial blots)
  for (let i = 0; i < (hall ? 10 : 22); i++) {
    const x = X(rect.x0 + r() * W);
    const z = Z(rect.z0 + r() * D);
    const rad = px * (1 + r() * 3.5);
    const gr = g.createRadialGradient(x, z, 0, x, z, rad);
    const dark = r() < 0.6;
    gr.addColorStop(0, hex(dark ? pal.stain : pal.light, dark ? 0.35 : 0.16));
    gr.addColorStop(1, hex(dark ? pal.stain : pal.light, 0));
    g.fillStyle = gr;
    g.fillRect(x - rad, z - rad, rad * 2, rad * 2);
  }

  // the faded mandala (Paataala) or the brass inlay (hall)
  if (mandala) drawMandala(g, X(mandala.x), Z(mandala.z), mandala.r * px, pal.motif, hall ? 0.85 : 0.34, r);
  if (hall) drawInlay(g, rect, X, Z, px, pal.motif, pool);

  // cracks: jittered polylines with a light lip
  for (let i = 0; i < (hall ? 8 : 26); i++) {
    let x = X(rect.x0 + r() * W);
    let z = Z(rect.z0 + r() * D);
    let a = r() * Math.PI * 2;
    const n = 4 + Math.floor(r() * 7);
    g.strokeStyle = pal.crack;
    g.lineWidth = Math.max(1, px * 0.05);
    g.beginPath();
    g.moveTo(x, z);
    for (let k = 0; k < n; k++) {
      a += (r() - 0.5) * 1.4;
      x += Math.cos(a) * px * (0.2 + r() * 0.5);
      z += Math.sin(a) * px * (0.2 + r() * 0.5);
      g.lineTo(x, z);
    }
    g.stroke();
  }

  // speckle (grit)
  for (let i = 0; i < (size > 1024 ? 9000 : 4000); i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? hex('#000000', 0.12) : hex(pal.light, 0.1);
    const s = 1 + r() * 2;
    g.fillRect(r() * cw, r() * ch, s, s);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A faded mandala: rings, a lotus of petals, a ring of small motifs and rays. (cx, cz, R in canvas px.) */
function drawMandala(g, cx, cz, R, color, alpha, r) {
  g.save();
  g.translate(cx, cz);
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.fillStyle = color;
  const lw = Math.max(1.5, R * 0.018);
  const ring = (rad, w = lw) => {
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, rad, 0, Math.PI * 2);
    g.stroke();
  };
  ring(R);
  ring(R * 0.93, lw * 0.6);
  ring(R * 0.62);
  ring(R * 0.25);
  // outer petals (16) and inner lotus petals (8)
  const petals = (n, r0, r1, wid, off = 0) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + off;
      g.save();
      g.rotate(a);
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(r0, 0);
      g.quadraticCurveTo((r0 + r1) / 2, -wid, r1, 0);
      g.quadraticCurveTo((r0 + r1) / 2, wid, r0, 0);
      g.stroke();
      g.restore();
    }
  };
  petals(16, R * 0.62, R * 0.92, R * 0.09);
  petals(8, R * 0.25, R * 0.6, R * 0.12, Math.PI / 8);
  petals(8, R * 0.08, R * 0.25, R * 0.06);
  // dots between the rings
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    g.beginPath();
    g.arc(Math.cos(a) * R * 0.965, Math.sin(a) * R * 0.965, lw * 1.2, 0, Math.PI * 2);
    g.fill();
  }
  // worn away in patches: erase soft blots
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) {
    const x = (r() - 0.5) * R * 2;
    const z = (r() - 0.5) * R * 2;
    const rad = R * (0.08 + r() * 0.2);
    const gr = g.createRadialGradient(x, z, 0, x, z, rad);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - rad, z - rad, rad * 2, rad * 2);
  }
  g.restore();
}

/** The hall's brass inlay: a border band inset from the floor's bounds, diagonal lattice lines and a ring around the pool. */
function drawInlay(g, rect, X, Z, px, color, pool) {
  g.save();
  g.strokeStyle = color;
  g.globalAlpha = 0.75;
  const lw = Math.max(1.5, px * 0.07);
  g.lineWidth = lw;
  const inset = 3.2;
  const x0 = X(rect.x0 + inset);
  const z0 = Z(rect.z0 + inset);
  const x1 = X(rect.x1 - inset);
  const z1 = Z(rect.z1 - inset);
  g.strokeRect(x0, z0, x1 - x0, z1 - z0);
  g.lineWidth = lw * 0.6;
  g.strokeRect(x0 + px * 0.35, z0 + px * 0.35, x1 - x0 - px * 0.7, z1 - z0 - px * 0.7);
  // lotus diamonds along the band
  g.globalAlpha = 0.6;
  const step = px * 2.5;
  for (let x = x0 + step; x < x1 - step * 0.5; x += step) {
    for (const z of [z0 + px * 0.17, z1 - px * 0.17]) diamond(g, x, z, px * 0.28);
  }
  // a wide lattice of thin lines between
  g.globalAlpha = 0.22;
  g.lineWidth = lw * 0.45;
  const cell = px * 5;
  for (let x = x0 - (z1 - z0); x < x1; x += cell) {
    g.beginPath();
    g.moveTo(x, z0);
    g.lineTo(x + (z1 - z0), z1);
    g.stroke();
    g.beginPath();
    g.moveTo(x + (z1 - z0), z0);
    g.lineTo(x, z1);
    g.stroke();
  }
  if (pool) {
    g.globalAlpha = 0.8;
    g.lineWidth = lw;
    for (const k of [1.35, 1.6, 2.2]) {
      g.beginPath();
      g.arc(X(pool.x), Z(pool.z), pool.r * px * k, 0, Math.PI * 2);
      g.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      diamond(g, X(pool.x) + Math.cos(a) * pool.r * px * 1.9, Z(pool.z) + Math.sin(a) * pool.r * px * 1.9, px * 0.22);
    }
  }
  g.restore();
}

function diamond(g, x, z, s) {
  g.beginPath();
  g.moveTo(x, z - s);
  g.lineTo(x + s * 0.7, z);
  g.lineTo(x, z + s);
  g.lineTo(x - s * 0.7, z);
  g.closePath();
  g.stroke();
}
