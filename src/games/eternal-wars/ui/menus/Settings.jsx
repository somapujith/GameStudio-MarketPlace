// Settings (UI agent), menu 'settings' (from the title or the pause menu): graphics quality, master / music / effects volume, reduced
// motion, and the controls with glyph plates for keyboard, gamepad and touch. Saved in ctx.save 'settings' and announced as a
// `settings` event (settings.js). Esc / B goes back. Every control is the kit's (Segmented, Slider, Toggle), not a web form.
import { useContext, useRef, useState } from 'react';
import { CONTROLS, QUALITY_TIERS } from '../settings.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuLeaving } from '../menuExit.js';
import { Segmented, Slider, Toggle } from '../kit/Kit.jsx';
import { BEAT } from '../kit/motion.js';
import { uiSound } from '../kit/sound.js';
import Ambient from '../kit/Ambient.jsx';
import { CloseButton, InkPanel, MenuTitle, motionEnv, useMenuSwap } from './Frame.jsx';

const QUALITY = QUALITY_TIERS.map((q) => ({
  id: q,
  label: q[0].toUpperCase() + q.slice(1),
}));
const PAD_CLASS = {
  a: 'ew-pad-a',
  b: 'ew-pad-b',
  x: 'ew-pad-x',
  y: 'ew-pad-y',
};

/** One binding as glyph plates: "Left click / J" -> [Left click] [J]; pad names get coin glyphs. Long words stay text. Pure. */
export function bindingParts(text) {
  return String(text || '')
    .split(/\s*\/\s*/)
    .filter(Boolean)
    .flatMap((t) => (/^([A-Z] )+[A-Z]$/.test(t) ? t.split(' ') : [t])) // "W A S D" -> four keys
    .map((t) => ({
      t,
      kind: t.length <= 6 || /^[A-Z][a-z]*$/.test(t) ? 'key' : 'text',
    }));
}

function Binding({ text, pad = false }) {
  return (
    <span className="ew-bind">
      {pad && !/^([A-Z]{1,2}|Start)$/.test(bindingParts(text)[0]?.t || '') && <span className="ew-bind-slot" aria-hidden="true" />}
      {bindingParts(text).map((p, i) => {
        if (pad && (p.t.length <= 2 || p.t === 'Start')) {
          const c = PAD_CLASS[p.t.toLowerCase()];
          return (
            <span key={i} className={`ew-pad ${c || 'ew-pad-wide'}`}>
              {p.t}
            </span>
          );
        }
        if (p.kind === 'key' && !pad) {
          return (
            <kbd key={i} className={`ew-key ${p.t.length > 1 ? 'is-wide' : ''}`}>
              {p.t}
            </kbd>
          );
        }
        return (
          <span key={i} className="ew-bind-text">
            {p.t}
          </span>
        );
      })}
    </span>
  );
}

const HINTS = [
  { id: 'auto', label: 'First room' },
  { id: 'always', label: 'Always' },
  { id: 'off', label: 'Off' },
];

export default function Settings({ game, device, settings, onChange, onBack, touch }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const [tab, setTab] = useState('game');
  const leaving = useContext(MenuLeaving);
  const swap = useMenuSwap();
  const { reduced, tier } = motionEnv(ctx);
  const overTitle = ctx.run?.state?.phase === 'title'; // the title's own ambient layer is alive behind (one canvas per screen)
  useMenuInput({ game, menu: 'settings', rootRef: root, onBack, inputOpen: swap ? BEAT.inputOpen / 2 : BEAT.inputOpen });
  const s = settings;
  const change = (patch) => {
    uiSound(ctx, 'tick');
    onChange(patch);
  };
  return (
    <div className={`ew-menu ew-settings is-inkexit ${leaving ? 'is-leaving' : ''} ${swap ? 'is-swap' : ''}`} ref={root}>
      <div className="ew-scrim" />
      {!reduced && !overTitle && (
        <div className="ew-menu-ambient">
          <Ambient preset="menu" tier={tier} seed={23} />
        </div>
      )}
      <InkPanel kind="burst-c" boxClass="ew-settings-box" className="ew-settings-panel">
        <div className="ew-settings-head">
          <MenuTitle title="Settings" align="left" divider={false} />
          <div className="ew-seg ew-tabs" role="tablist">
            {['game', 'controls'].map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                className={`ew-seg-btn ew-tab ${tab === t ? 'is-on' : ''}`}
                onClick={() => setTab(t)}
                data-sound="tick"
                data-autofocus={t === 'game' ? '' : undefined}
                data-ui={`tab-${t}`}
              >
                {t === 'game' ? 'Game' : 'Controls'}
              </button>
            ))}
          </div>
          <CloseButton onClick={onBack} device={device} label="Back" />
        </div>
        {tab === 'game' ? (
          <div className="ew-set-list" key="game">
            <Segmented label="Graphics" options={QUALITY} value={s.quality} onChange={(q) => change({ quality: q })} ui="quality" />
            <Slider id="ew-vol" label="Volume" value={s.volume} onChange={(v) => change({ volume: v })} />
            <Slider id="ew-music" label="Music" value={s.music} onChange={(v) => change({ music: v })} />
            <Slider id="ew-sfx" label="Effects" value={s.sfx} onChange={(v) => change({ sfx: v })} />
            {!touch && (
              <Segmented label="Control hints" options={HINTS} value={s.hints || 'auto'} onChange={(h) => change({ hints: h })} ui="hints" />
            )}
            <Toggle label="Reduced motion" checked={s.reducedMotion} onChange={(v) => change({ reducedMotion: v })} ui="reduced-motion" />
            <p className="ew-set-note">
              Reduced motion calms the camera shake, wipes and screen effects, and turns the UI&apos;s movement into simple fades.
            </p>
          </div>
        ) : (
          <table className="ew-controls" key="controls">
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
                  <td>
                    <Binding text={c.keys} />
                  </td>
                  <td>
                    <Binding text={c.pad} pad />
                  </td>
                  {touch && <td className="ew-bind-text">{c.touch}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </InkPanel>
    </div>
  );
}
