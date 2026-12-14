// The direct tiers' dynamic resolution without a canvas re-size (renderer.js createUpscaler, docs/people/floor-hitch.md): the scene drawn into the bottom-left
// sub-rect of the canvas is copied (only the sub-rect) into ONE texture the size of the drawing buffer and stretched over the canvas by one raw quad. A fake
// renderer records the GL work (no WebGL).
import { describe, expect, it } from 'vitest';
import { GLSL3, RGBFormat } from 'three';
import { createUpscaler } from './renderer.js';

function fakeRenderer() {
  const gl = {
    TEXTURE_2D: 0x0de1, TEXTURE0: 0x84c0, READ_FRAMEBUFFER: 0x8ca8,
    copies: [],
    copyTexSubImage2D(...a) {
      this.copies.push(a);
    },
  };
  const props = new WeakMap();
  const log = [];
  const r = {
    autoClear: true,
    log,
    getContext: () => gl,
    properties: { get: (o) => (props.has(o) ? props.get(o) : (props.set(o, {}), props.get(o))) },
    initTexture(t) {
      r.properties.get(t).__webglTexture = { tex: t };
      log.push(['init', t.image.width, t.image.height]);
    },
    state: {
      bindFramebuffer: (target, fb) => log.push(['bindFramebuffer', target, fb]),
      bindTexture: (type, tex, slot) => log.push(['bindTexture', type, !!tex, slot]),
      unbindTexture: () => log.push(['unbindTexture']),
    },
    setViewport: (x, y, w, h) => log.push(['viewport', x, y, w, h]),
    render: (scene) => log.push(['render', scene.children[0].name, r.autoClear]),
    compile: () => log.push(['compile']),
  };
  return { r, gl };
}

describe('createUpscaler (direct tiers: a sub-rect of the canvas, stretched by one quad)', () => {
  it('copies only the sub-rect, stretches it over the canvas, restores autoClear', () => {
    const { r, gl } = fakeRenderer();
    const up = createUpscaler(r);
    up.present(1632, 918, 1920, 1080, 1536, 864);
    expect(gl.copies).toEqual([[gl.TEXTURE_2D, 0, 0, 0, 0, 0, 1632, 918]]);
    expect(up.size).toEqual({ w: 1920, h: 1080 });
    const u = up.material.uniforms;
    expect(u.uvScale.value.x).toBeCloseTo(1632 / 1920, 9);
    expect(u.uvScale.value.y).toBeCloseTo(918 / 1080, 9);
    // the quad never samples outside the copied texels (half a texel in from the sub-rect's edge)
    expect(u.uvMax.value.x).toBeCloseTo(1631.5 / 1920, 9);
    expect(u.uvMax.value.y).toBeCloseTo(917.5 / 1080, 9);
    expect(r.log).toContainEqual(['bindFramebuffer', gl.READ_FRAMEBUFFER, null]); // read from the canvas, whatever was bound before
    expect(r.log).toContainEqual(['viewport', 0, 0, 1536, 864]); // the quad covers the whole canvas
    expect(r.log).toContainEqual(['render', 'tc-upscale', false]); // drawn over the picture, not after a clear
    expect(r.autoClear).toBe(true);
  });

  it('makes its texture once per drawing-buffer size (RGB, linear, no mipmaps) and again after a context restore', () => {
    const { r } = fakeRenderer();
    const up = createUpscaler(r);
    up.present(100, 50, 200, 100, 200, 100);
    up.present(150, 75, 200, 100, 200, 100);
    expect(r.log.filter((e) => e[0] === 'init')).toEqual([['init', 200, 100]]);
    const tex = up.material.uniforms.map.value;
    expect(tex.format).toBe(RGBFormat);
    // a SIZED internal format: three maps RGB + unsigned byte to the unsized RGB, which texStorage2D refuses (no storage: every copy failed, a black picture)
    expect(tex.internalFormat).toBe('RGB8');
    expect(tex.generateMipmaps).toBe(false);
    r.properties.get(tex).__webglTexture = undefined; // what a lost context leaves
    up.present(150, 75, 200, 100, 200, 100);
    expect(r.log.filter((e) => e[0] === 'init').length).toBe(2);
    expect(up.material.uniforms.map.value).toBe(tex); // the same texture, uploaded again
    up.present(150, 75, 400, 200, 400, 200); // a window re-size: a new copy target
    expect(up.size).toEqual({ w: 400, h: 200 });
    expect(up.material.uniforms.map.value).not.toBe(tex);
  });

  it('is one raw GLSL3 program with no depth test, linked through the compile function it is given', () => {
    const { r } = fakeRenderer();
    const up = createUpscaler(r);
    expect(up.material.isRawShaderMaterial).toBe(true);
    expect(up.material.glslVersion).toBe(GLSL3);
    expect(up.material.depthTest).toBe(false);
    expect(up.material.depthWrite).toBe(false);
    // the renderer's sort reads the bounding sphere of every drawn geometry: it must be finite (a 2D position made it NaN and logged an error)
    const quad = up.scene.children[0].geometry;
    expect(quad.getAttribute('position').itemSize).toBe(3);
    quad.computeBoundingSphere();
    expect(Number.isFinite(quad.boundingSphere.radius)).toBe(true);
    let got = null;
    up.compile((scene, camera) => {
      got = [scene, camera];
    });
    expect(got[0]).toBe(up.scene);
    expect(got[1]).toBe(up.camera);
    expect(() => up.compile(() => {
      throw new Error('no context');
    })).not.toThrow();
    up.dispose();
  });
});
