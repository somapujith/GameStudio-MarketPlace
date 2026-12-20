// Eternal Wars (ACTORS): state shared between the actor manager and the effects (both ACTORS-owned), one per game context.
//   gallery: the debug gallery's fake entities (the effects draw their telegraphs and embers too)
//   anchors: id -> { x, y, z } head positions of every drawn actor (the camera's 'npc:<id>' cinematic target, effect anchors)
//   weaponTip(id, out?) -> { x, y, z (the tip), gx, gy, gz (the grip) } | null: the visible weapon of an actor, world space, this frame
const byCtx = new WeakMap();
const loose = { gallery: [], galleryOn: false, anchors: new Map(), player: null, weaponTip: null };

export function sharedFor(ctx) {
  if (!ctx || typeof ctx !== 'object') return loose;
  let s = byCtx.get(ctx);
  if (!s) {
    s = { gallery: [], galleryOn: false, anchors: new Map(), player: null, weaponTip: null };
    byCtx.set(ctx, s);
  }
  return s;
}

/** Hall NPCs from the chamber: station 'throne' -> Yama, 'desk' -> Chitragupta, 'vishasura' -> Vishasura, plus chamber.npcs. */
export const NPC_STATIONS = Object.freeze({ throne: 'yama', desk: 'chitragupta', vishasura: 'vishasura' });

/**
 * The NPC list for a chamber (pure): [{ id: 'npc:<kind>', kind, x, z, fx, fz }]. Chitragupta stands just behind his desk (-z),
 * the others on their station. chamber.npcs [{ id?, kind, x, z, fx?, fz? }] adds more (additive contract).
 */
export function npcsForChamber(chamber) {
  const out = [];
  if (!chamber) return out;
  for (const s of chamber.stations || []) {
    const kind = NPC_STATIONS[s.id];
    if (!kind) continue;
    const back = kind === 'chitragupta' ? 0.75 : 0;
    const fx = s.fx ?? 0;
    const fz = s.fz ?? 1;
    out.push({ id: `npc:${kind}`, kind, x: s.x - fx * back, z: s.z - fz * back, fx, fz });
  }
  for (const n of chamber.npcs || []) {
    if (!n?.kind) continue;
    out.push({ id: n.id || `npc:${n.kind}`, kind: n.kind, x: n.x, z: n.z, fx: n.fx ?? 0, fz: n.fz ?? 1 });
  }
  return out;
}
