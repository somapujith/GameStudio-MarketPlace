# Crowd proof tools

* `crowd-bench.mjs`: frame times on the real GPU with the tier pinned, optional CPU throttling (`--throttle 4`), rain, a practice level,
  the render scale held (`--hold`), and the main-thread ms per section of the frame (`scene.debug.profile`). Takes the bench lock.
  `node docs/people/crowd/tools/crowd-bench.mjs --base http://127.0.0.1:5814 --port 9814 --tier medium --level 1 --rain --hold`
* `crowd-strip.mjs`: one walker on the near footpath, the crowd stepped by exact time steps, a fixed side camera; writes `f<k>.png` and a
  JSON with every foot sole's world position per step (SwiftShader by default, `--gpu` for the real GPU).
  `node docs/people/crowd/tools/crowd-strip.mjs --base http://127.0.0.1:5814 --out strip --frames 12 --step 0.1 --dist 2.4 --camy 0.55 --lead 0.6 --place 1 --px -2 --avatar 2 > strip.json`
* `strip-compose.py strip out.jpg`: the frames side by side with a line where each planted foot stands (`python -I`, PIL).
