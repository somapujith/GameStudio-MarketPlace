// Settings (UI agent), menu 'settings' (from the title or the pause menu): graphics quality, master / music / effects volume, reduced
// motion, and the controls list. Saved in ctx.save 'settings' and announced as a `settings` event (settings.js). Esc / B goes back.
import { useRef, useState } from 'react';
import { CONTROLS, QUALITY_TIERS } from '../settings.js';
import { useMenuInput } from '../useMenuInput.js';
import { CloseButton, MenuTitle, Panel } from './Frame.jsx';

const QUALITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High' };

function Slider({ id, label, value, onChange }) {
  const pct = Math.round(value * 100);
  return (
    <label className="ew-set-row" htmlFor={id}>
      <span className="ew-set-label">{label}</span>
      <input
        id={id}
        className="ew-range"
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={value}
        style={{ '--v': `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="ew-set-val">{pct}%</span>
    </label>
  );
}

export default function Settings({ game, device, settings, onChange, onBack, touch }) {
  const root = useRef(null);
  const [tab, setTab] = useState('game');
  useMenuInput({ game, menu: 'settings', rootRef: root, onBack });
  const s = settings;
  return (
    <div className="ew-menu ew-settings" ref={root}>
      <Panel className="ew-settings-panel" variant={1}>
        <div className="ew-settings-head">
          <MenuTitle title="Settings" />
          <div className="ew-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'game'} className={`ew-tab ${tab === 'game' ? 'is-on' : ''}`} onClick={() => setTab('game')} data-autofocus>
              Game
            </button>
            <button type="button" role="tab" aria-selected={tab === 'controls'} className={`ew-tab ${tab === 'controls' ? 'is-on' : ''}`} onClick={() => setTab('controls')}>
              Controls
            </button>
          </div>
          <CloseButton onClick={onBack} device={device} label="Back" />
        </div>
        {tab === 'game' ? (
          <div className="ew-set-list">
            <div className="ew-set-row">
              <span className="ew-set-label">Graphics</span>
              <div className="ew-seg" role="radiogroup" aria-label="Graphics quality">
                {QUALITY_TIERS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    role="radio"
                    aria-checked={s.quality === q}
                    className={`ew-seg-btn ${s.quality === q ? 'is-on' : ''}`}
                    onClick={() => onChange({ quality: q })}
                    data-ui={`quality-${q}`}
                  >
                    {QUALITY_LABEL[q]}
                  </button>
                ))}
              </div>
            </div>
            <Slider id="ew-vol" label="Volume" value={s.volume} onChange={(v) => onChange({ volume: v })} />
            <Slider id="ew-music" label="Music" value={s.music} onChange={(v) => onChange({ music: v })} />
            <Slider id="ew-sfx" label="Effects" value={s.sfx} onChange={(v) => onChange({ sfx: v })} />
            <div className="ew-set-row">
              <span className="ew-set-label">Reduced motion</span>
              <button
                type="button"
                role="switch"
                aria-checked={s.reducedMotion}
                className={`ew-switch ${s.reducedMotion ? 'is-on' : ''}`}
                onClick={() => onChange({ reducedMotion: !s.reducedMotion })}
                data-ui="reduced-motion"
              >
                <span className="ew-switch-knob" />
                <span className="ew-switch-text">{s.reducedMotion ? 'On' : 'Off'}</span>
              </button>
            </div>
            <p className="ew-set-note">Reduced motion calms the camera shake, wipes and screen effects.</p>
          </div>
        ) : (
          <table className="ew-controls">
            <thead>
              <tr>
                <th>Action</th>
                <th>Keyboard and mouse</th>
                <th>Gamepad</th>
                {touch && <th>Touch</th>}
              </tr>
            </thead>
            <tbody>
              {CONTROLS.map((c) => (
                <tr key={c.action}>
                  <th scope="row">{c.action}</th>
                  <td>{c.keys}</td>
                  <td>{c.pad}</td>
                  {touch && <td>{c.touch}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
