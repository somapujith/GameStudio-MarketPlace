// Shared pieces of the Eternal Wars menus (UI agent), all built on the kit: a gilded panel, the menu title (kicker, gilded title,
// subtitle, flourish), the Back / Close plate with the device's glyph, and leaving the game for its page on the hub.
import { Icon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { Divider, Frame, Plate } from '../kit/Kit.jsx';
import { paths } from '@/platform/paths.js';
import './panels.css';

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

export function Panel({ children, className = '', crest = true, ...rest }) {
  return (
    <Frame className={`ew-mpanel ew-anim ${className}`} crest={crest} {...rest}>
      {children}
    </Frame>
  );
}
