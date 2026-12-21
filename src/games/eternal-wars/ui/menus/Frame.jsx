// Shared pieces of the Eternal Wars menus (UI agent), all built on the kit: a gilded panel, the menu title (kicker, gilded title,
// subtitle, flourish), the Back / Close plate with the device's glyph, and leaving the game for its page on the hub.
// Motion (kit/MOTION.md): <InkPanel> is how a menu panel arrives and leaves: wet ink lands, the panel is revealed inside it, one frame
// of gold leaf, flecks off its corners; when the menu closes (MenuLeaving) the same ink plays backwards in BEAT.exitInk.
// useMenuSwap() tells a menu it replaced another one in the same frame (pause <-> settings), so its dim does not fade in again.
import { useContext, useLayoutEffect, useState } from 'react';
import { Icon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { MenuLeaving } from '../menuExit.js';
import { Divider, Frame, Plate } from '../kit/Kit.jsx';
import { Flecks, InkBlot, Leaf, inkClass, inkStyle } from '../kit/ink.js';
import { BEAT } from '../kit/motion.js';
import { paths } from '@/platform/paths.js';
import './panels.css';

/** When the panel of an ink entrance is whole (ms after `delay`): the leaf flashes and the flecks fly then. */
export const panelLanded = (delay = 0) => delay + BEAT.inkLead + BEAT.panelInk;

/** The reduced-motion choice and the graphics tier the menus draw with (the player's setting, the system's preference). */
export function motionEnv(ctx) {
  const sys = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  return { reduced: !!ctx?.quality?.reducedMotion || sys, tier: ctx?.quality?.tier || 'medium' };
}

let mountedMenus = 0;
/** True when this menu mounted while another of these menus was still on screen (a swap, not an open). */
export function useMenuSwap() {
  const [swap] = useState(() => mountedMenus > 0);
  useLayoutEffect(() => {
    mountedMenus += 1;
    return () => {
      mountedMenus = Math.max(0, mountedMenus - 1);
    };
  }, []);
  return swap;
}

const CORNER_FLECKS = [
  { n: 9, seed: 4, x: '5%', y: '3%', dir: -125 },
  { n: 7, seed: 9, x: '95%', y: '97%', dir: 45 },
];

/**
 * A menu panel with the ink entrance and exit. kind: the ink sheet (a burst from where the panel comes from); boxClass positions the
 * box (the blot and the flecks share it); className / style / crest go to the kit Frame. delay: ms before the blot lands.
 */
export function InkPanel({ kind = 'burst-c', boxClass = '', className = '', style, delay = 0, crest = false, flecks = CORNER_FLECKS, blot = true, children, ...rest }) {
  const leaving = useContext(MenuLeaving);
  const landed = panelLanded(delay);
  return (
    <div className={`ew-inkbox ${boxClass}`}>
      {/* the wet ink spills a little past the panel and dries quickly (its last frame is a solid block: keep it short) */}
      {blot && !leaving && <InkBlot kind={kind} ms={BEAT.blotInk} delay={delay} hold={60} inset="-2.5% -2%" />}
      <Frame
        className={`${className} ${leaving ? inkClass(kind, 'out') : inkClass(kind)}`}
        style={{ ...style, ...(leaving ? inkStyle(BEAT.exitInk) : inkStyle(BEAT.panelInk, delay + BEAT.inkLead)) }}
        crest={crest}
        {...rest}
      >
        {children}
        <Leaf delay={landed} />
      </Frame>
      {!leaving && flecks.map((f, i) => <Flecks key={i} {...f} delay={landed + i * 30} />)}
    </div>
  );
}

/** Back to the game's page on the hub. Router-less (BrowserRouter listens to popstate), like the hub's invite banner. */
export function leaveGame(gameId = 'eternal-wars') {
  const to = paths.game(gameId);
  try {
    window.history.pushState({}, '', to);
    const Ev = window.PopStateEvent || window.Event;
    window.dispatchEvent(new Ev('popstate', { state: window.history.state }));
  } catch {
    window.location.assign(to);
  }
}

export function MenuTitle({ title, sub, kicker, className = '', align = 'center', divider = true }) {
  return (
    <header className={`ew-mtitle is-${align} ${className}`}>
      {kicker && <p className="ew-kicker">{kicker}</p>}
      <h2 className="ew-h2 ew-gilded">{title}</h2>
      {sub && <p className="ew-mtitle-sub">{sub}</p>}
      {divider && <Divider className="ew-mtitle-div" />}
    </header>
  );
}

export function CloseButton({ onClick, device, label = 'Close' }) {
  return (
    <Plate
      tone="quiet"
      size="sm"
      className="ew-close"
      onClick={onClick}
      aria-label={label}
      data-ui="close"
      data-sound="back"
      glyph={device === 'touch' ? <Icon name="close" size="1em" /> : <Glyph action="back" device={device} />}
    >
      {label}
    </Plate>
  );
}

export function Panel({ children, className = '', crest = true, kind = 'burst-c', boxClass = '', ...rest }) {
  return (
    <InkPanel kind={kind} boxClass={boxClass} className={`ew-mpanel ${className}`} crest={crest} {...rest}>
      {children}
    </InkPanel>
  );
}
