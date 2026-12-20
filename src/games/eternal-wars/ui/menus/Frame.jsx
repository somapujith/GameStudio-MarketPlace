// Shared pieces of the Eternal Wars menus (UI agent): the dimmed overlay, a painted panel with a title, a close button, a stat grid,
// and leaving the game for its page on the hub.
import { InkPanel, BrushUnderline } from '../Brush.jsx';
import { Icon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { paths } from '@/platform/paths.js';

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

export function MenuTitle({ title, sub, className = '' }) {
  return (
    <header className={`ew-mtitle ${className}`}>
      <h2>
        <span>{title}</span>
        <BrushUnderline />
      </h2>
      {sub && <p>{sub}</p>}
    </header>
  );
}

export function CloseButton({ onClick, device, label = 'Close' }) {
  return (
    <button type="button" className="ew-btn is-ghost is-small ew-close" onClick={onClick} aria-label={label} data-ui="close">
      {device === 'touch' ? <Icon name="close" size="1em" /> : <Glyph action="back" device={device} />}
      <span>{label}</span>
    </button>
  );
}

export function Stats({ rows }) {
  return (
    <dl className="ew-stats">
      {rows.map((r) => (
        <div key={r.id} className={`ew-stat ${r.tone ? `is-${r.tone}` : ''}`}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Panel({ children, className = '', variant = 0 }) {
  return (
    <div className={`ew-panel ew-mpanel ${className}`}>
      <InkPanel variant={variant} />
      {children}
    </div>
  );
}
