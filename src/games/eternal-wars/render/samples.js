// Sample chambers (WORLD agent) for previews, screenshots and the bench (debug.world.preview): the shapes the RUN agent's data takes, with
// every station and obstacle kind the world draws. Not used by the game flow.
const octagon = (w, d, cut) => {
  const x = w / 2;
  const z = d / 2;
  return [
    { x: -x + cut, z: -z }, { x: x - cut, z: -z }, { x, z: -z + cut }, { x, z: z - cut },
    { x: x - cut, z }, { x: -x + cut, z }, { x: -x, z: z - cut }, { x: -x, z: -z + cut },
  ];
};

export function sampleChamber(kind = 'combat', seed = 7) {
  if (kind === 'hall') {
    return {
      id: 'hall', seed: 1, realm: 'hall', kind: 'hall', floor: octagon(30, 22, 5), obstacles: [], hazards: [],
      entry: { x: 0, z: 5.5 }, exits: [{ id: 'gate', x: -8.5, z: -11, fx: 0, fz: -1 }],
      stations: [
        { id: 'pool', x: 0, z: 5.5, r: 1.6 }, { id: 'throne', x: 0, z: -8, r: 2 }, { id: 'desk', x: 5.2, z: -6.8, r: 1.6 },
        { id: 'rack', x: -10.5, z: -1.5, r: 1.6 }, { id: 'gate', x: -8.5, z: -9.6, r: 1.8 }, { id: 'wheel', x: 10.5, z: -1, r: 1.8 },
      ],
      waves: [], boss: null, decor: { variant: 0 },
    };
  }
  if (kind === 'arrival') {
    return {
      id: 'paataala-arrival', seed, realm: 'paataala', kind: 'arrival', floor: octagon(22, 16, 4),
      obstacles: [{ id: 's1', kind: 'shrine', x: -4.5, z: -2.5, r: 1.2, h: 3 }, { id: 'r1', kind: 'rubble', x: 6.5, z: 3.5, r: 0.8, h: 1.5 }],
      hazards: [], entry: { x: 0, z: 6 }, exits: [{ id: 'on', x: 0, z: -8, fx: 0, fz: -1 }],
      stations: [{ id: 'vishasura', x: 4.5, z: -3.5, r: 2 }, { id: 'shrine', x: -4.5, z: -2.5, r: 1.6 }],
      waves: [], boss: null, decor: { variant: 0, arrival: true },
    };
  }
  const three = kind === 'combat3';
  return {
    id: `paataala-${kind}`, seed, realm: 'paataala', kind: 'combat', floor: octagon(24, 18, 4), entry: { x: 0, z: 7 },
    obstacles: [
      { id: 'p1', kind: 'pillar', x: -5.5, z: -2, r: 0.8, h: 4 }, { id: 'p2', kind: 'rubble', x: 5.5, z: 2.5, r: 0.9, h: 2 },
      { id: 's1', kind: 'statue', x: 7.5, z: -4, r: 0.8, h: 3 }, { id: 'b1', kind: 'brazier', x: -8, z: 4.5, r: 0.45, h: 1.4 },
    ],
    hazards: [
      { id: 'g1', kind: 'gold', x0: -11.5, z0: -2, x1: -10, z1: 3, dps: 10, slow: 0 },
      { id: 'g2', kind: 'gold', x0: 1.5, z0: 4.2, x1: 6.5, z1: 5.2, dps: 10, slow: 0 },
    ],
    exits: three
      ? [{ id: 'a', x: -6, z: -9, fx: 0, fz: -1 }, { id: 'b', x: 0, z: -9, fx: 0, fz: -1 }, { id: 'c', x: 6, z: -9, fx: 0, fz: -1 }]
      : [{ id: 'a', x: -4, z: -9, fx: 0, fz: -1 }, { id: 'b', x: 4, z: -9, fx: 0, fz: -1 }],
    stations: [], waves: [[]], boss: null, decor: { variant: seed % 3 },
  };
}

/** Sample doors for the gates (every reward look). */
export function sampleDoors(kind = 'combat3') {
  if (kind === 'combat3') {
    return [
      { exitId: 'a', reward: { kind: 'deva', giver: 'indra' } },
      { exitId: 'b', reward: { kind: 'asura', giver: 'vishasura' } },
      { exitId: 'c', reward: { kind: 'lotus' } },
    ];
  }
  return [{ exitId: 'a', reward: { kind: 'deva', giver: 'agni' } }, { exitId: 'b', reward: { kind: 'gold' } }];
}

/** ~12 enemies spread over a combat chamber (the bench's load). */
export function sampleWave(n = 12) {
  const kinds = ['spear', 'brute', 'dancer'];
  return Array.from({ length: n }, (_, i) => ({ kind: kinds[i % 3], x: -8 + (i % 6) * 3.2, z: -5 + Math.floor(i / 6) * 4 }));
}
