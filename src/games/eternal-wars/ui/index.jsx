// The Eternal Wars UI root (UI agent), mounted by EternalWarsGame.jsx as <UiRoot game snap />. It talks to the game only through
// game.ctx and its events; `snap` is the ~10 Hz snapshot (missing keys are fine: the other parts fill them in parallel).
//   title (snap.phase 'title')  HUD  dialogue ('dialogue')  menus: offer, rack, pause, settings, dead, slice-end
//   transitions (`transition` events)  toasts  the hurt vignette  touch controls on touch devices
// Settings live in ctx.save 'settings' (settings.js). Keys pressed inside a menu are dropped when it closes, so the E that ended a
// conversation does not also press E in the world.
import './ew.css'; // first: the component sheets below override these base rules
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MenuLeaving, exitMsFor } from './menuExit.js';
import { useTouchDevice, useViewport } from '@/lib/mobile.js';
import Title from './Title.jsx';
import Hud from './Hud.jsx';
import Dialogue from './Dialogue.jsx';
import Transition from './Transition.jsx';
import TouchControls from './Touch.jsx';
import { ClearedBanner, HurtVignette, Toasts } from './Overlays.jsx';
import Offer from './menus/Offer.jsx';
import Rack from './menus/Rack.jsx';
import Pause from './menus/Pause.jsx';
import Settings from './menus/Settings.jsx';
import Dead, { SliceEnd } from './menus/Dead.jsx';
import Generic from './menus/Generic.jsx';
import { useDevice, watchDevice } from './device.js';
import { isCompact, uiScale } from './layout.js';
import { applySettings, loadSettings } from './settings.js';
import { installUiDebug } from './debug.js';
import { flushInput } from './flush.js';
import { setKeyBindings } from './format.js';
import * as INPUT from '../game/input.js';
import Gallery from './kit/Gallery.jsx';
import MotionLab from './kit/MotionLab.jsx';
import { preloadInk } from './kit/ink.js';

export { flushInput };

// The keycaps follow the game's binding table when game/input.js exports one (BINDINGS); until then, the defaults.
setKeyBindings(INPUT.BINDINGS || null);

/** Keep something mounted `ms` after it turns off (exit animations): 'on' | 'leaving' | 'off'. */
function useLinger(on, ms) {
  const [state, setState] = useState(on ? 'on' : 'off');
  useEffect(() => {
    if (on) {
      setState('on');
      return undefined;
    }
    setState((s) => (s === 'off' ? 'off' : 'leaving'));
    const t = setTimeout(() => setState('off'), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on ? 'on' : state;
}

const KNOWN = new Set(['dialogue', 'offer', 'rack', 'pause', 'settings', 'dead', 'slice-end']);

export default function UiRoot({ game, snap: liveSnap }) {
  const ctx = game.ctx;
  const vp = useViewport();
  const coarse = useTouchDevice();
  const device = useDevice();
  const [settings, setSettings] = useState(() => loadSettings(ctx));
  const [patch, setPatch] = useState(null);
  const settingsFrom = useRef(null);
  const lastDialogue = useRef(null);

  useEffect(() => watchDevice(), []);
  useEffect(() => preloadInk(), []); // the ink masks (an unloaded mask would hide its panel until the reveal ends)
  useEffect(() => {
    applySettings(ctx, loadSettings(ctx), { save: false }); // the saved quality / motion / volumes, once, for everyone listening
  }, [ctx]);
  useEffect(
    () =>
      ctx.on('menu', (d) => {
        if (d?.name == null) flushInput(ctx);
      }),
    [ctx],
  );
  useEffect(() => installUiDebug(game, setPatch), [game]);

  const snap = liveSnap && patch ? { ...liveSnap, ...patch } : liveSnap;
  const phase = snap?.phase;
  const menu = snap?.menu || null;
  const title = phase === 'title';

  // the title screen has no pause menu: Esc there would only dim it
  useEffect(() => {
    if (title && menu === 'pause') ctx.closeMenu();
  }, [ctx, title, menu]);

  if (snap?.dialogue) lastDialogue.current = snap.dialogue;
  const dlg = useLinger(menu === 'dialogue', 320);

  // menus play their exit: the closed menu stays mounted exitMsFor(menu) with the data it last showed (menuExit.js)
  const liveMenu = menu && menu !== 'dialogue' && !(title && menu === 'pause') ? menu : null;
  const frozen = useRef(null);
  if (liveMenu) frozen.current = { menu: liveMenu, snap };
  const [leaving, setLeaving] = useState(null);
  const prevMenu = useRef(liveMenu);
  useLayoutEffect(() => {
    const prev = prevMenu.current;
    prevMenu.current = liveMenu;
    if (prev && !liveMenu && frozen.current?.menu === prev) {
      setLeaving(frozen.current);
      const t = setTimeout(() => setLeaving(null), exitMsFor(prev));
      return () => clearTimeout(t);
    }
    setLeaving(null);
    return undefined;
  }, [liveMenu]);

  if (!snap) return null;
  const scale = uiScale(vp.w, vp.h);
  const compact = isCompact(vp.w, vp.h);
  const reduced = !!(settings.reducedMotion || ctx.quality?.reducedMotion);
  const touch = coarse || device === 'touch';

  const openSettings = () => {
    settingsFrom.current = ctx.state.menu;
    ctx.openMenu('settings');
  };
  const closeSettings = () => {
    if (settingsFrom.current === 'pause' && !title) ctx.openMenu('pause');
    else ctx.closeMenu();
    settingsFrom.current = null;
  };
  const changeSettings = (p) => setSettings(applySettings(ctx, p));
  const host = liveMenu ? { menu: liveMenu, snap, leaving: false } : leaving ? { ...leaving, leaving: true } : null;
  const renderMenu = (name, s) => {
    switch (name) {
      case 'offer':
        return <Offer game={game} snap={s} device={device} reduced={reduced} />;
      case 'rack':
        return <Rack game={game} snap={s} device={device} />;
      case 'pause':
        return <Pause game={game} snap={s} onSettings={openSettings} />;
      case 'settings':
        return <Settings game={game} device={device} settings={settings} onChange={changeSettings} onBack={closeSettings} touch={touch} />;
      case 'dead':
        return <Dead game={game} snap={s} reduced={reduced} />;
      case 'slice-end':
        return <SliceEnd game={game} snap={s} reduced={reduced} />;
      default:
        return KNOWN.has(name) ? null : <Generic game={game} name={name} device={device} />;
    }
  };

  return (
    <div
      className={`ew-ui ${compact ? 'is-compact' : ''} ${reduced ? 'is-reduced' : ''} ${touch ? 'is-touch' : ''}`}
      style={{ '--ew-s': scale }}
      data-menu={menu || undefined}
      data-realm={snap.realm || undefined}
    >
      {title ? (
        <Title game={game} device={device} active={!menu} onSettings={openSettings} />
      ) : (
        dlg === 'off' &&
        menu !== 'dead' &&
        menu !== 'slice-end' && <Hud game={game} snap={snap} device={device} touch={touch} reduced={reduced} hints={settings.hints} />
      )}
      {!title && touch && !menu && dlg === 'off' && <TouchControls game={game} snap={snap} />}
      <HurtVignette game={game} reduced={reduced} />
      {dlg !== 'off' && (
        <Dialogue
          game={game}
          snap={menu === 'dialogue' ? snap : { ...snap, dialogue: lastDialogue.current }}
          device={device}
          reduced={reduced}
          leaving={dlg === 'leaving'}
        />
      )}
      {host && (
        <MenuLeaving.Provider value={host.leaving}>
          <div key={host.menu} className={`ew-menu-host ${host.leaving ? 'is-leaving' : ''}`} inert={host.leaving || undefined}>
            {renderMenu(host.menu, host.snap)}
          </div>
        </MenuLeaving.Provider>
      )}
      {snap.__kit && <Gallery />}
      {snap.__motion && <MotionLab key={snap.__motion} giver={snap.__motionGiver} />}
      {!title && <ClearedBanner game={game} />}
      <Toasts game={game} />
      <Transition game={game} reduced={reduced} />
    </div>
  );
}
