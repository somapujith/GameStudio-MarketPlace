// Input glyphs (UI agent): a keycap for the keyboard, a coloured face button for a gamepad. <Glyph action device keyLabel />.
import { glyphFor } from './format.js';

const PAD_CLASS = { A: 'a', B: 'b', X: 'x', Y: 'y' };
const KEY_SHORT = { Space: 'Space', Shift: 'Shift', Escape: 'Esc', Enter: 'Enter' };

export function Glyph({ action, device = 'kb', keyLabel, className = '' }) {
  const g = glyphFor(action, device, keyLabel);
  if (!g) return null;
  if (device === 'pad') {
    const c = PAD_CLASS[g];
    return <span className={`ew-pad ${c ? `ew-pad-${c}` : 'ew-pad-wide'} ${className}`}>{g}</span>;
  }
  const label = KEY_SHORT[g] || g;
  return <kbd className={`ew-key ${label.length > 1 ? 'is-wide' : ''} ${className}`}>{label}</kbd>;
}
