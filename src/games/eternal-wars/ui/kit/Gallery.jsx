// A sheet of every kit piece (UI agent, debug only): __eternalwars.debug.ui.demo('kit'). For screenshots and design review.
import { Glyph } from '../Glyph.jsx';
import { Bell, Crest, Rosette, Seal, Torana } from './Ornaments.jsx';
import { ArtIcon, Divider, Frame, IconFrame, Nameplate, Pips, Plate, Segmented, Slider, Toggle } from './Kit.jsx';
import { iconUrl } from './icons.js';

const noop = () => {};

export default function Gallery() {
  return (
    <div className="ew-gallery">
      <div className="ew-scrim" />
      <Frame className="ew-gallery-a" crest>
        <p className="ew-kicker">The kit</p>
        <h2 className="ew-h2 ew-gilded">Carved gold on lacquer</h2>
        <Divider />
        <div className="ew-gallery-row">
          <Plate tone="primary">Begin</Plate>
          <Plate tone="quiet" className="is-demo-focus">
            Settings
          </Plate>
          <Plate tone="primary" disabled>
            Locked
          </Plate>
        </div>
        <div className="ew-gallery-row">
          <Plate tone="quiet" size="sm" glyph={<Glyph action="back" device="kb" />}>
            Close
          </Plate>
          <Glyph action="interact" device="kb" keyLabel="E" />
          <Glyph action="dash" device="kb" />
          <Glyph action="confirm" device="pad" />
          <Glyph action="back" device="pad" />
          <Glyph action="strike" device="pad" />
          <Glyph action="special" device="pad" />
          <Glyph action="cast" device="pad" />
        </div>
        <div className="ew-gallery-row">
          <Nameplate sub="Asura warlord" style={{ '--np-c': '#4b2370', '--np-deep': '#22103a' }}>
            Vishasura
          </Nameplate>
          <Nameplate sub="Lord of death">Yama</Nameplate>
          <Nameplate style={{ '--np-c': '#2c4f9c', '--np-deep': '#14244e' }}>Indra</Nameplate>
        </div>
        <div className="ew-gallery-row">
          <Pips n={5} on={2} next={3} />
          <Pips n={3} on={2} kind="lotus" />
        </div>
      </Frame>
      <Frame className="ew-gallery-b">
        <Segmented
          label="Graphics"
          options={[
            { id: 'low', label: 'Low' },
            { id: 'medium', label: 'Medium' },
            { id: 'high', label: 'High' },
          ]}
          value="medium"
          onChange={noop}
        />
        <Slider id="g-vol" label="Volume" value={0.7} onChange={noop} />
        <Toggle label="Reduced motion" checked onChange={noop} />
        <div className="ew-gallery-row">
          {['common', 'rare', 'epic', 'divine'].map((r, i) => (
            <IconFrame key={r} rarity={r} style={{ '--sz': '4em' }}>
              <ArtIcon url={iconUrl('blessings', ['indra-strike', 'agni-dash', 'vishasura-cast', 'varuna-legendary'][i])} />
            </IconFrame>
          ))}
        </div>
        <div className="ew-gallery-row">
          <Rosette className="ew-gallery-orn" />
          <Crest className="ew-gallery-orn is-wide" />
          <Bell className="ew-gallery-orn is-small" />
          <Seal className="ew-gallery-orn" />
          <Torana className="ew-gallery-orn is-wide" />
        </div>
      </Frame>
    </div>
  );
}
