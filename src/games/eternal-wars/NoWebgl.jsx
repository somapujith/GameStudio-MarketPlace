// Shown instead of the game on a device without WebGL 2 (the manifest's loader probes first).
import { Link } from 'react-router-dom';
import { paths } from '@/platform/paths.js';

export default function NoWebgl({ game }) {
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', placeContent: 'center', gap: '1rem', textAlign: 'center', padding: '2rem', background: '#18152f', color: '#ffe998', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ margin: 0 }}>Eternal Wars needs 3D graphics</h1>
      <p style={{ margin: 0, maxWidth: '32rem' }}>This browser or device cannot run WebGL 2. Try an up-to-date Chrome, Edge, Firefox or Safari, or turn on hardware acceleration in your browser settings.</p>
      <Link to={paths.game(game?.id || 'eternal-wars')} style={{ color: '#ffce94' }}>Back to the game page</Link>
    </div>
  );
}
