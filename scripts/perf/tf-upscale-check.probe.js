// Body of an async function for scripts/perf/tf-probe.mjs (scene, gfx, args, h in scope): the direct tiers' sub-rect + upscale path (scene/renderer.js
// createUpscaler) on the running tier, for a picture check (--shot) and GL errors.
//   node scripts/perf/tf-probe.mjs --base http://127.0.0.1:5883 --port 9883 --tier low --level 1 --warm 8 --js scripts/perf/tf-upscale-check.probe.js --args '{"scale":0.7}' --shot low-0_7.jpg
// The governor is held at `scale`; 2 s later the GL error flag is read after each of 30 frames (any error the copy or the quad raised shows here), and the
// canvas / drawing-buffer / copy-target sizes are returned.
const scale = (args && args.scale) || 0.7;
const R = gfx.renderer;
const gl = R.getContext();
gfx.holdAdaptation(1e6);
if (args && args.hour != null) scene.debug.setHour(args.hour);
gfx.setScale(scale);
await h.sleep(2000);
while (gl.getError() !== gl.NO_ERROR) {
  /* drain what was raised before */
}
const errors = [];
for (let i = 0; i < 30; i++) {
  await h.frames(1);
  const e = gl.getError();
  if (e !== gl.NO_ERROR) errors.push(e);
}
return {
  tier: gfx.quality,
  scale: gfx.scale,
  antialias: !!gl.getContextAttributes().antialias,
  samples: gl.getParameter(gl.SAMPLES),
  canvas: [gl.canvas.width, gl.canvas.height],
  drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
  copyTarget: gfx.upscaler ? gfx.upscaler.size : null,
  pixelRatio: gfx.pixelRatio,
  canvasRatio: gfx.canvasRatio,
  errors,
  info: h.info(),
};
