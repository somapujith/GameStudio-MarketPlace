// A texture atlas for the street's painted faces on the flat tiers (min, lite): the shopfronts and the upper storeys across the road, and the hoardings
// and blade signs, are each their own canvas texture and material (one draw call each: ~18 in view). On the floor tiers they are composited into ONE
// atlas (and one emissive atlas for the night lights), so each group is one material and one draw call: same paint, same night glow, at the resolution
// the floor tiers draw them at (`scale`, 0.5: a 5 m shopfront is ~120-250 px on screen there).
//
//   const atlas = createSignAtlas([{ key, map, emis? }, ...], { scale: 0.5 })   // null without a DOM or without canvas sources (tests: the old path)
//   atlas.remap(geometry, key)       // the geometry's uv (0..1 over the face) moved into the key's cell
//   atlas.map / atlas.emis           // CanvasTextures (sRGB, mipmapped)
//   atlas.redraw()                   // re-composite from the sources (their text is repainted when the web fonts arrive)
//
// Cells are packed in rows (tallest first) with a gutter of stretched edge colour around each, so a lower mip level never pulls in a neighbour's paint.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

const canvasOf = (tex) => {
  const img = tex?.image;
  return img && typeof img.getContext === 'function' && img.width > 0 && img.height > 0 ? img : null;
};

/** Row packing of { w, h } boxes into a strip `width` wide: returns { cells: [{ x, y, w, h }] (input order), height }. Pure. */
export function packRows(boxes, width, gutter = 0) {
  const order = boxes.map((b, i) => i).sort((a, b) => boxes[b].h - boxes[a].h || a - b);
  const cells = new Array(boxes.length);
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const i of order) {
    const w = boxes[i].w + 2 * gutter;
    const h = boxes[i].h + 2 * gutter;
    if (x > 0 && x + w > width) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    cells[i] = { x: x + gutter, y: y + gutter, w: boxes[i].w, h: boxes[i].h };
    x += w;
    rowH = Math.max(rowH, h);
  }
  return { cells, height: y + rowH };
}

/** The uv transform of a cell: u' = u0 + u * su, v' = v0 + v * sv (a canvas texture is flipped on upload: canvas row 0 is v = 1). Pure. */
export function cellUv(cell, W, H) {
  return { u0: cell.x / W, su: cell.w / W, v0: 1 - (cell.y + cell.h) / H, sv: cell.h / H };
}

export function createSignAtlas(items, { scale = 0.5, gutter = 6, emissive = true, anisotropy = 4 } = {}) {
  if (typeof document === 'undefined' || !items.length) return null;
  const src = items.map((it) => ({ key: it.key, map: canvasOf(it.map), emis: emissive ? canvasOf(it.emis) : null }));
  if (src.some((s) => !s.map)) return null;
  // the layout in SOURCE pixels (the maps' own sizes), the canvases at `scale`
  const boxes = src.map((s) => ({ w: s.map.width, h: s.map.height }));
  const total = boxes.reduce((a, b) => a + (b.w + 2 * gutter) * (b.h + 2 * gutter), 0);
  const widest = Math.max(...boxes.map((b) => b.w + 2 * gutter));
  const width = Math.max(widest, Math.ceil(Math.sqrt(total) / 64) * 64);
  const { cells, height } = packRows(boxes, width, gutter);
  const W = Math.max(1, Math.round(width * scale));
  const H = Math.max(1, Math.round(height * scale));
  const make = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const mapCanvas = make(W, H);
  const emisCanvas = emissive && src.some((s) => s.emis) ? make(Math.max(1, Math.round(W / 2)), Math.max(1, Math.round(H / 2))) : null;
  const tex = (c) => {
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    return t;
  };
  const map = tex(mapCanvas);
  const emis = emisCanvas ? tex(emisCanvas) : null;
  const byKey = new Map();
  for (let i = 0; i < src.length; i++) byKey.set(src[i].key, cellUv(cells[i], width, height));
  const paint = (canvas, pick, fill) => {
    const g = canvas.getContext('2d');
    const k = canvas.width / width;
    g.fillStyle = fill;
    g.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < src.length; i++) {
      const img = pick(src[i]);
      if (!img) continue;
      const c = cells[i];
      // the gutter: the face stretched a little under itself (its edge colours), then the face
      g.drawImage(img, (c.x - gutter) * k, (c.y - gutter) * k, (c.w + 2 * gutter) * k, (c.h + 2 * gutter) * k);
      g.drawImage(img, c.x * k, c.y * k, c.w * k, c.h * k);
    }
  };
  const redraw = () => {
    paint(mapCanvas, (s) => s.map, '#000');
    map.needsUpdate = true;
    if (emisCanvas) {
      paint(emisCanvas, (s) => s.emis, '#000');
      emis.needsUpdate = true;
    }
  };
  redraw();
  return {
    map,
    emis,
    size: { w: W, h: H },
    has: (key) => byKey.has(key),
    /** Moves `geometry`'s uv (0..1 over the face) into the cell of `key`. Returns the geometry. */
    remap(geometry, key) {
      const t = byKey.get(key);
      const uv = geometry?.attributes?.uv;
      if (!t || !uv) return geometry;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, t.u0 + uv.getX(i) * t.su, t.v0 + uv.getY(i) * t.sv);
      uv.needsUpdate = true;
      return geometry;
    },
    redraw,
    dispose() {
      map.dispose();
      emis?.dispose();
    },
  };
}
