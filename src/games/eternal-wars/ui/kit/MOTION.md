# The motion language of the Eternal Wars UI

Every screen, panel, banner and number in `ui/` moves by these rules. The numbers live in `kit/motion.js` (`BEAT`) and as `--ew-t-*`
custom properties in `ew.css`. Use them instead of inventing new ones. The primitives live in `kit/ink.js`, `kit/ink.css`,
`kit/ambient.js` and `kit/Ambient.jsx`. See them all at once with `__eternalwars.debug.ui.demo('motion')` (`kit/MotionLab.jsx`).

## The signature: ink, leaf, flecks

Nothing important fades in. **Ink lands**: a hand-painted splash or brush stroke, played in hard frames like drawn animation. The
panel is revealed inside the ink. **One frame of gold leaf** flashes over it. **Gold flecks** fly off its edge, and the stray ink dries away.

| beat | how | time |
|---|---|---|
| wet ink lands | `<InkBlot kind ms={BEAT.blotInk} />` behind the panel | 0 to 160 ms |
| the panel is revealed | `className={inkClass(kind)} style={inkStyle(BEAT.panelInk, BEAT.inkLead)}` | 50 to 330 ms |
| gold leaf | `<Leaf delay={330} />` inside the panel | 1 bright frame, about 110 ms |
| flecks | `<Flecks n={8} x y dir delay={330} />` at a corner or edge | about 520 ms |
| input opens | ignore presses before `BEAT.inputOpen` (600 ms) | |

Kinds are `burst-c`, `burst-l`, `burst-r`, `burst-tl`, `stroke`, `stroke-r`, `stroke-v` and `flood`. Use a burst for panels that
come from somewhere (the orb, a corner, the giver's side), a stroke for banners, name tabs and the dialogue box, and the flood for
full-screen ink (room wipes, death). Exits play the sequence backwards (`inkClass(kind, 'out')`) or simply fade.

## Rules

1. **Big entrances are drawn, small feedback is tweened.** Panels, banners, the dialogue box and wipes use the ink sheets (stepped,
   8 to 10 frames). Hover, press, counts and slides are smooth tweens on `transform` and `opacity` only.
2. **Exits run at about 0.6 times the entrance** (`BEAT.exitInk` 180 ms, `BEAT.exitFade` 200 ms). Control returns at the START of an
   exit: never make the player wait for a closing animation.
3. **Content lands with its panel; secondary content waits for input.** Keyword panels, tooltips and hints appear when input opens.
4. **One hero per entrance.** Choice rows arrive together under one tinted wash that clears in `BEAT.rowWash` (no stagger). The
   showy entrance (burst, beam, rays) goes to one element: the orb, the medallion, the portrait.
5. **Hover: 100 ms, 1.05x, a 3 px lift (`--ew-lift`), and always a sound** (`uiSound(ctx, 'hover')`). Rich rows get a halo of small
   flecks along their edges (a new one every 100 to 200 ms, each living 1 to 2 s) instead of a bigger scale. Press: 90 ms to 0.97x.
6. **Pops are instant, settles are slow.** Start too big and come down; never bounce past. Coins snap to 1.8x, wait 750 ms, settle
   over 1 s. The HP number snaps to 1.25x and returns in 150 ms. A banner title starts at 1.2x and lands in 120 ms.
7. **Colour does half the motion.** White-hot to cool (a giver's portrait over 300 ms; the chosen card for 1 frame). Tint to parchment
   over 1.6 to 2 s (deltas, gains). Parchment to vermilion as a banner leaves.
8. **Dialogue text never types out.** The box arrives as a brush stroke that uncovers the whole line in `BEAT.bubbleIn` (280 ms). A
   press is accepted after `BEAT.minAdvance` (210 ms). The continue mark bobs 6 px once a second. A portrait enters in 150 ms, from
   dark to lit, sliding 20 px toward the box, and leaves the same way, continuing in the same direction.
9. **Merge, don't spam.** Gains within `BEAT.deltaMerge` add into one "+N". Same-source hits add into one number.
10. **The UI runs on screen time.** Hit-stop and slow motion never slow a menu, a number or a banner.
11. **Something is always alive.** Every full-screen UI has an `<Ambient preset="..." giver tier reduced />` layer (embers, ash,
    motes, the giver's particles, faint souls drifting far behind). Idle loops are small, slow and out of phase: portrait breathing
    0.6 to 1 % over 3 to 5 s, title text creeping about 6 % over 9 s, the light behind a giver breathing at random 0.5 to 1.5 s
    half-cycles. Give every repeated loop a random duration (about plus or minus 30 %) and a negative delay so no two pulse together.
12. **Hard paint, no glow.** Light is flat painted shapes and colour bands. No blur, no soft box-shadow glow, no bloom (the art
    direction forbids it).
13. **Hierarchy through duration.** Hover 100 < portrait 150 < bubble 280 < panel about 330 < banner about 330 in plus 2.75 s hold <
    room wipe 667 < the death sequence.

## Reduced motion

`.is-reduced` (the player's setting) and `prefers-reduced-motion` turn every ink reveal into a 160 ms fade and remove flecks, leaf,
blots and the ambient layer. Loops marked `.ew-anim-loop` stop.

## Performance (a hard floor: 30 fps on any PC)

- Animate only `transform`, `opacity`, stepped `mask-position` and colour. Never animate layout, `filter` on large elements, or
  `box-shadow`.
- At most one ambient canvas on screen. Use `tier` (`ctx.quality?.tier`) to scale it: low draws half the particles at 30 fps.
- An ink reveal drops its mask when it ends. Do not leave masks or `will-change` on idle panels.
