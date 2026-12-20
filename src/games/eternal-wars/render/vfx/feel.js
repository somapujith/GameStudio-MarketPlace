// Eternal Wars (feel): what a landed blow FEELS like beyond its particles. createFeel({ ctx, root }) -> { onEvent, update, dispose }.
//   - hit-stop: every sim `impact {weight}` dips the presentation time-scale (ctx.feel, sim/timescale.js)
//   - the last kill of an encounter: after a 0.15 s beat, time eases to 0.35 for 0.6 s and back; `feel:lastkill {phase:'start', x, z}`
//     then `{phase:'end'}` (the UI hides the combat HUD between them), `camera:punch {zoom 1.1, in .08, hold .45, out .4}`, a darkening
//     ink vignette (here) and the big kill sound (audio listens to `last-kill`)
//   - death defiance (`player-revive` / `death-defiance` events, when the run has a second life): a near-freeze, camera:punch {1.03, .045}
//   - gamepad rumble by weight; shake decays in screen time while time is slowed
// Reduced motion (ctx.quality.reducedMotion): dips at half depth, no rumble, a lighter vignette (the camera skips its punch itself).
// The sequence runs on the fixed REAL step (a ctx system), so debug.step fast-forwards it like everything else.
import * as THREE from 'three';
import { SHAKE_TAU } from '../../sim/tuning.js';
import { TIMESCALE, durationOf } from '../../sim/timescale.js';

/** Gamepad rumble per impact weight: { strong, weak (0..1), ms }. */
export const RUMBLE = Object.freeze({
  light: Object.freeze({ strong: 0, weak: 0.22, ms: 45 }),
  block: Object.freeze({ strong: 0.1, weak: 0.3, ms: 50 }),
  heavy: Object.freeze({ strong: 0.35, weak: 0.5, ms: 80 }),
  veryHeavy: Object.freeze({ strong: 0.7, weak: 0.8, ms: 140 }),
  hurt: Object.freeze({ strong: 0.6, weak: 0.35, ms: 160 }),
  lastKill: Object.freeze({ strong: 0.8, weak: 0.55, ms: 280 }),
  defiance: Object.freeze({ strong: 0.55, weak: 0.55, ms: 220 }),
});

/** The last kill's camera accent (the lead's camera:punch contract). */
export const LAST_KILL_PUNCH = Object.freeze({ zoom: 1.1, in: 0.08, hold: 0.45, out: 0.4 });
export const DEFIANCE_PUNCH = Object.freeze({ zoom: 1.03, in: 0.045, hold: 0, out: 0.25 });

/**
 * Play a rumble on every connected pad that can (guarded: no pad, no actuator, a throwing or rejecting call are all fine).
 * Returns how many pads were asked. `nav` is navigator (injected for tests).
 */
export function playRumble(nav, spec) {
  if (!spec || !nav || typeof nav.getGamepads !== 'function') return 0;
  let pads;
  try {
    pads = nav.getGamepads();
  } catch {
    return 0;
  }
  let n = 0;
  for (let i = 0; i < (pads?.length || 0); i++) {
    const act = pads[i]?.connected !== false ? pads[i]?.vibrationActuator : null;
    if (!act || typeof act.playEffect !== 'function') continue;
    try {
      const p = act.playEffect('dual-rumble', { startDelay: 0, duration: spec.ms, weakMagnitude: spec.weak, strongMagnitude: spec.strong });
      p?.catch?.(() => {});
      n++;
    } catch {
      /* an actuator that refuses */
    }
  }
  return n;
}

/**
 * The last-kill sequence as a pure state machine on screen time: step(seq, dt) -> 'start' | 'end' | null (the moment to emit).
 * seq = { t, started, ended, total } from lastKillSeq().
 */
export function lastKillSeq() {
  return { t: 0, started: false, ended: false, delay: TIMESCALE.lastKill.delay, total: durationOf(TIMESCALE.lastKill) };
}
export function stepLastKill(seq, dt) {
  if (!seq || seq.ended) return null;
  seq.t += dt;
  if (!seq.started && seq.t >= seq.delay) {
    seq.started = true;
    return 'start';
  }
  if (seq.started && seq.t >= seq.total) {
    seq.ended = true;
    return 'end';
  }
  return null;
}

/** The vignette's strength 0..1 during the last kill (eases in with the slow motion, holds, fades out with it). */
export function lastKillVignette(seq) {
  if (!seq || !seq.started || seq.ended) return 0;
  const L = TIMESCALE.lastKill;
  const u = seq.t - L.delay;
  if (u < L.in) return u / L.in;
  if (u < L.in + L.hold) return 1;
  return Math.max(0, 1 - (u - L.in - L.hold) / L.out);
}

const VIG_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const VIG_FRAG = /* glsl */ `
uniform float uK;
uniform float uAspect;
uniform float uTime;
uniform vec3 uInk;
varying vec2 vUv;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float ragged(float x, float seed) {
  float i = floor(x);
  float f = fract(x);
  return mix(hash(i + seed), hash(i + 1.0 + seed), f * f * (3.0 - 2.0 * f));
}
void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(p) / length(vec2(uAspect, 1.0) * 0.5);
  float v = smoothstep(0.25, 1.0, r);
  // two brushed ink bands (top and bottom) with ragged edges: a painted frame closing in
  float edgeT = 0.075 * uK + 0.018 * ragged(vUv.x * 26.0, 3.1) * uK;
  float edgeB = 0.075 * uK + 0.018 * ragged(vUv.x * 23.0, 7.7) * uK;
  float band = max(1.0 - smoothstep(edgeB - 0.004, edgeB + 0.004, vUv.y), smoothstep(1.0 - edgeT - 0.004, 1.0 - edgeT + 0.004, vUv.y));
  // the whole frame dims a little, the edges a lot, the bands are solid ink
  float a = uK * max(0.14 + v * 0.8, band * 0.95);
  gl_FragColor = vec4(uInk, a);
}`;

export function createFeel({ ctx, root }) {
  const reduced = () => !!ctx?.quality?.reducedMotion;
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  let rumbleOn = ctx?.save?.get?.('settings', null)?.rumble !== false;
  let seq = null; // the running last-kill sequence
  let lastPos = { x: 0, z: 0 };
  let defianceT = -1;
  let vig = 0; // shown vignette strength (smoothed per frame)
  let vigTarget = 0;

  // ---------------------------------------------------------------- the vignette: one clip-space quad, drawn only while it shows
  const geo = new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VIG_VERT,
    fragmentShader: VIG_FRAG,
    uniforms: { uK: { value: 0 }, uAspect: { value: 16 / 9 }, uTime: { value: 0 }, uInk: { value: new THREE.Color('#0d0a1c') } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(geo, mat);
  quad.frustumCulled = false;
  quad.renderOrder = 999;
  quad.visible = false;
  quad.name = 'ew-feel-vignette';
  root?.add(quad);

  function rumble(name) {
    if (!rumbleOn || reduced()) return;
    playRumble(nav, RUMBLE[name]);
  }

  function endSequence() {
    if (seq && seq.started && !seq.ended) ctx.emit?.('feel:lastkill', { phase: 'end' });
    seq = null;
  }

  function onEvent(type, d = {}) {
    switch (type) {
      case 'impact': {
        const w = TIMESCALE[d.weight] ? d.weight : 'light';
        ctx.feel?.trigger(w, { reduced: reduced() });
        rumble(w);
        break;
      }
      case 'last-kill':
        endSequence();
        ctx.feel?.trigger('lastKill', { reduced: reduced() });
        seq = lastKillSeq();
        lastPos = { x: d.x ?? 0, z: d.z ?? 0 };
        rumble('lastKill');
        break;
      case 'player-revive':
      case 'death-defiance':
        ctx.feel?.trigger('defiance', { reduced: reduced() });
        ctx.emit?.('camera:punch', { ...DEFIANCE_PUNCH });
        defianceT = 0;
        rumble('defiance');
        break;
      case 'chamber':
        endSequence();
        ctx.feel?.reset();
        defianceT = -1;
        vigTarget = 0;
        break;
      case 'settings':
        if (d && typeof d.rumble === 'boolean') rumbleOn = d.rumble;
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- per fixed real step (a ctx system: debug.step drives it too)
  const system = {
    update(dt, c, running) {
      if (running === false) return;
      if (seq) {
        const ev = stepLastKill(seq, dt);
        if (ev === 'start') {
          ctx.emit?.('feel:lastkill', { phase: 'start', x: lastPos.x, z: lastPos.z });
          ctx.emit?.('camera:punch', { ...LAST_KILL_PUNCH });
        } else if (ev === 'end') {
          ctx.emit?.('feel:lastkill', { phase: 'end' });
          seq = null;
        }
      }
      if (defianceT >= 0) {
        defianceT += dt;
        if (defianceT > durationOf(TIMESCALE.defiance)) defianceT = -1;
      }
      const lk = lastKillVignette(seq);
      const df = defianceT >= 0 ? Math.max(0, 1 - defianceT / durationOf(TIMESCALE.defiance)) * 0.7 : 0;
      vigTarget = Math.max(lk, df) * (reduced() ? 0.55 : 1);
      // while time is slowed the sim's shake decays slowly too: the rest of the decay happens in screen time here
      const st = ctx.sim?.state;
      const s = ctx.feel?.scale ?? 1;
      if (st && st.shake > 0 && s < 1) st.shake *= Math.exp((-dt * (1 - s)) / SHAKE_TAU);
    },
  };
  ctx.addSystem?.(system);

  return {
    onEvent,
    /** Per rendered frame: draw the vignette. */
    update(dt) {
      vig += (vigTarget - vig) * (1 - Math.exp(-dt * 30));
      if (vigTarget === 0 && vig < 0.003) vig = 0;
      quad.visible = vig > 0.003;
      if (quad.visible) {
        mat.uniforms.uK.value = vig;
        mat.uniforms.uAspect.value = ctx?.view?.aspect || ctx?.view?.camera?.aspect || 16 / 9;
      }
    },
    /** Debug: the state of the sequence. */
    state: () => ({ seq: seq ? { ...seq } : null, vignette: vig, scale: ctx.feel?.scale ?? 1, rumble: rumbleOn }),
    dispose() {
      const list = ctx.systems;
      if (Array.isArray(list)) {
        const i = list.indexOf(system);
        if (i >= 0) list.splice(i, 1);
      }
      root?.remove(quad);
      geo.dispose();
      mat.dispose();
    },
  };
}
