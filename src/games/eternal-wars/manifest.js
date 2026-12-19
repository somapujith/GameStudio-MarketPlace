// Eternal Wars: a SOLO isometric action roguelite (three.js) that runs full screen at /play/eternal-wars (loaders.soloGame).
// Amarendra Baahubali, murdered in Mahishmati, fights up through the realms of the afterlife, chamber by chamber, choosing
// blessings from Devas and Asuras; every death returns him to the hall of Yama. No room, no server adapter: runs are saved through
// the Worker's solo run API (docs/ADDING_A_GAME.md section 9). Keep this file TINY: no engine, no pages. Contracts: ARCHITECTURE.md.
import { createElement } from 'react';
import { ComingSoonCover, ComingSoonIcon } from '@/platform/game/hubArt.jsx';

export default {
  id: 'eternal-wars',
  name: 'Eternal Wars',
  tagline: 'Fight through the fourteen realms',
  description:
    'Amarendra Baahubali has been murdered. He wakes in the afterlife, where the Devas and the Asuras fight an eternal war across fourteen realms, and he is pulled into it.\n\nFight up from Paataala, chamber by chamber, through the drowned temples of Mahatala to the cloud city of Indra. After every fight choose a blessing from the gods or the Asuras: lightning, fire, water or shadow. Every death returns you to the hall of Yama, stronger for the next run.',
  category: 'arcade',
  status: 'live',
  solo: true,
  orientation: 'landscape',
  players: { min: 1, max: 1 },
  duration: '15-40 min',
  theme: { accent: '#ff5367', accent2: '#ffce94', bg: '#18152f' },
  art: {
    cover: (props) => createElement(ComingSoonCover, { id: 'eternal-wars', ...props }), // the UI agent replaces these with EternalWarsArt
    icon: (props) => createElement(ComingSoonIcon, { id: 'eternal-wars', rounded: true, ...props }),
  },
  modes: { friends: false, open: false },
  // WebGL 2 is asked for BEFORE the 3D chunks load
  loaders: { soloGame: async () => ((await import('@/platform/gfx/webgl.js')).probeWebgl2().ok ? import('./EternalWarsGame.jsx') : import('./NoWebgl.jsx')) },
  features: ['Fight through the realms', 'Blessings of gods and Asuras', 'A new path every run', 'Plays in the browser'],
  publisher: 'Jalebi Games',
  languages: ['English'],
  platforms: ['Phone', 'Tablet', 'Desktop'],
  tags: ['Action', 'Roguelite', 'Mythology', 'Single player', 'Baahubali'],
  highlights: [
    { icon: 'bolt', title: 'Fast, readable fights', text: 'A three-hit sword combo, a dash you can trust and enemies that warn you before they strike.' },
    { icon: 'star', title: 'Pick a side, or both', text: 'Devas and Asuras offer blessings after each fight. Mix them to unlock alliance powers.' },
    { icon: 'compass', title: 'Three realms', text: 'The ruins of Tripura, the drowned serpent temples and the cloud palaces of Indra.' },
    { icon: 'play', title: 'Death is progress', text: 'Every run earns gems for the hall of Yama: more health, a longer dash, more divine power.' },
  ],
  howToPlay: [
    { icon: 'play', title: 'Move and fight', text: 'Move with W A S D, strike with the left mouse button or J, dash with Space, cast with the right button or K.' },
    { icon: 'bolt', title: 'Clear the chamber', text: 'Every enemy attack glows on the floor first: dash out of the red, then strike back.' },
    { icon: 'star', title: 'Choose a blessing', text: 'Pick one of three powers at each shrine. It stays with you for the rest of the run.' },
    { icon: 'compass', title: 'Choose a door', text: 'The emblem over each door shows its reward: healing, a blessing, or gems for the hall of Yama.' },
  ],
  stats: [
    { key: 'bestScore', label: 'Best run', format: 'number' },
    { key: 'games', label: 'Runs' },
    { key: 'wins', label: 'Victories' },
  ],
};
