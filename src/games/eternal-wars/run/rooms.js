// The room catalogue (lead): a fixed set of rooms per realm, as the genre does it. Each catalogue room is painted once as a plate
// (render/plate.js projects the painting back onto its geometry); a run draws rooms from the catalogue while the fights inside vary.
// A room's plate id names its layout, its door count and the sealed last-gate variant: `<room>-d<doors>` or `<room>-gate`. PURE.
import { arrivalChamber, combatChamber, hallChamber } from './chambers.js';

export const ROOMS = Object.freeze({
  paataala: Object.freeze([
    Object.freeze({ id: 'pa-a', layoutSeed: 1101, gold: false }),
    Object.freeze({ id: 'pa-b', layoutSeed: 2207, gold: true }),
    Object.freeze({ id: 'pa-c', layoutSeed: 3313, gold: false }),
    Object.freeze({ id: 'pa-d', layoutSeed: 4421, gold: true }),
  ]),
});

/** The plate id of a catalogue room for a door count (1..3) or the sealed last gate. */
export function plateId(room, { doors = 2, last = false } = {}) {
  return last ? `${room.id}-gate` : `${room.id}-d${Math.max(1, Math.min(3, doors))}`;
}

/** The arrival's plate for its door count. */
export const arrivalPlate = (doors = 2) => `pa-arrival-d${Math.max(1, Math.min(3, doors))}`;

/** A room for the next chamber: uniform over the realm's catalogue, never the room just visited (when there is a choice). */
export function pickRoom(rng, realm, lastId = null) {
  const list = ROOMS[realm] || ROOMS.paataala;
  const pool = list.length > 1 ? list.filter((r) => r.id !== lastId) : list;
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

/** Every plate the catalogue can ask for (to capture and paint them all). */
export function allPlates() {
  const out = ['hall', arrivalPlate(1), arrivalPlate(2), arrivalPlate(3)];
  for (const list of Object.values(ROOMS)) for (const r of list) out.push(plateId(r, { doors: 1 }), plateId(r, { doors: 2 }), plateId(r, { doors: 3 }), plateId(r, { last: true }));
  return out;
}

/** The chamber a plate id stands for (to capture and check plates): 'hall', 'pa-arrival-d<n>', '<room>-d<n>', '<room>-gate'. */
export function chamberForPlate(id) {
  if (id === 'hall') return hallChamber();
  let m = /^pa-arrival-d([123])$/.exec(id);
  if (m) return arrivalChamber(1, { doors: Number(m[1]), plate: id });
  m = /^(.+)-(d([123])|gate)$/.exec(id);
  const room = m && Object.values(ROOMS).flat().find((r) => r.id === m[1]);
  if (!room) return null;
  const last = m[2] === 'gate';
  return combatChamber(1, { realm: 'paataala', depth: 2, doors: last ? 1 : Number(m[3]), last, layoutSeed: room.layoutSeed, gold: room.gold, plate: id });
}
