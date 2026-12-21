// The motion lab (UI motion, debug only): __eternalwars.debug.ui.demo('motion') plays every motion primitive of kit/MOTION.md at once,
// again on each call (it is keyed). For design review and frame strips (scripts/ew/motion-cap.mjs). Not shipped in any real screen.
import Ambient from './Ambient.jsx';
import { Flecks, InkBlot, Leaf, inkClass, inkStyle } from './ink.js';
import { Divider, Frame, Plate } from './Kit.jsx';
import { BEAT } from './motion.js';
import './lab.css';

export default function MotionLab({ giver = 'agni' }) {
  const panelAt = BEAT.inkLead; // the panel's ink starts after the blot
  const landed = panelAt + BEAT.panelInk; // the panel is whole: leaf + flecks
  return (
    <div className="ew-mlab">
      <div className="ew-scrim" />
      <Ambient preset="title" giver={giver} />
      <div className="ew-mlab-panel">
        <InkBlot kind="burst-l" ms={BEAT.blotInk} hold={160} />
        <Frame className={inkClass('burst-l')} style={inkStyle(BEAT.panelInk, panelAt)} crest>
          <p className="ew-kicker">Motion lab</p>
          <h2 className="ew-h2 ew-gilded">Ink, leaf and flecks</h2>
          <Divider />
          <p className="ew-mlab-copy">The ink lands, the panel is revealed inside it, one frame of gold leaf, flecks fly, the stray ink dries.</p>
          <div className="ew-mlab-row">
            <Plate tone="primary">Begin</Plate>
            <Plate tone="quiet">Settings</Plate>
          </div>
          <Leaf delay={landed} />
        </Frame>
        <Flecks n={10} seed={4} x="6%" y="4%" dir={-120} delay={landed} />
        <Flecks n={8} seed={9} x="94%" y="96%" dir={40} delay={landed + 30} />
      </div>
      <div className="ew-mlab-banner">
        <InkBlot kind="stroke" ms={200} delay={500} hold={200} />
        <div className={`ew-mlab-bannertext ${inkClass('stroke')}`} style={inkStyle(240, 560)}>
          Chamber Cleared
        </div>
      </div>
      <div className="ew-mlab-strip">
        {['burst-c', 'burst-tl', 'burst-r', 'stroke-r', 'stroke-v', 'flood'].map((k, i) => (
          <div key={k} className="ew-mlab-cell">
            <i className={inkClass(k)} style={inkStyle(300, 900 + i * 120)} />
            <span>{k}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
