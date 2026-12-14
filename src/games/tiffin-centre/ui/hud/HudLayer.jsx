// The in-game overlay controller. Takes the session snapshot (from useSession, see Hud.jsx) and wires:
//   taps on the 3D scene (scene.pick) / DOM controls / keys  ->  decideAction  ->  the tutorial gate  ->  the action runner (walk, then work)
//   the operations layer (stock bars, prep sheet, Tend buttons and T, gas Swap, sold-out board, events banner) rides on the same path:
//   prep / collectPrep / tend / swapGas walk first (the prep counter is behind the cook: the head turns round to it); board / buy act at once
//   drags on the 3D scene / look keys -> scene.lookBy (first-person head turn, with inertia); off-screen targets -> scene.lookAt
//   session events -> toasts, +rupee pops, heart cracks, emotes, aria-live announcements; tutorial spotlight -> scene highlight + pulses
//   customer speech (dialogue director) -> speech bubbles over heads, the subtitle strip, the voice and the moving mouth
// Split from Hud.jsx so it renders (and is tested) without the session hook.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatINR } from '@shared/format.js';
import { LAYOUT, PREP_STATION } from '@shared/tiffin-centre/catalog.js';
import { useReducedMotion } from '@/components/shell/hooks.js';
import ActionSheet from './ActionSheet.jsx';
import Availability from './Availability.jsx';
import BoardSheet from './BoardSheet.jsx';
import CoopBar from './CoopBar.jsx';
import EdgeIndicators from './EdgeIndicators.jsx';
import HandsTray from './HandsTray.jsx';
import HudIcon from './HudIcon.jsx';
import OrderRail from './OrderRail.jsx';
import PrepSheet from './PrepSheet.jsx';
import { HelpCard, QuickBar } from './QuickBar.jsx';
import StallStatus from './StallStatus.jsx';
import StationsDock from './StationsDock.jsx';
import { GlossLive, SubtitleStrip } from './Subtitles.jsx';
import TendButton from './TendButton.jsx';
import Toasts from './Toasts.jsx';
import TopBar from './TopBar.jsx';
import WorldBubbles from './WorldBubbles.jsx';
import { HudContext, useActionRunner, useEvent, useHudBus } from './hooks.js';
import {
  BIN_TARGET, GATE_TEXT, activeCustomers, availability, bestTarget, cookAction, cookReason, customerTarget, decideAction, dishInfo, effectiveHand, eventNotice, gateDecision,
  isActionAllowed, nearestTarget, patienceWarnings, pendingTarget, placeName, playerChanges, prepButtonGate, runOutAlerts, slotTarget, spotKeys, stationTarget, targetKey,
  teammates, urgentPaying,
} from './hudLogic.js';
import { boardMap, boardView, dishShort, gasView, opsOn, prepView, tendHotkeyTarget, tendView } from './opsLogic.js';
import { LOOK, createGesture, isTurned, lookKeyIntent, stepInertia } from './look.js';
import { pickBubbles, pickSubtitle } from './dialogue.js';
import { createProjector } from './projector.js';
import { freeBounds } from './EdgeIndicators.jsx';
import { usePrefs } from './prefs.js';
import { useDialogue } from './useDialogue.js';
import { createPointerGuard, useFullscreen, useTouchDevice } from './mobileUi.js';
import { hudIntervalMs } from './hudRate.js';
import './hud.css';

const EMPTY = new Set();
const TOAST_MS = 2600;
const spotXOf = (c) => LAYOUT.spotX(c.spot);

export default function HudLayer({ session, scene, audio = null, state, tickAt, status, connection, onMute, muted, onRunner, onLeave, reducedOverride }) {
  const osReduced = useReducedMotion();
  const reduced = reducedOverride ?? osReduced;
  // the per-frame HUD runs at most `hudHz` times a second on tiers that set it (quality.js; hudRate.js): read each frame, so a tier change applies at once
  const { bus, live } = useHudBus(() => hudIntervalMs(sceneRef.current));
  const meId = session?.meId;
  live.set(state, tickAt, status, meId);

  const hands = state?.players?.[meId]?.hands || [];
  const [selHand, setSelHand] = useState(0);
  const sel = effectiveHand(hands, selHand);
  const selRef = useRef(sel);
  selRef.current = sel;

  const [sheet, setSheet] = useState(null);
  const sheetRef = useRef(null);
  sheetRef.current = sheet;
  // the operations panels: { kind: 'prep', item? } (the back counter) | { kind: 'board' } (the sold-out board)
  const [panel, setPanel] = useState(null);
  const panelRef = useRef(null);
  panelRef.current = panel;
  const [toasts, setToasts] = useState([]);
  const [liveMsgs, setLiveMsgs] = useState([]);
  const [pops, setPops] = useState([]);
  const [floats, setFloats] = useState([]);
  const [lost, setLost] = useState({ n: 0, idx: -1 });
  const [prefs, setPrefs] = usePrefs();
  const projector = useMemo(() => createProjector(), []);
  const dlg = useDialogue(session, audio, { scene });
  const touch = useTouchDevice(); // touch-first screen? (decides the touch / keyboard wording): the rule shared with the pause menu and the start screen
  const fullscreen = useFullscreen();
  useEffect(() => {
    session?.tutorial?.setPointer?.(touch ? 'touch' : 'keyboard');
  }, [touch, session]);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef(false);
  helpRef.current = helpOpen;
  const [turned, setTurned] = useState(false);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  // what the tutorial step allows: the driver's allows(type) (it lets every action it does not teach through, so the operations layer is never
  // blocked by a lesson list), else its `allowed` list (null = anything), else everything
  const allowedNow = () => {
    const t = session?.tutorial;
    if (!t) return undefined;
    if (typeof t.allows === 'function') return (a) => t.allows(a.type);
    return t.allowed;
  };
  // the head: true while the scene holds it on a target (lookAt) so a drag has to let go first
  const pinned = useRef(false);

  // ---- little helpers -----------------------------------------------------------------------------------------------------
  const ids = useRef(0);
  const timers = useRef(new Set());
  const recent = useRef(new Map());
  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  };
  const push = (n) => {
    if (!n?.text) return;
    const now = Date.now();
    if (now - (recent.current.get(n.text) || 0) < 700) return; // the same line twice in a blink is noise
    recent.current.set(n.text, now);
    const id = ++ids.current;
    setLiveMsgs((l) => [...l.slice(-3), { id, text: n.text }]);
    later(() => setLiveMsgs((l) => l.filter((x) => x.id !== id)), 8000);
    if (n.toast === false) return;
    setToasts((l) => [...l.slice(-2), { id, ...n }]);
    later(() => setToasts((l) => l.filter((x) => x.id !== id)), TOAST_MS);
  };
  const announce = (text) => push({ text, toast: false });

  // ---- scene highlight: flash > keyboard focus ring > keyboard walk > tutorial spotlight ---------------------------------------
  const hl = useRef({ flash: null, focus: null, kb: null, spot: null });
  const applyHighlight = () => {
    const h = hl.current;
    scene?.setHighlight?.(h.flash ?? h.focus ?? h.kb ?? h.spot ?? null);
  };
  const flash = (target) => {
    hl.current.flash = target;
    applyHighlight();
    later(() => {
      if (hl.current.flash === target) {
        hl.current.flash = null;
        applyHighlight();
      }
    }, 2500);
  };
  const spotlight = session?.tutorial?.spotlight ?? session?.tutorial?.step?.spotlight ?? null;
  const spotJson = JSON.stringify(spotlight);
  const spot = useMemo(() => (spotlight ? spotKeys(spotlight, state) : EMPTY), [spotJson, state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    hl.current.spot = spotlight ? { ...spotlight, station: spotlight.station ?? spotlight.id } : null;
    applyHighlight();
    return () => {
      hl.current.spot = null;
      applyHighlight();
    };
  }, [spotJson, scene]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sc = sceneRef.current;
    if (!spotlight?.look || !sc?.lookAt) return undefined;
    const st = live.state;
    const id = spotlight.id ?? spotlight.station;
    const target = spotlight.kind === 'customer' ? (id !== undefined && id !== null ? customerTarget(id) : (activeCustomers(st)[0] ? customerTarget(activeCustomers(st)[0].id) : null)) : { ...spotlight, station: id };
    if (!target) return undefined;
    let off = true;
    try {
      const p = sc.project?.(target, { x: 0, y: 0, visible: false });
      const w = rootRef.current?.clientWidth || window.innerWidth;
      const h = rootRef.current?.clientHeight || window.innerHeight;
      off = !p || p.visible === false || !(p.x > 0 && p.x < w && p.y > 0 && p.y < h);
    } catch {
      off = true;
    }
    if (!off) return undefined;
    pinned.current = true;
    sc.lookAt(target);
    return () => {
      if (pinned.current) {
        pinned.current = false;
        sceneRef.current?.lookAt?.(null);
      }
    };
  }, [spotJson, scene]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the action runner ----------------------------------------------------------------------------------------------------
  const actions = useActionRunner(session, scene, {
    selectedHandRef: selRef,
    onRefused: () => push({ text: session?.lastError || 'Cannot do that', tone: 'bad', icon: 'alarm' }),
    onDrop: () => push({ text: 'Too late: that changed', tone: 'warn', icon: 'alarm' }),
  });
  useEffect(() => {
    onRunner?.(actions.runner);
  }, [actions.runner, onRunner]);
  const walking = actions.snap.pending?.keys ?? EMPTY;
  const pending = actions.snap.pending;

  // ---- what a target does ----------------------------------------------------------------------------------------------------
  const kbOn = useRef(false);
  const perform = (d) => {
    if (!d) return;
    if (d.type === 'sheet') setSheet({ station: d.station, slot: d.slot });
    else if (d.type === 'prepsheet') openPrep();
    else if (d.type === 'dispatch') actions.request(d.action);
    else if (d.type === 'hint') push({ text: d.text, tone: 'warn', icon: 'alarm' });
  };
  const notYet = () => push({ text: session?.tutorial?.notYet || GATE_TEXT, tone: 'warn', icon: 'help' });
  const canMove = () => {
    if (isActionAllowed(allowedNow(), { type: 'move' })) return true;
    notYet();
    return false;
  };
  const onTarget = (target) => {
    const st = live.state;
    if (!st || live.status !== 'playing') return;
    // a tutorial step may only allow some actions: a refused one gets a friendly "not yet", a tap on a place may just walk there
    const g = gateDecision(decideAction(st, target, { meId, selectedHand: selRef.current }), target, allowedNow(), st);
    if (g.blocked) notYet();
    else if (g.walk) actions.walkTo(g.walk);
    else perform(g.go);
  };
  const onSlot = (station, slot) => onTarget(slotTarget(station, slot));
  const pickSheetDish = (dish) => {
    const s = sheetRef.current;
    if (!s) return;
    if (!isActionAllowed(allowedNow(), { type: 'cook' })) {
      setSheet(null);
      notYet();
      return;
    }
    // the engine would refuse it: say why in its own words (and, when the shelf is short, go to the back counter for it)
    const why = cookReason(live.state, s.station, dish);
    if (why) {
      push({ text: why, tone: 'warn', icon: 'alarm' });
      const short = dishShort(live.state, dish);
      if (short) {
        setSheet(null);
        openPrep(short.item);
      }
      return;
    }
    setSheet(null);
    actions.request(cookAction(s.station, s.slot, dish));
  };

  // ---- the operations layer: prep counter, tending, gas, the board, the market ------------------------------------------------------
  const notify = (text) => push({ text, tone: 'warn', icon: 'alarm' });
  /** Send an action that has nowhere to walk to (board, buy): gated by the tutorial, refusals toast the engine's words. */
  const sendNow = (action) => {
    if (!isActionAllowed(allowedNow(), action)) {
      notYet();
      return false;
    }
    const ok = session?.dispatch ? session.dispatch(action) !== false : false;
    if (!ok) push({ text: session?.lastError || 'Cannot do that', tone: 'bad', icon: 'alarm' });
    return ok;
  };
  /** Turn the head round to the prep counter (it is behind the cook) and keep it there while the sheet is open. */
  const lookToPrep = () => {
    stopInertia();
    autoLook.current.on = false;
    clearTimeout(autoLook.current.timer);
    pinned.current = true;
    sceneRef.current?.lookAt?.(stationTarget(PREP_STATION));
  };
  const openPrep = (item = null) => {
    const st = live.state;
    if (!st || live.status !== 'playing' || !opsOn(st)) return;
    const gate = prepButtonGate(allowedNow(), actions.runner.at() === PREP_STATION);
    if (gate !== 'open') {
      // a step that only allows walking ("tap the glowing counter"): the Prep button just walks to the back counter
      if (gate === 'walk') actions.walkTo(PREP_STATION);
      else notYet();
      return;
    }
    setSheet(null);
    setPanel({ kind: 'prep', item });
    if (actions.runner.at() !== PREP_STATION && canMove()) actions.walkTo(PREP_STATION);
    lookToPrep();
  };
  const openBoard = () => {
    if (!live.state || live.status !== 'playing' || !boardView(live.state)) return; // no board until the stock switch is on (tutorial)
    if (!isActionAllowed(allowedNow(), { type: 'board' })) {
      notYet();
      return;
    }
    setSheet(null);
    setPanel({ kind: 'board' });
  };
  const closePanel = () => {
    const was = panelRef.current;
    setPanel(null);
    if (was?.kind === 'prep') releasePin();
  };
  const doPrep = (item) => {
    const v = prepView(live.state);
    const it = v?.items.find((x) => x.item === item);
    if (!v || !it) return;
    if (it.block?.hard) {
      notify(it.block.reason);
      return;
    }
    if (!isActionAllowed(allowedNow(), { type: 'prep' })) {
      notYet();
      return;
    }
    actions.request({ type: 'prep', station: PREP_STATION, slot: v.free, item });
  };
  const doCollect = (slot) => {
    if (!isActionAllowed(allowedNow(), { type: 'collectPrep' })) {
      notYet();
      return;
    }
    actions.request({ type: 'collectPrep', station: PREP_STATION, slot });
  };
  const doBuy = (item, n) => sendNow({ type: 'buy', item, n });
  const doBoard = (dish, on) => sendNow({ type: 'board', dish, on });
  const doTend = (view) => {
    if (!view) return;
    if (!view.canTend) {
      push({ text: `${placeName(view.id, live.state)}: already clean`, tone: 'info', icon: 'check' });
      return;
    }
    if (!isActionAllowed(allowedNow(), { type: 'tend' })) {
      notYet();
      return;
    }
    actions.request({ type: 'tend', station: view.id });
  };
  const doSwap = () => {
    const g = gasView(live.state);
    if (!g) return;
    if (g.reason) {
      notify(g.reason);
      return;
    }
    if (!isActionAllowed(allowedNow(), { type: 'swapGas' })) {
      notYet();
      return;
    }
    actions.request({ type: 'swapGas' });
  };
  const renderTend = (st) => {
    const v = tendView(state, st.id);
    return v ? <TendButton view={v} onTend={doTend} spotOn={spot.has(`tend:${st.id}`)} walkOn={walking.has(`tend:${st.id}`)} /> : null;
  };
  const prep = useMemo(() => prepView(state), [state]);
  const board = useMemo(() => boardMap(state), [state]);
  // while the prep sheet is open the scene lets go of the head after a few seconds: hold it on the back counter
  const prepOpen = panel?.kind === 'prep';
  useEffect(() => {
    if (!prepOpen) return undefined;
    const t = setInterval(() => {
      if (pinned.current) sceneRef.current?.lookAt?.(stationTarget(PREP_STATION));
    }, 2500);
    return () => clearInterval(t);
  }, [prepOpen]);
  const avail = useMemo(() => availability(state, meId), [state, meId]);
  const onChip = (dish) => {
    if (live.status !== 'playing') return;
    const best = bestTarget(live.state, dish);
    const name = dishInfo(dish).name;
    const short = dishShort(live.state, dish);
    if (short && best?.mode !== 'take') {
      // nothing ready and the shelf cannot make it: the answer is at the back counter
      push({ text: `${name}: out of ${short.name.toLowerCase()}`, tone: 'warn', icon: 'basket' });
      openPrep(short.item);
      return;
    }
    if (!best) {
      push({ text: `${name}: no free slot`, tone: 'warn', icon: 'alarm' });
      return;
    }
    if (!isActionAllowed(allowedNow(), { type: best.mode === 'cook' ? 'cook' : 'take' })) {
      notYet();
      return;
    }
    flash(slotTarget(best.station, best.slot));
    actions.walkTo(best.station);
    if (best.mode === 'cook') setSheet({ station: best.station, slot: best.slot, dish });
    else push({ text: `${name} is ready at ${placeName(best.station, live.state)}: tap it to take`, tone: 'info', icon: 'check' });
  };
  const onTrash = useEvent(() => onTarget(BIN_TARGET));

  // ---- session events -> notices --------------------------------------------------------------------------------------------------
  useEffect(() => {
    if (!session?.subscribe) return undefined;
    let prev = session.state || null;
    let prevAvail = prev ? availability(prev, session.meId) : null;
    let prevPlayers = session.players || [];
    return session.subscribe(({ state: st, events }) => {
      if (!st) return;
      for (const ev of events || []) {
        const n = eventNotice(ev, st, session.meId, formatINR);
        if (n) {
          if (n.collect) {
            const id = ++ids.current;
            setPops((l) => [...l.slice(-2), { id, amount: n.collect.amount }]);
            later(() => setPops((l) => l.filter((p) => p.id !== id)), 1400);
          }
          if (n.emote) {
            const id = ++ids.current;
            setFloats((l) => [...l.slice(-5), { id, ...n.emote }]);
            later(() => setFloats((l) => l.filter((f) => f.id !== id)), 2400);
          }
          push(n);
        }
        if (ev.type === 'life-lost') {
          setLost((l) => ({ n: l.n + 1, idx: ev.lives }));
          later(() => setLost((l) => ({ ...l, idx: -1 })), 1000);
        }
      }
      for (const w of patienceWarnings(prev, st)) push(w);
      const a = availability(st, session.meId);
      for (const r of runOutAlerts(prevAvail, a)) announce(r.text);
      for (const c of playerChanges(prevPlayers, session.players || [], session.meId)) {
        push(c.type === 'left' ? { text: `${c.name} left the table`, tone: 'warn', icon: 'users' } : { text: `${c.name} is back`, tone: 'good', icon: 'users' });
      }
      prev = st;
      prevAvail = a;
      prevPlayers = session.players || [];
    });
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- looking around: drag, flick, keys, "turn to my target" ---------------------------------------------------------------------
  const pickRef = useRef(null);
  const hoverRaf = useRef(0);
  const rootRef = useRef(null);
  const gesture = useRef(null);
  if (!gesture.current) gesture.current = createGesture();
  const autoLook = useRef({ on: false, timer: 0 });
  const inertia = useRef({ v: { vYaw: 0, vPitch: 0 }, raf: 0 });
  const stopInertia = () => {
    if (inertia.current.raf) cancelAnimationFrame(inertia.current.raf);
    inertia.current = { v: { vYaw: 0, vPitch: 0 }, raf: 0 };
  };
  // Any look the PLAYER makes cancels a flick and an automatic turn.
  const releasePin = () => {
    if (!pinned.current) return;
    pinned.current = false;
    sceneRef.current?.lookAt?.(null);
  };
  const manualLook = (intent) => {
    stopInertia();
    autoLook.current.on = false;
    clearTimeout(autoLook.current.timer);
    const sc = sceneRef.current;
    if (intent === 'recentre') {
      pinned.current = false;
      sc?.lookAt?.(null);
    } else {
      releasePin();
      sc?.lookBy?.(intent.dYaw, intent.dPitch);
    }
  };
  const startInertia = (v) => {
    if (reduced || !sceneRef.current?.lookBy) return;
    if (Math.hypot(v.vYaw, v.vPitch) < LOOK.minSpeed * 3) return;
    let last = performance.now();
    inertia.current = { v, raf: 0 };
    const step = (t) => {
      const r = stepInertia(inertia.current.v, Math.min(0.05, (t - last) / 1000));
      last = t;
      sceneRef.current?.lookBy?.(r.dYaw, r.dPitch);
      inertia.current.v = r.v;
      inertia.current.raf = r.done ? 0 : requestAnimationFrame(step);
    };
    inertia.current.raf = requestAnimationFrame(step);
  };
  const lookAtCustomer = (id) => {
    stopInertia();
    autoLook.current.on = false;
    clearTimeout(autoLook.current.timer);
    pinned.current = true;
    sceneRef.current?.lookAt?.(customerTarget(id));
  };
  const keyRef = useRef(null);
  keyRef.current = { actions, onTarget, push, session, canMove, manualLook, openPrep, openBoard, doTend };

  // ---- keyboard: A/D or arrows walk, Space/E acts, Z/X (or Shift+arrows) look, V recentres, C collects, ? help, Esc closes / pauses ----
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target;
      const tag = tg?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tg?.isContentEditable) return;
      if (sheetRef.current || panelRef.current) return; // a sheet owns its keys while open
      const { actions: A, onTarget: go, push: say, session: S, canMove: mayMove, manualLook: lookTo, openPrep: openThePrep, openBoard: openTheBoard, doTend: tendIt } = keyRef.current;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'Escape') {
        if (helpRef.current) {
          e.preventDefault();
          setHelpOpen(false);
          return;
        }
        if (S?.mode !== 'online' && live.status === 'playing' && typeof S?.pause === 'function') {
          e.preventDefault();
          S.pause();
        }
        return;
      }
      if (k === '?') {
        e.preventDefault();
        setHelpOpen((o) => !o);
        return;
      }
      if (live.status !== 'playing') return;
      const look = lookKeyIntent(e);
      if (look) {
        e.preventDefault();
        lookTo(look);
        return;
      }
      const dir = k === 'a' || k === 'ArrowLeft' ? -1 : k === 'd' || k === 'ArrowRight' ? 1 : 0;
      if (dir) {
        e.preventDefault();
        kbOn.current = true;
        if (mayMove()) A.nudge(dir);
        return;
      }
      const onButton = !!tg?.closest?.('button, a, [role="button"]');
      if (k === 'e' || (k === ' ' && !onButton)) {
        e.preventDefault();
        kbOn.current = true;
        const t = nearestTarget(live.state, A.runner.x());
        if (t) go(t);
        else say({ text: 'Nothing here: walk to a station or a customer', tone: 'warn', icon: 'alarm' });
        return;
      }
      if (k === 't') {
        // T tends the pan nearest to the cook (the one that needs it when several are near): wipe the tawa, skim the kadai, top up the steamer
        const id = tendHotkeyTarget(live.state, A.runner.x());
        if (id) {
          e.preventDefault();
          tendIt(tendView(live.state, id));
        }
        return;
      }
      if (k === 'p') {
        if (opsOn(live.state)) {
          e.preventDefault();
          openThePrep();
        }
        return;
      }
      if (k === 'b') {
        if (opsOn(live.state)) {
          e.preventDefault();
          openTheBoard();
        }
        return;
      }
      if (k === 'c') {
        const c = urgentPaying(live.state);
        if (c) {
          e.preventDefault();
          go(customerTarget(c.id));
        }
      }
    };
    const onPointer = () => {
      if (kbOn.current) {
        kbOn.current = false;
        hl.current.kb = null;
        applyHighlight();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the avatar's ring in the 3D scene follows the nearest target while the keyboard walks
  useEffect(() => {
    let lastKey = '';
    return bus.add(() => {
      const next = kbOn.current && live.state ? nearestTarget(live.state, actions.runner.x()) : null;
      const key = next ? `${next.kind}:${next.id ?? ''}` : '';
      if (key !== lastKey) {
        lastKey = key;
        hl.current.kb = next;
        applyHighlight();
      }
    });
  }, [bus, live, actions.runner]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- pointer on the canvas: tap works, drag looks -------------------------------------------------------------------------------------
  // Fingers: ONE finger taps or looks; a second finger (a pinch, a two-finger scroll the browser might try) cancels the gesture and nothing
  // acts until every finger is up. Taps need a short, still press (look.js: touch slop and tap time).
  const guard = useRef(null);
  if (!guard.current) guard.current = createPointerGuard();
  const onPickDown = (e) => {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    stopInertia();
    if (guard.current.add(e.pointerId) === 'multi') {
      gesture.current.cancel();
      if (pickRef.current) delete pickRef.current.dataset.look;
      return;
    }
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* a synthetic or already released pointer */
    }
    gesture.current.down({ x: e.clientX, y: e.clientY, t: e.timeStamp, pointerType: e.pointerType, button: e.button, viewportWidth: rootRef.current?.clientWidth || window.innerWidth });
  };
  const onPickMove = (e) => {
    if (guard.current.blocked) return;
    if (gesture.current.active) {
      const r = gesture.current.move({ x: e.clientX, y: e.clientY, t: e.timeStamp });
      if (r) {
        autoLook.current.on = false;
        clearTimeout(autoLook.current.timer);
        releasePin();
        sceneRef.current?.lookBy?.(r.look.dYaw, r.look.dPitch);
        if (pickRef.current) pickRef.current.dataset.look = '1';
      }
      return;
    }
    if (e.pointerType !== 'mouse' || hoverRaf.current || !scene?.pick) return;
    const { clientX, clientY } = e;
    hoverRaf.current = requestAnimationFrame(() => {
      hoverRaf.current = 0;
      if (pickRef.current) pickRef.current.style.cursor = scene.pick(clientX, clientY) ? 'pointer' : 'grab';
    });
  };
  const onPickUp = (e) => {
    if (pickRef.current) delete pickRef.current.dataset.look;
    const wasMulti = guard.current.remove(e.pointerId);
    if (wasMulti) {
      gesture.current.cancel();
      return;
    }
    const r = gesture.current.up({ t: e.timeStamp });
    if (!r) return;
    if (r.type === 'drag') {
      startInertia({ vYaw: r.vYaw, vPitch: r.vPitch });
      return;
    }
    if (sheetRef.current) {
      setSheet(null);
      return;
    }
    const t = scene?.pick?.(r.x, r.y);
    if (t) onTarget(t);
  };
  const onPickCancel = (e) => {
    guard.current.remove(e.pointerId);
    gesture.current.cancel();
    if (pickRef.current) delete pickRef.current.dataset.look;
  };
  useEffect(
    () => () => {
      if (hoverRaf.current) cancelAnimationFrame(hoverRaf.current);
      stopInertia();
      clearTimeout(autoLook.current.timer);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // When the job you queued is about something off screen, turn your head to it (and turn back a moment after it is done).
  const pendingKey = pending ? targetKey(pendingTarget(pending.action)) : '';
  useEffect(() => {
    const sc = sceneRef.current;
    const t = pending ? pendingTarget(pending.action) : null;
    const al = autoLook.current;
    if (t && sc?.lookAt) {
      let off = true;
      try {
        const p = sc.project?.(t, { x: 0, y: 0, visible: false });
        const w = rootRef.current?.clientWidth || window.innerWidth;
        const h = rootRef.current?.clientHeight || window.innerHeight;
        off = !p || p.visible === false || !(p.x > 0 && p.x < w && p.y > 0 && p.y < h);
      } catch {
        off = false;
      }
      if (off) {
        clearTimeout(al.timer);
        pinned.current = true;
        sc.lookAt(t);
        al.on = true;
      }
    } else if (al.on) {
      clearTimeout(al.timer);
      al.timer = setTimeout(() => {
        if (al.on) {
          al.on = false;
          // the open prep sheet keeps the head on the back counter until it is closed
          if (panelRef.current?.kind === 'prep') return;
          pinned.current = false;
          sceneRef.current?.lookAt?.(null);
        }
      }, 900);
    }
  }, [pendingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Feed where the head points to the tutorial (a step may wait for a look around) and light the recentre button.
  useEffect(() => {
    let last = 0;
    let wasTurned = false;
    return bus.add((t) => {
      if (t - last < 120) return;
      last = t;
      const look = sceneRef.current?.getLook?.();
      if (!look) return;
      try {
        session?.tutorial?.noteLook?.(look);
      } catch {
        /* the tutorial must never break the HUD */
      }
      const now = isTurned(look);
      if (now !== wasTurned) {
        wasTurned = now;
        setTurned(now);
      }
    });
  }, [bus, session]);

  // While any sheet (cook / action sheet, prep, board) is open the game root says so (`data-hud-sheet`): the tutorial's coach card folds to
  // its one-line bar and the sheet is inset clear of it, so no coach element can lie over a sheet's tappable rows.
  const sheetOpen = !!sheet || !!panel;
  useEffect(() => {
    const host = rootRef.current?.parentElement;
    if (!host || !sheetOpen) return undefined;
    host.setAttribute('data-hud-sheet', '1');
    return () => host.removeAttribute('data-hud-sheet');
  }, [sheetOpen]);

  // Publish where the HUD's bands end on the game root: `--tc-hud-top` (the bottom edge of the banner and takings plate), `--tc-hud-bottom` (the top
  // of the hands and dock, as a distance from the bottom), `--tc-hud-left` / `--tc-hud-right` (the order rail and the dish board), so the coach bar (a
  // sibling layer in ui/menus) sits in the free middle of the stall and clear of the HUD. The projector also learns the HUD's size here.
  const hasState = !!state;
  useEffect(() => {
    const root = rootRef.current;
    const host = root?.parentElement;
    if (!root || !host) return undefined;
    const measure = () => {
      const top = host.getBoundingClientRect().top;
      const w = root.clientWidth || 1;
      let bottom = 0;
      for (const sel of ['.tc-hud-top', '.tc-hud-coop', '.tc-hud-board']) {
        const el = root.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.width >= w * 0.6) bottom = Math.max(bottom, r.bottom - top);
      }
      host.style.setProperty('--tc-hud-top', `${Math.ceil(bottom + 8)}px`);
      const hostBox = host.getBoundingClientRect();
      let lowest = hostBox.height;
      for (const sel of ['.tc-hud-bottom', '.tc-hud-railbox']) {
        const el = root.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.width >= w * 0.6) lowest = Math.min(lowest, r.top - hostBox.top);
      }
      host.style.setProperty('--tc-hud-bottom', `${Math.ceil(hostBox.height - lowest + 8)}px`);
      // the free middle between the order rail (left) and the dish board (right): the coach bar is centred in it
      const rr = root.querySelector('.tc-hud-railbox')?.getBoundingClientRect();
      const bb = root.querySelector('.tc-hud-board')?.getBoundingClientRect();
      const left = rr && rr.height > 0 && rr.width < w * 0.6 ? Math.max(0, rr.right - hostBox.left) + 8 : 0;
      const right = bb && bb.height > 0 && bb.width < w * 0.6 ? Math.max(0, hostBox.right - bb.left) + 8 : 0;
      host.style.setProperty('--tc-hud-left', `${Math.ceil(left)}px`);
      host.style.setProperty('--tc-hud-right', `${Math.ceil(right)}px`);
      projector.size.w = root.clientWidth;
      projector.size.h = root.clientHeight;
      // the bubbles' and edge chips' free rectangle, from here (a ResizeObserver callback: layout is clean) instead of a forced layout in a timer task
      projector.measureNow(freeBounds, root, root.clientWidth, root.clientHeight);
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    for (const sel of ['.tc-hud-top', '.tc-hud-board', '.tc-hud-coop', '.tc-hud-bottom', '.tc-hud-railbox', '.tc-hud-subs']) {
      const el = root.querySelector(sel);
      if (el) ro?.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      host.style.removeProperty('--tc-hud-top');
      host.style.removeProperty('--tc-hud-bottom');
      host.style.removeProperty('--tc-hud-left');
      host.style.removeProperty('--tc-hud-right');
    };
  }, [hasState, session?.mode, avail.length, projector]); // eslint-disable-line react-hooks/exhaustive-deps

  // stable handlers for the memoised quick bar (a skipped render must never keep a stale closure)
  const onRecentre = useEvent(() => manualLook('recentre'));
  const onHelp = useEvent(() => setHelpOpen((o) => !o));
  if (!state) return null;
  const online = session?.mode === 'online';
  const canPause = !online && typeof session?.pause === 'function';
  const leave = online && typeof onLeave === 'function' ? onLeave : null; // co-op: Leave takes the pause button's slot in the top bar
  const link = session?.link || { everOpen: true };
  const sessionConn = connection === 'open' ? 'open' : connection === 'closed' ? 'closed' : 'connecting';
  const mates = online ? teammates(state, session?.players || [], meId) : [];

  // speech: at most three bubbles (in view first, angriest first), one subtitle line (the newest in view, else the most urgent)
  const inView = projector.inView.size ? projector.inView : null;
  const bubbleIds = new Set(pickBubbles(dlg.active, { inView }));
  const subEntry = pickSubtitle(dlg.active, state, inView, 0);

  return (
    <HudContext.Provider value={{ bus, live }}>
      <div ref={rootRef} className={`tc-hud${reduced ? ' tc-hud--calm' : ''}${leave ? ' tc-hud--has-leave' : ''}`} data-mode={session?.mode || 'practice'} data-status={status} data-keyboard={kbOn.current ? '1' : '0'}>
        <div
          ref={pickRef}
          className="tc-hud-pick"
          aria-hidden="true"
          onPointerDown={onPickDown}
          onPointerMove={onPickMove}
          onPointerUp={onPickUp}
          onPointerCancel={onPickCancel}
          onContextMenu={(e) => e.preventDefault()}
        />
        <WorldBubbles
          scene={scene}
          state={state}
          onTarget={onTarget}
          projector={projector}
          getCookX={() => actions.runner.x()}
          spotXOf={spotXOf}
          speech={dlg.active}
          bubbleIds={bubbleIds}
          subs={prefs.subs}
          rootRef={rootRef}
          subId={subEntry?.u?.id ?? null}
        />
        <EdgeIndicators scene={scene} state={state} projector={projector} rootRef={rootRef} getCookX={() => actions.runner.x()} spotXOf={spotXOf} onLook={lookAtCustomer} reduced={reduced} />
        <TopBar
          state={state}
          reduced={reduced}
          pops={pops}
          lostN={lost.n}
          lostIdx={lost.idx}
          canPause={canPause}
          onPause={() => session?.pause?.()}
          onMute={onMute}
          muted={muted}
          onLeave={leave}
          fullscreen={touch ? fullscreen : null}
          touch={touch}
        />
        {online && (
          <CoopBar
            mates={mates}
            floats={floats}
            meId={meId}
            connection={sessionConn}
            link={link}
            onRetry={session?.retry}
            reduced={reduced}
            onEmote={(e) => session?.dispatch?.({ type: 'emote', e })}
          />
        )}
        <Availability rows={avail} onChip={onChip} board={board} onBoard={doBoard}>
          <StallStatus state={state} onStock={openPrep} onSwap={doSwap} onBoard={openBoard} forceOpen={walking.has('gas')} spot={spot} />
        </Availability>
        <SubtitleStrip entry={subEntry} subs={prefs.subs} token={subEntry?.u.customer} />
        <OrderRail state={state} hands={hands} spot={spot} walking={walking} onTarget={onTarget} onLook={lookAtCustomer} />
        <div className="tc-hud-bottom">
          {pending && (
            <div className="tc-hud-pending" role="status">
              <HudIcon name="walk" size={16} />
              <span>{`${pending.label}...`}</span>
              <button type="button" className="tc-hud-pending-x" onClick={actions.cancel} aria-label="Cancel that job">
                <HudIcon name="close" size={14} />
              </button>
            </div>
          )}
          <div className="tc-hud-utility">
            <HandsTray hands={hands} selectedHand={selHand} spot={spot} walking={walking} onSelect={setSelHand} onTrash={onTrash} />
            <QuickBar
              prefs={prefs}
              onPrefs={setPrefs}
              turned={turned}
              onRecentre={onRecentre}
              helpOpen={helpOpen}
              onHelp={onHelp}
            />
          </div>
          <StationsDock
            state={state}
            spot={spot}
            walking={walking}
            onSlot={onSlot}
            onFocusTarget={(t) => {
              hl.current.focus = t;
              applyHighlight();
            }}
            renderExtra={renderTend}
            prep={prep}
            onPrep={({ slot, ready }) => (ready ? doCollect(slot) : openPrep())}
          />
        </div>
        <Toasts toasts={toasts} live={liveMsgs} />
        <GlossLive items={dlg.gloss} />
        {helpOpen && <HelpCard touch={touch} onClose={() => setHelpOpen(false)} />}
        {sheet && <ActionSheet sheet={sheet} state={state} avail={avail} onPick={pickSheetDish} onClose={() => setSheet(null)} onTend={doTend} />}
        {panel?.kind === 'prep' && <PrepSheet state={state} selected={panel.item} onClose={closePanel} onPrep={doPrep} onCollect={doCollect} onBuy={doBuy} onNotify={notify} />}
        {panel?.kind === 'board' && <BoardSheet state={state} onClose={closePanel} onToggle={doBoard} />}
      </div>
    </HudContext.Provider>
  );
}
