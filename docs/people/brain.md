# Tiffin Centre people: the brain (stream `brain`)

Pure JavaScript (no three, no DOM), deterministic per seed, unit-tested. It decides **what** every person at the stall does (a looping
base clip, one-shot gestures, where they look, their face, what they hold, the right arm while eating or paying) and **how they move**
(a human walk). The runtime plays it on the Rocketbox avatars.

| file | what |
|---|---|
| `src/games/tiffin-centre/people/brain.js` | `createBrain`, the clip vocabulary, the tuning tables |
| `src/games/tiffin-centre/people/locomotion.js` | `Path` (a human walk), routes at the stall, cruise speeds and gaits |
| `src/games/tiffin-centre/people/brain-scenario.js` | `simulateShift` (a whole shift of brains, headless) and `makeCtx` (the ctx factory) |
| `*.test.js` (3 files, 55 tests) | see "Tests" |

Skills applied: **ai-behavior-trees-utility-ai** (utility scoring with inertia and a recency penalty, cooldowns that survive mode changes,
a staggered decision cadence from an accumulator, a headless tick test with a flicker check), **game-ai** (layers perceive -> decide ->
path -> steer -> animate: the ctx is the blackboard, an FSM outside and utility inside, separate enter / exit thresholds, a minimum time
in state, "more than 2 transitions per second means missing hysteresis"), **game-feel** (applied lightly, because these are people and
not impacts: smoothstep speed ramps, exponential damping for the face and the body yaw, each reaction a small bundle of gesture + face +
gaze fired once on the event; the old hop / stomp / screen shake of a leaving customer is replaced by a wave, a headshake or angry words).

## API

```js
import { createBrain, setClipDurations, CLIPS, CLIPS_CORE, CLIPS_EXTRA, FALLBACK, momentTime } from './people/brain.js';

setClipDurations(manifest.clips);            // once, after loading the asset manifest (gesture lengths from the real takes)
const brain = createBrain({ role, kind, seed, sex, age, traits, hz, id });
const intent = brain.update(dt, ctx);         // every frame; returns brain.intent (the same object every call)
brain.trigger('cheer' | 'served' | 'verdict' | 'moment', value);   // optional discrete events (the ctx counters do the same)
brain.setHz(hz);                              // the decision rate (brainHz), any time
brain.pub                                     // what OTHER brains read (position, gestures, chat state): pass brains in companions
```

- `role`: a customer kind from `CUSTOMER_KINDS` (`office`, `student`, `family`, `uncle`, `autowala`, `techie`), or `'customer'` with
  `kind`, or `'family-kid'`, `'rider'` (the tiffin delivery rider), `'inspector'` (GHMC), `'cook'` (another player's cook), `'pedestrian'`.
- `seed`: any number or string (use the customer id + name, as `sync.js` does for the models). Same seed, same behaviour.
- `sex`: `'m'` | `'f'` (from the avatar manifest). `age`: `'adult'` | `'elder'` | `'child'` (default: child for `family-kid`, elder for
  `uncle`, adult otherwise).
- `traits`: overrides of the profile propensities, e.g. `{ phone: 0, social: 1, cheer: 1, dance: 1, patience: 0.8 }` (keys in
  `PROFILES.office`; `patience` 0..1 shifts the fuse).
- `hz`: decision ticks per second, default 20 (see "Cost").

### ctx (what the runtime passes every frame)

Build every ctx with **one factory** (`makeCtx()` in `brain-scenario.js` is the reference: every key present, numbers always numbers):
the brain's reads then stay monomorphic and allocation-free. Reuse the same ctx object per person; mutate it.

| field | type | meaning |
|---|---|---|
| `phase` | `'arrive'\|'wait'\|'eat'\|'pay'\|'leave'` (visitors), `'idle'\|'walk'\|'work'` (cooks, pedestrians) | from the engine: `c.st` waiting -> `'wait'`, eating -> `'eat'`, paying -> `'pay'`, left -> `'leave'`. A new customer can get `'wait'` straight away: the brain walks in first, whatever the phase. |
| `patience` | 0..1 | `patienceFrac(c, frac)` while waiting, `payFrac(c, frac)` while paying, 1 while eating |
| `served` | integer | dishes received so far (`c.got.length`); an increase is "a dish arrived" |
| `quality` | `'perfect'\|'good'\|'ok'\|'broken'\|'burnt'` | quality of the dish that just arrived (`c.qs[c.qs.length - 1]`) |
| `got` | array of dish ids | `c.got` (drinks are recognised by `DISHES[id].tag === 'drink'`) |
| `outcome` | `'paid'\|'angry'\|'unpaid'\|'soldout'\|null` | `c.outcome` once they leave (fallback: `mood`) |
| `mood` | `moodOf(c)` | only used when `outcome` is missing |
| `regular`, `parcel` | booleans | `c.regular`, `c.parcel` (the rider is a parcel customer) |
| `speaking` | ms left (number) or boolean | the dialogue director's line: whatever `Person.setSpeaking(ms)` received, counted down |
| `events` | `{ rain, power, cricket, festival, moment? }` | the smoothed levels 0..1 (`sync.js` `world`); `moment`: an optional counter the runtime bumps on a six / a wicket on the TV (else the brain uses the shared `momentTime()` schedule) |
| `companions` | array of brains | the PARTY: a family's parent and child list each other. |
| `neighbours` | array of brains | people within ~2 m who are not in the party: the customers at the next spots (spot +-1), the pedestrians of one crowd. Rebuild the array only when somebody arrives or leaves. |
| `cook` | `{ x, z }` | the local cook (the camera) on the line |
| `self` | `{ x, z, yaw }` | the person's position. Visitors: read once at spawn (the brain moves them after that). Cooks and pedestrians: the runtime moves them, every frame. |
| `spot` | `{ x, z }` | where a visitor stands: `LAYOUT.spotX(c.spot), LAYOUT.spotZ` (a family: parent `x - 0.22`, child `x + 0.3, z + 0.05`); the inspector: `inspectorPos()`. (Or `spotIndex`.) |
| `exit` | `{ x, z }` | where a visitor walks off to: `departureEnd(spot, x)`; the rider: his bike. NaN = the brain picks one (back the way they came). |
| `t` | seconds | world time, the same clock for everybody (de-synchronisation, the cricket moments) |
| `extra` | boolean | `false` until the `extra` animation library has loaded: only core clips come out (`FALLBACK`) |
| `covered` | boolean | the spot is under the awning: no umbrella while standing |
| `verdict` | `'pass'\|'fail'\|null` | the inspector's result (the `inspector` game event) |
| `work`, `speed`, `cheer` | string, m/s, counter | cooks: the job (`workForEvent(ev).kind`: `tawa\|steamer\|kadai\|chai\|prep\|serve\|collect\|discard\|gas`), the walking speed along the line, a counter bumped on a combo / a collect (`a.cheer = 1` in `sync.js`). Pedestrians: `speed`. |

### intent (what comes back: `brain.intent`, the same object every frame)

| field | meaning |
|---|---|
| `base` | the looping clip to play (cross-fade to it when it changes) |
| `fade` | seconds for that cross-fade (0.25 turns, 0.3 locomotion and reactions, 0.4-0.6 idle changes); the runtime clamps to its >= 0.25 rule |
| `gesture`, `gestureId`, `gestureWhy` | a one-shot over the base. **Start it when `gestureId` changes** (the same clip twice in a row is two ids); play it once, then fade back to `base`. `gesture` is `null` while the person walks (no full-body one-shot breaks a stride); the brain never starts a new one before the previous one's length (`GESTURE_DUR`, from the manifest via `setClipDurations`) has passed. `gestureWhy`: `fidget \| react \| greet \| social \| event \| farewell \| eat` (debug overlays). |
| `x`, `z`, `yaw` | where the body is and faces (metres, radians; yaw 0 faces +z; `yaw = atan2(dx, dz)`). Visitors: the brain owns them (walks, and the slow turn towards the cook while standing). Cooks and pedestrians: `ctx.self` copied through. Always finite. |
| `speed` | m/s of the body. Locomotion clips: `timeScale = max(0.35, speed / manifest.clips[base].speed)` (no foot sliding while they accelerate); blend to idle below ~0.1 m/s. |
| `moving`, `turning`, `turnT`, `turnDur` | walking or turning in place; during a turn clip `turning` is -1 / 1, `turnT` 0..1 its progress, `turnDur` its length: play the turn clip with `timeScale = clipDur / turnDur`. The yaw is authoritative (the in-place clips have the root rotation extracted). |
| `gaze`, `gazeX/Y/Z` | `'cook'\|'plate'\|'menu'\|'street'\|'friend'\|'phone'\|'down'\|'up'\|'stall'\|null` and, whenever the brain knows it, a world point (NaN when not). `null`: let the clip move the head (look_around, crouch, walking). `'up'` (sky, the dead lights) and `'stall'` (the inspector's station) are additions to the contract list; the cricket TV is `'street'` with the TV's coordinates. Use the head / eye look-at with limits (the body turns towards the TV by itself when they watch the cricket). |
| `face` | `{ smile, frown, brow, talk }`: smile, frown, talk 0..1; brow -1 (furrowed) .. +1 (raised); already damped (frame-rate independent). `talk` is the mouth activity: 1 while their line plays, ~0.75 in a chat, bursts on a phone call. |
| `props` | `{ right, left }`: `right`: `'phone'\|'glass'\|'note'\|'paper'\|null`; `left`: `'umbrella'\|'bag'\|'clipboard'\|null` (see conventions) |
| `arm` | `{ mode, t, n }` the RIGHT arm, applied by IK after the mixer (see conventions) |
| `arrived`, `done` | standing at their place / walked off: remove the person |
| `mode`, `stage`, `reason` | debug: the FSM state, the patience stage (0 calm, 1 bored, 2 impatient, 3 angry), why the base last changed |

### Conventions I chose

- **Eating** is not a clip: `base: 'idle'`, `props.right: null`, `arm.mode: 'eat'`, `arm.t` 0 = hand at the plate on the counter
  (`spotX`, counter top, `PLATE_Z`) .. 1 = hand at the mouth, smoothstep there in 40% of a bite, held 20%, back in 40% (a bite is
  1.4-1.9 s, then 0.6-1.8 s chewing); `arm.n` counts the bites (a crumb puff, a chewing sound). Eyes on the plate while the hand goes down.
- **Chai / coffee**: only drinks -> `base: 'drink_idle'`, `props.right: 'glass'`, a `drink` gesture every few seconds; food AND a drink:
  bites first, then the glass (`gesture: 'drink'` with `props.right: 'glass'` for the length of the sip).
- **Paying**: `props.right: 'note'`, `arm.mode: 'pay'`, `arm.t` eases to 1 = the note held out over the counter (IK target: in front of
  them, over the counter edge, chest height); while nobody takes it (`stage` 2) it waves gently (0.86..1). When collected the note goes
  (`props.right` null) and `arm.t` eases back to 0 while they wave or nod goodbye.
- **Parcel** customers (and the rider) do not eat: they wait (phone, bag) and hold the parcel `props.left: 'bag'` from `eat` on.
- **Umbrella**: `props.left: 'umbrella'` with `base: 'umbrella'` (open, over the head) while it rains, for the umbrella owners.
- **Inspector**: `props.left: 'clipboard'` always; `documents_note` is him writing on it.

## Behaviour (per role and phase)

| who | arrive | wait | served | eat | pay | leave |
|---|---|---|---|---|---|---|
| any customer | walk in mid-stride from the street (`walk`; elders `walk_slow`), round onto a lane 1.1 m behind their spot, straight up to the counter; then read the board (gaze `menu` 1-2 s, sometimes `point`), greet the cook (`nod` or `wave`, smile); in the rain without an umbrella: `walk_fast`, `dust` the water off, glance up | utility idles by patience stage (table below), fidgets, gaze mostly at the cook, chats with neighbours, events | 0.3-0.7 s later: `nod` + smile (perfect: a big smile; a child `clap`/`cheer`), `shrug` sometimes for an ok one, `headshake` + frown for broken / burnt; eyes on the plate | bites / sips (above), content face | note out, eyes on the cook, `impatient` and waving the note when it is not taken | paid: `wave` or `nod` + smile, then turn (`turn_180`) and walk off; angry: `talk_angry` or `headshake`, frown, then `walk_fast` (a glance back); unpaid: a glance, off at once (`walk_fast`, students / kids / autowalas `run`); sold out: `shrug` |
| regular | greets with a `wave` and a warm smile, no menu | | | | | always a `wave` |
| office / techie | | phone (`phone_text`, a call `phone_talk`), `bag`; short fuse | | | | |
| student | | phone, chats a lot, cheers loudly, may `dance` at a festival | | | | |
| uncle | `walk_slow`, a `nod` | `newspaper`, `thoughtful`, chats a lot, coughs more | | | | a `nod` |
| autowala | | chats, `stretch`, `dust`, cheers the cricket | | | | |
| family (parent) | walks at the child's pace | glances at the child every 7-15 s, a word to them (`talk`) when they crouch / fidget | | | | waits for nothing: the child follows |
| family-kid | trails the parent, `point`s at the menu | twice the fidgets, `look_around`, `crouch`, `shake_leg`, looks up at the parent, points at the food | `clap` / `cheer` for a perfect dish | | | waves after the parent, leaves when the parent does |
| rider | `walk_fast`, a quick `wave` | `phone_text` (the next order) and `bag`; impatient sooner | | parcels packed: still on the phone | note | `wave`, `walk_fast` to his bike |
| inspector | formal walk, a `nod` | `documents_check` / `documents_note` / `thoughtful`, looks the stations over (gaze `stall`), `point`s at one, `nod`s, tuts (`headshake`) | verdict: pass -> `nod` + smile; fail -> `headshake` + frown, then writes the fine (`documents_note`) | | | a `nod`, walks off |
| cook (another player) | runtime moves them | `idle` / `idle2` / `look_around` / `wait`, wipes hands (`dust`), sweat (`touch_face`), `stretch` | | `work_table` at the stations (tawa, steamer, kadai, chai, prep), `work_mid` to serve / collect / discard, `crouch` at the gas cylinder; walking by speed (`walk` .. `run` at the line's 5.5 m/s) | | `cheer` on a combo / a collect |
| pedestrian | runtime moves them (`walk`..`run` by speed) | standing: idles, phone, newspaper, chats with the people of their group, cheers the cricket | | | | |

**Patience escalation (waiting).** Stage from patience with hysteresis (enter / leave at 0.60 / 0.68 bored, 0.36 / 0.44 impatient,
0.16 / 0.24 angry; the role's fuse shifts them: office +0.05, techie +0.06, rider +0.12, child +0.08, uncle -0.05). Base weights by stage:

| base | calm | bored | impatient | angry | x propensity |
|---|---|---|---|---|---|
| idle / idle2 / wait | 1.0 / 0.8 / 0.7 | 0.7 / 0.8 / 0.6 | 0.35 / 0.45 / 0.2 | 0.1 / 0.15 / 0 | |
| look_around | 0.35 | 0.8 | 0.6 | 0.15 | x2.5 power cut, x1.4 cricket, x1.8 child |
| phone_text / phone_talk | 0.9 / 0.25 | 1.1 / 0.2 | 0.3 / 0 | 0 | phone / call (x0.3 phone in a power cut) |
| newspaper / bag / thoughtful | 1.3 / 0.6 / 0.5 | 0.8 / 0.5 / 0.4 | 0 / 0.2 / 0 | 0 | paper / bag / thought |
| impatient / shake_leg | 0 / 0 | 0.15 / 0.2 | 1.2 / 0.8 | 0.5 / 0.2 | fidget (shake_leg) |
| angry_idle | 0 | 0 | 0.15 | 1.6 | |
| crouch (children) | 0.4 | 0.5 | 0.2 | 0 | crouch |
| chat (talk / listen with a free neighbour) | 1.0 | 1.2 | 0.25 | 0 | social, only if a neighbour is free |

Fidgets (one-shots on their own timer, 6-16 s divided by the fidget propensity, sooner when bored or impatient): `scratch_head`,
`touch_face`, `yawn`, `stretch`, `cough` (x2 elders), `dust`, `shrug` while calm or bored; `shrug`, `headshake`, `touch_face` when
impatient; `talk_angry` at the cook, `headshake`, `point` at the cook when angry. Only hands-free bases take hand fidgets (a person on the
phone or reading only coughs or shakes their head).

**Events.** Rain: umbrella owners (uncles 75%, families 65%, office 60%, students 30%, autowalas 10%) hold one; the others hurry in and
brush off the water; everybody glances up as it starts. Power cut: eyes up 0.2-1 s after the cut, then a `look_around`, phones out as
torches (`props.right: 'phone'`, 30-90% by phone habit). Cricket: they glance at the TV across the road (and turn over the shoulder to
watch it); at each big moment (shared by everybody: `momentTime(k)`, ~30% of 7 s slots, or `ctx.events.moment`) 30-90% react, each after
their own 0.25-1.6 s, loud ones `cheer`, the rest `clap`. Festival: a clap every 12-30 s for some, a smile, one `dance` per festival for a
cheerful student / child / autowala.

**Social.** Chats: one asks a free neighbour (calm or bored, not busy, within 2.4 m); the other accepts on their next tick and listens
first; turns of 3-6 s (70% the other one speaks next), 30% of turn changes end in the listener's `laugh`; 10-22 s per chat, then a
25-40 s cooldown; they turn 30% of the way to each other and look at each other. Speech from the dialogue director always wins.

## Tuning constants and why

| constant | value | why |
|---|---|---|
| decision rate `DEFAULT_HZ` | 20 Hz, staggered per seed | people react in 200-300 ms anyway (the brain adds 0.2-0.7 s reaction delays); 20 Hz keeps decisions inside one or two frames; staggering spreads a crowd's ticks over frames |
| `DWELL` | 3-20 s per base (never below 3) | the task's "minimum dwell 3-8 s"; reading a newspaper or a phone lasts longer (7-20 s) |
| `MIN_PRIORITY_HOLD` | 1.0 s | a stage change, an event or a chat may cut a pose short, but never within a second of it starting |
| inertia / recency | x1.3 for the current base, x0.5 for one used in the last 20 s | commit to an activity, do not cycle two |
| `STAGE_UP` / `STAGE_DOWN` | 0.60 / 0.36 / 0.16 and +0.08 | separate enter / exit thresholds (game-ai): no stage flicker as patience wobbles and refills |
| `DESYNC_SAME` / `DESYNC_ANY` | 2.5 s / 0.35 s | neighbours never start the same fidget within 2.5 s, nor any gesture on the same beat |
| cooldowns | yawn 45 s, stretch 45 s, cough 30 s, dust 35 s, scratch_head 18 s, touch_face 14 s, ... | a yawn every half minute would look like a tic; cooldowns survive mode changes (the skill's "cooldown bypass" gotcha) |
| `SPEECH_RELEASE` / `TALK_MIN` | 0.6 s / 1.2 s | a pause between two sentences keeps the talking pose; the talking pose lasts at least 1.2 s |
| `BODY_TURN` | 0.35 | standing at the counter the body turns a third of the way to the cook (as `sync.js` does today), the head does the rest; at most 0.8 rad/s (a weight shift) |
| `ACCEL` / `DECEL` | 1.0 m/s^2 mean (smoothstep, peak 1.5) | the task; a smoothstep velocity ramp has no jerk at either end |
| cruise | office 1.30, student 1.28, techie 1.25, autowala 1.18, family 1.08 (with a child <= 1.1), inspector 1.08, uncle 1.0; elders x0.85, women x0.96, +-6% personal; clamped 0.9-1.4; rider 1.5 | measured preferred walking speeds (1.2-1.4 m/s adults, slower elders); a stall is not a commute |
| hurry / run | x1.25 (<= 1.75, `walk_fast`) / 2.6 m/s (`run`) | angry and rain; the unpaid runner |
| `TURN_IN_PLACE` | 60 deg | the task; below it the body swings into the walk over 0.8 m (and settles over the last 0.9 m) |
| turn time | 0.35 + 1.0 x angle/180 deg (90 deg 0.85 s, 180 deg 1.35 s); `turn_180` from 135 deg | a human pivot |
| `FILLET_R` | 0.7 m | corners are arcs: nobody pivots mid-stride |
| `APPROACH` / `STEP_BACK` | 1.1 m / 0.9 m | come up to the counter straight from behind the line (spots are 1.1 m apart: never through a neighbour); leave with a step back, then along the street |
| face rates | smile / frown 3/s, brow 4/s, talk 12/s | expressions ease in about a third of a second; the mouth follows speech at once |

## How the runtime should call it (per frame)

```js
// once per person (at spawn), with the avatar
const brain = createBrain({ role: c.delivery ? 'rider' : c.kind, seed: `${c.id}:${c.name}`, sex: avatar.sex, age: avatar.age, hz: quality.brainHz ?? 20 });
const ctx = makeCtx(world, extraLoaded);            // or the runtime's own factory with the same keys
ctx.self.x = start.x; ctx.self.z = start.z; ctx.self.yaw = startYaw;     // arrivalStart(spot)
ctx.spot.x = LAYOUT.spotX(c.spot); ctx.spot.z = LAYOUT.spotZ;
// a family: create the parent and the child, then parentCtx.companions.push(kidBrain); kidCtx.companions.push(parentBrain)
// when anyone arrives / leaves: rebuild each ctx.neighbours (the brains at spot +-1; the inspector next to spot n-1)

// every frame
ctx.t = clock; ctx.phase = phaseOf(c); ctx.patience = c.st === 'paying' ? payFrac(c, frac) : c.st === 'eating' ? 1 : patienceFrac(c, frac);
ctx.served = c.got.length; ctx.quality = c.qs[c.qs.length - 1] ?? 'good'; ctx.got = c.got; ctx.outcome = c.outcome;
ctx.regular = !!c.regular; ctx.parcel = !!c.parcel; ctx.speaking = person.speakingMsLeft; ctx.cook.x = meX; ctx.extra = lib.extraLoaded;
if (c.st === 'left') departureEnd(c.spot, LAYOUT.spotX(c.spot), ctx.exit);
const I = brain.update(dt, ctx);                    // dt in seconds (pass the accumulated dt if you update far people less often; <= 1 s)
holder.position.set(I.x, 0, I.z); holder.rotation.y = I.yaw;
person.play(I);                                     // base cross-fade (I.fade), the one-shot when I.gestureId changes, locomotion timeScale from I.speed
person.lookAt(I.gazeX, I.gazeY, I.gazeZ /* or resolve I.gaze */); person.setExpression(I.face); person.hold('right', I.props.right); person.hold('left', I.props.left);
armIK(person, I.arm);                               // eat: plate <-> mouth by I.arm.t; pay: rest <-> over the counter by I.arm.t
if (I.done) dispose(person);
```

- **Speech**: when the director's utterance for a customer comes out, `Person.setSpeaking(ms)`; count it down and pass the ms left as
  `ctx.speaking`. The brain switches the base to `talk` (`talk_angry` when impatient or angry, `talk_excited` right after a good plate),
  looks at the cook and sets `face.talk`; while eating, reading or under an umbrella it moves only the mouth; walking, only the mouth.
  World lines (rain, power, the inspector) work the same: whoever the director picks to say them.
- **Events**: pass the same smoothed `world` levels the lighting reads (`sync.js` `world`), the inspector's verdict as `ctx.verdict`, a
  cook's combo as `ctx.cheer++` (or `brain.trigger('cheer')`), a six on the TV as `ctx.events.moment++` (optional).
- **Clips**: everything the brain emits is in `CLIPS` (the PLAN vocabulary, tested). With `ctx.extra === false` it emits core clips only.
  Call `setClipDurations(manifest.clips)` once so one-shots last as long as the real takes.
- **Cooks and pedestrians** are moved by the runtime: keep `ctx.self` current and pass `ctx.speed` (m/s); the brain picks the gait from it.
- **The local player's own cook** is the camera: no brain.
- **Tests and tuning**: `simulateShift({ seed, seconds, events, inspector, rider, pedestrians, onFrame })` runs a whole shift headless.

## Cost (the 30 fps floor)

`update` allocates no objects, arrays, closures or strings. The state is a class whose constructor creates every field (fractional ones
born as `-0` doubles, so V8 never re-shapes it), the per-frame steps pass doubles through fields (a double crossing a call V8 does not
inline is boxed), decision ticks sit on an exact integer grid. Measured on this laptop (Node 24 / V8, shared machine, best of 5):

| people | 10 Hz | 20 Hz | 30 Hz |
|---|---|---|---|
| 12 at the counter (us per update / us per frame) | 0.51 / 6.1 | 0.57 / 6.8 | 0.73 / 8.7 |
| 40 (a crowd) | 0.51 / 20 | 0.63 / 25 | 0.87 / 35 |

- Garbage: 1.3 bytes per update in the steady state (the decision ticks' random draws), **0 GCs in 1.02 M updates** (12 people, 24
  game-minutes) in `brain.alloc.test.js`. In a busy shift with everybody walking, arriving and leaving (brain construction included) the
  brain side made ~18 bytes per update: ~13 KB/s for 12 people at 60 fps, a minor GC every minute or more (well under a millisecond).
- **brainHz per tier** (knob `brainHz` for `scene/quality.js`): `high` 30, `medium` 20, `low` 15, `lite` 10, `min` 10. The brain costs
  under 10 us per frame for a full counter even at 30 Hz, so this is only a few microseconds on a 4x-throttled CPU; behaviour is the same
  at 10 and 30 Hz (`brain.test.js`: the pose mix differs by < 8% total variation, gesture counts by < 12%), only the reaction latency moves
  (at most 100 ms at 10 Hz, inside the brain's own 0.2-0.7 s human reaction delays). Far people (beyond ~12 m, if the runtime animates
  them less often) can be updated at the same reduced rate with the accumulated dt (tested at 2 Hz).
- Keep the ctx objects monomorphic (one factory, every key present, numbers always numbers): a ctx that changes shape makes V8's loads
  generic and boxes doubles.

## Tests (`npx vitest run src/games/tiffin-centre/people` from PowerShell: 3 files, 55 tests, all green)

- `locomotion.test.js` (16): accelerates at ~1 m/s^2 (peak <= 1.5), cruises, decelerates, exact duration; never above cruise, no
  teleport, no yaw jump (four cruises); short walks; `turn_l90` / `turn_r90` / `turn_180` for 65, 90, 150, 170 deg and none for 30 / 55;
  end turns; arcs at corners; in-stride re-plans (v0 > 0); no allocation in `sample` / re-plans in place; gaits and cruise ranges (elders
  slower, the rider faster); for **every spot 0..5** the walk in from `arrivalStart` and out to `departureEnd` stays behind the spot
  (never towards the counter) and >= 0.75 m from every other spot, ends exactly on the spot facing as asked, leaves with a turn; the
  inspector's route.
- `brain.test.js` (36): the clip lists equal PLAN.md; every clip of a busy 10-minute shift (all roles, all events) is in the vocabulary,
  38+ different clips used; core-only before the extra library; **no flip-flop** over three 10-minute shifts at random 8-50 ms frames
  (idle changes >= 3 s apart, priority ones >= 1 s, no A -> B -> A under 3 s, never more than 3 pose changes in 3 s); **30 vs 144 fps**
  for four customer kinds x three seeds, a cook and a pedestrian (the same clips, matched within 0.25 s); escalation calm -> bored ->
  impatient -> angry in order, never back while draining, the body language by stage, recovery and a smile when served; **neighbours'
  fidgets never within 2 s** (three shifts, 50+ same-clip pairs checked); served reactions; eating, chai, paying, leaving (happy / angry /
  unpaid), walking in with the menu glance and a greeting; speech; rain, cricket (staggered, not everybody), turning to watch the TV,
  festival (claps, one dance), power cut; the family (child fidgets more, looks at each other, leave together); chats (one talks, the
  other listens > 95% of the time, they look at each other, laughs); the inspector, the rider, the cook; 10 Hz vs 30 Hz statistics; a 2 Hz
  far update; `setHz`, `setClipDurations`, `momentTime`.
- `brain.alloc.test.js` (3): 12 brains, 1.02 M updates, 0 GCs, bytes per update from V8's sampling profiler (< 4; measured 1.3); the same
  intent and nested objects every frame; us per update at 10 / 20 / 30 Hz.
- Full suite `$env:CI=1; npx vitest run` (2026-12-14, this branch): **482 files, 8310 tests passed**.

## Open / for the runtime and the coordinator

- Nothing in `sync.js` calls the brain yet: the runtime stream integrates it (`people/runtime`). What it needs from me is above.
- `gaze` adds `'up'` and `'stall'` to the PLAN's list (both always come with a world point).
- The arm IK targets (plate, mouth, the note over the counter) are the runtime's: the brain gives only `arm.mode` / `arm.t`.
- Turn clips: the brain's turn durations (0.85 s for 90 deg, 1.35 s for 180 deg) are the timing; scale the takes to them.
- The cook's walk along the line is the game's 5.5 m/s (a `run`); if the runtime smooths cooks' movement, pass the smoothed speed.
- Not modelled: people stepping aside for each other while walking (paths are chosen so they do not cross at the counter; the street
  crowd is the crowd stream's), talking while walking (only the mouth and a glance), sitting.
