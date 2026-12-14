import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { cellUv, createSignAtlas, packRows } from './sign-atlas.js';

describe('sign atlas (the flat tiers: one material for the shop faces, one for the hoardings)', () => {
  it('packs boxes in rows, tallest first, never overlapping, inside the strip, each with its gutter', () => {
    const boxes = [{ w: 512, h: 352 }, { w: 512, h: 768 }, { w: 512, h: 352 }, { w: 256, h: 384 }, { w: 512, h: 256 }];
    const { cells, height } = packRows(boxes, 1100, 6);
    expect(cells).toHaveLength(boxes.length);
    cells.forEach((c, i) => {
      expect(c.w).toBe(boxes[i].w);
      expect(c.h).toBe(boxes[i].h);
      expect(c.x).toBeGreaterThanOrEqual(6);
      expect(c.x + c.w + 6).toBeLessThanOrEqual(1100);
      expect(c.y + c.h + 6).toBeLessThanOrEqual(height);
    });
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i];
        const b = cells[j];
        const apart = a.x + a.w + 12 <= b.x || b.x + b.w + 12 <= a.x || a.y + a.h + 12 <= b.y || b.y + b.h + 12 <= a.y;
        expect(apart, `${i} / ${j}`).toBe(true);
      }
    }
    expect(cells[1].y).toBe(6); // the tallest opens the first row
  });
  it('maps a face uv (0..1) onto its cell, with the canvas flip (canvas row 0 is v = 1)', () => {
    const t = cellUv({ x: 100, y: 50, w: 200, h: 100 }, 1000, 500);
    expect(t.u0).toBeCloseTo(0.1, 9);
    expect(t.su).toBeCloseTo(0.2, 9);
    expect(t.v0 + 1 * t.sv).toBeCloseTo(1 - 50 / 500, 9); // the face's top edge: the cell's top row
    expect(t.v0).toBeCloseTo(1 - 150 / 500, 9); // its bottom edge: the cell's bottom row
  });
  it('is null without a DOM (node, the tests): the street keeps one material per face there', () => {
    const g = new BufferGeometry();
    g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 1], 2));
    expect(createSignAtlas([{ key: 'a', map: { image: {} } }])).toBe(null);
  });
});
