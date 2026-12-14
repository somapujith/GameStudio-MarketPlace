// Tiffin Centre in-game HUD. Props: { session, scene, audio?, onMute?, muted?, onRunner? }.
//   session  the SESSION INTERFACE of docs/TIFFIN_CENTRE_PLAN.md section 4 (read through useSession)
//   scene    the Scene API of docs/TIFFIN_CENTRE_PLAN.md (pick, project, setHighlight, and for first person lookBy, lookAt, getLook, setSpeaking;
//            all optional-chained: a missing scene only disables the 3D taps and the head turning)
//   audio    optional: the audio object (speak(utterance), setSpeechEnabled(bool), isSpeechAvailable(lang)) for customer voices
//   onMute / muted   optional: shows the mute button
//   onLeave  optional (co-op tables): shows a Leave button in the top bar's pause slot and hides the glue's own `.tc-leave` (class `tc-hud--has-leave`)
//   onRunner(runner) optional: receives the action runner (runner.x(), runner.at(), runner.snapshot(), runner.subscribe(fn))
// Mount it over the canvas in the game route; it is pointer-transparent except for its own controls and a canvas pick layer.
import { memo, startTransition, useEffect, useReducer } from 'react';
import { sessionSnapshot } from '../../session/index.js';
import HudLayer from './HudLayer.jsx';

/**
 * The session snapshot for the HUD, re-rendered on every notification of the session (no clock pulses: every moving part of the HUD runs on the frame bus) as a
 * React TRANSITION: a notification's HUD render is time-sliced (React yields to the browser every ~5 ms) instead of one synchronous task inside a frame (one
 * re-render of the whole HUD per notification was ~25 ms of main thread at 4x CPU, and a busy shift has several notifications a second: docs/people/floor-cpu.md).
 * What the HUD shows can trail the session by a frame; input never waits for it.
 */
function useHudSession(session) {
  const [, bump] = useReducer((n) => (n + 1) % 1e9, 0);
  useEffect(() => {
    if (!session) return undefined;
    return session.subscribe(() => startTransition(() => bump()));
  }, [session]);
  return sessionSnapshot(session);
}

function Hud({ session, scene, audio, onMute, muted, onRunner, onLeave }) {
  const snap = useHudSession(session);
  if (!session || !snap) return null;
  return (
    <HudLayer
      session={session}
      scene={scene}
      audio={audio}
      state={snap.state}
      tickAt={snap.tickAt}
      status={snap.status}
      connection={snap.connection}
      onMute={onMute}
      muted={muted}
      onRunner={onRunner}
      onLeave={onLeave}
    />
  );
}

// the HUD renders from its own subscription (above); the parent's re-render on the same notification is skipped while its props are unchanged
export default memo(Hud);
