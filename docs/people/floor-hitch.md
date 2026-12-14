# floor-hitch: no frame over 100 ms after the reveal

Stream `floor-hitch`, branch `people/floor-hitch` (cut from `people/integration` 017b3dc). Owner's hard requirement (docs/people/PLAN.md): never under
30 fps on any PC, which includes no frame over 100 ms in play. This stream attributes every long frame of the busy shift on machines A (the laptop's
iGPU) and B (A + CPU 4x slower) and fixes the causes in its files.

(DRAFT: numbers filled in below as the runs land.)
