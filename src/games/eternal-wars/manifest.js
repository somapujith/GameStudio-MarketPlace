// Eternal Wars: a SOLO isometric action roguelite (three.js) that runs full screen at /play/eternal-wars (loaders.soloGame).
// Amarendra Baahubali, murdered in Mahishmati, fights up through the realms of the afterlife, chamber by chamber, choosing
// blessings from Devas and Asuras; every death returns him to the hall of Yama. No room, no server adapter: runs are saved through
// the Worker's solo run API (docs/ADDING_A_GAME.md section 9). Keep this file TINY: no engine, no pages. Contracts: ARCHITECTURE.md.
import { EternalWarsCover, EternalWarsIcon } from '@/components/art/hub/index.js';

export default {
  id: 'eternal-wars',
  name: 'Eternal Wars',
  tagline: 'Fight up through the realms of the afterlife',
  description:
    'Amarendra Baahubali has been murdered. He wakes in the afterlife, where the Devas and the Asuras fight an eternal war across fourteen realms, and he is pulled into it.\n\nFight up from Paataala, chamber by chamber, through the drowned temples of Mahatala to the cloud city of Indra. After every fight choose a blessing from the gods or the Asuras: lightning, fire, water or shadow. Every death returns you to the hall of Yama, stronger for the next run.',
  category: 'arcade',
  status: 'live',
  solo: true,
  orientation: 'landscape',
  players: { min: 1, max: 1 },
  duration: '15-40 min',
  theme: { accent: '#ff5367', accent2: '#ffce94', bg: '#18152f' },
  art: { cover: EternalWarsCover, icon: EternalWarsIcon }, // the painted key art and the prince's face (src/components/art/hub/EternalWarsArt.jsx)
  modes: { friends: false, open: false },
  // WebGL 2 is asked for BEFORE the 3D chunks load
  loaders: { soloGame: async () => ((await import('@/platform/gfx/webgl.js')).probeWebgl2().ok ? import('./EternalWarsGame.jsx') : import('./NoWebgl.jsx')) },
  features: ['Fight through the realms', 'Blessings of gods and Asuras', 'A new path every run', 'Plays in the browser'],
  publisher: 'Jalebi Games',
  languages: ['English'],
  platforms: ['Phone', 'Tablet', 'Desktop'],
  tags: ['Action', 'Roguelite', 'Mythology', 'Single player', 'Baahubali'],
  highlights: [
    { icon: 'bolt', title: 'Fast, readable fights', text: 'A three-hit sword combo, a dash you can chain and turn on a coin, and enemies whose every attack is drawn on the floor first.' },
    { icon: 'star', title: 'Blessings of gods and Asuras', text: 'Indra, Agni, Varuna and Vishasura offer powers after each fight: lightning, fire, water and shadow ride on your strikes.' },
    { icon: 'compass', title: 'The depths of Paataala', text: 'Fight through the serpent temples of the underworld, chamber by chamber. The realms above are being forged.' },
    { icon: 'play', title: 'Death is progress', text: 'Every death returns you to the hall of Yama with the Punya you earned, and Mayasura forges new weapons for the next run.' },
  ],
  howToPlay: [
    { icon: 'play', title: 'Move and fight', text: 'Move with W A S D. Strike with the left mouse button, use your special with the right, cast with Q and dash with Shift or Space.' },
    { icon: 'bolt', title: 'Read the floor', text: 'Every enemy attack is drawn on the floor before it lands: dash through it, then strike back.' },
    { icon: 'star', title: 'Choose a blessing', text: 'Pick one of three powers from a god or an Asura. It stays with you for the rest of the run.' },
    { icon: 'compass', title: 'Choose a door', text: 'The emblem over each door shows what waits behind it: a blessing, healing, gold or Punya for the hall of Yama.' },
  ],
  stats: [
    { key: 'bestScore', label: 'Best run', format: 'number' },
    { key: 'games', label: 'Runs' },
    { key: 'wins', label: 'Victories' },
  ],
};
