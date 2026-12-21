// The prince's weapons as animation (ACTORS): one file per weapon of Mayasura's rack, each a builder `moves(L)` returning the clips that
// weapon changes - anything it leaves out falls back to the Khadga's (pose.js HERO). The builders run lazily (pose.js heroSet), with the
// pose library L passed in, so these files never import pose.js (no import cycle).
//
// A builder returns any of:
//   stand            the weapon's fighting stance (the idle; also the rest every track with a null end returns to)
//   carry(out, phase, a)   the arms and the weapon during the sprint, written over heroRun's legs and torso (a = 0..1 blend, phase 0 =
//                    the left foot's contact; set the channels with out[i] += (v - out[i]) * a)
//   strike1..strike5 keyframed tracks [[u, pose|null, ease?], ...] over the stage's sim duration (sim/weapons.js: the active frame hitAt
//                    / dur is the u where the blow must land; null = the stance)
//   swing            { strike1: { u0, hit }, ... }: where each strike track's BLOW sits (hit, 0..1) and where it starts when the press lands
//                    (u0: the anticipation before it is skipped for responsiveness); the actors remap the sim's clock so the track reaches
//                    `hit` exactly on the stage's active frame (sim/weapons.js hitAt). Without it a track runs on the sim clock (u = t/dur).
//   dash             the dash's pose (one pose, held), dashStrike rides the strike clips
//   charge, release  the special: charge = the held wind-up (blended in by the gather and the charge), release = the blow;
//   releaseTrack     instead of release: the blow in several beats ([[u, pose|null, ease?], ...] over the release's duration)
//   idle(out, time, a)  the weapon's own life in its stance, layered on the stand every frame (a = 0..1, less while the stop settles)
//   cast             the divine cast track
//   arms             how the weapon is held: [{ hand: 'L'|'R', id, at?, rot?, mirror?, scale? }] (held.js HERO_ARMS is the default;
//                    the first entry is the main weapon, its tip the one exposed to the slash arcs)
//   heldUpdate(held, ctx)  every frame, for a weapon that moves in the hand: held = the attached slots ({ id, group, inner, mesh, inkMesh,
//                    tip }), ctx = { clip, t, u (0..1 of the clip), dt, time, speed, charge, combo }; never allocate here
// L = { P (compile a sparse pose; base optional), HERO (the Khadga set), HERO_STAND, B, R_Y, R_Z, R_S, R_P, R_YAW, R_ROLL, HALF_PI,
//       easeIn, easeOut, smooth, lunge, lungeR } - see pose.js compilePose for the sparse pose format (`_blade` / `_shield` set the hand
//       so the held weapon points at that pitch).
import khadga from './khadga.js';
import gada from './gada.js';
import katar from './katar.js';
import urumi from './urumi.js';
import dhanush from './dhanush.js';
import chakra from './chakra.js';

export const MOVE_BUILDERS = Object.freeze({ khadga, gada, katar, urumi, dhanush, chakra });
