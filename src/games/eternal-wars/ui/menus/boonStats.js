// The stat lines of a blessing card (UI agent, PURE; boonStats.test.js): "Lightning damage: 3.5", "Move speed: 6.5 -> 7.3 m/s",
// "Burn damage: 3 -> 3.8" (Soma). A card that already carries `stats` (the run's describeOffer, when it lands) is shown as it is;
// otherwise the numbers are READ from the blessing definitions (run/blessings.js, never changed here) and the prince's base numbers
// (sim/tuning.js): a definition's mods at the card's power, and its effects run once against a recording stand-in of the sim's api.
// Shape of a line (the describeOffer contract): { label, from?, to, unit? }; from is absent when there is nothing to compare with.
import { BY_ID, powerOf } from '../../run/blessings.js';
import { CASTS, PLAYER } from '../../sim/tuning.js';

const round = (v) => {
  const a = Math.abs(v);
  if (a >= 20) return Math.round(v);
  if (a >= 1) return Math.round(v * 10) / 10;
  return Math.round(v * 100) / 100;
};
const pct = (mul) => {
  const p = Math.round((mul - 1) * 100);
  return `${p >= 0 ? '+' : ''}${p}%`;
};

/** The lines a definition gives at power pw (mods first, then what its effects do), most telling first. */
function linesAt(def, pw) {
  const out = [];
  const m = def.mods ? def.mods(pw) || {} : {};
  if (m.castKind || m.castDamageMul != null) {
    const base = CASTS.bolt?.dmg;
    const kind = CASTS[m.castKind] || CASTS.bolt;
    if (base != null && kind?.dmg != null) out.push({ key: 'cast', label: 'Cast damage', from: base, to: round(kind.dmg * (m.castDamageMul ?? 1)) });
  }
  if (m.moveSpeedMul != null) out.push({ key: 'move', label: 'Move speed', from: PLAYER.speed, to: round(PLAYER.speed * m.moveSpeedMul), unit: 'm/s' });
  if (m.dashDistMul != null) out.push({ key: 'dashd', label: 'Dash distance', from: PLAYER.dash.dist, to: round(PLAYER.dash.dist * m.dashDistMul), unit: 'm' });
  if (m.gemRegenMul != null) {
    const s = PLAYER.cast.refill;
    out.push({ key: 'gem', label: 'Gem refill', from: s, to: round(s / m.gemRegenMul), unit: 's' });
  }
  if (m.damageMul != null) out.push({ key: 'dmg', label: 'Damage', to: pct(m.damageMul) });
  if (m.strikeSpeedMul != null) out.push({ key: 'sspd', label: 'Strike speed', to: pct(m.strikeSpeedMul) });
  if (m.damageTakenMul != null) out.push({ key: 'taken', label: 'Damage taken', to: pct(m.damageTakenMul) });
  if (m.dashCharges != null) out.push({ key: 'charges', label: 'Dash charges', to: '+1' });
  for (const l of effectLines(def, pw)) if (!out.some((o) => o.key === l.key)) out.push(l);
  if (m.specialDamageMul != null && !out.length) {
    const b = PLAYER.special.dmg0;
    out.push({ key: 'spec', label: 'Special damage', from: b, to: round(b * m.specialDamageMul) });
  }
  return out;
}

const STATUS_LABEL = { burn: 'Burn damage', slow: 'Slow', weaken: 'Weaken', shock: 'Shock' };
const ELEMENT_DAMAGE = { lightning: 'Lightning damage', fire: 'Fire damage', water: 'Water damage', shadow: 'Shadow damage', physical: 'Damage' };

/** Run the definition's effects against a stand-in api that records what they would do (every condition made true). */
function effectLines(def, pw) {
  if (!def.fx) return [];
  const a = record(def, pw, 100);
  const b = record(def, pw, 200);
  const out = [];
  a.forEach((c, i) => {
    if (c.k === 'dmg' && Number.isFinite(c.amount)) {
      // an amount that follows the hit's own is a share of the hit
      const rel = b[i] && Math.abs(b[i].amount - c.amount * 2) < 1e-6 && c.amount !== 0;
      out.push(rel ? { key: 'dmg', label: 'Extra damage', to: `${Math.round(c.amount)}%` } : { key: 'dmg', label: ELEMENT_DAMAGE[c.element] || 'Damage', to: round(c.amount) });
    } else if (c.k === 'zone' && Number.isFinite(c.dps)) out.push({ key: 'zone', label: `${ELEMENT_DAMAGE[c.element] || 'Damage'} per second`, to: round(c.dps) });
    else if (c.k === 'heal' && Number.isFinite(c.amount)) out.push({ key: 'heal', label: 'Healing', to: round(c.amount) });
    else if (c.k === 'status' && Number.isFinite(c.power)) {
      const label = STATUS_LABEL[c.status] || 'Effect';
      out.push({ key: `st:${c.status}`, label, to: c.status === 'burn' ? round(c.power) : `${Math.round(c.power * 100)}%` });
    }
  });
  return out;
}

function record(def, pw, hit) {
  const calls = [];
  const enemy = { id: 'e', x: 1, z: 0, hp: 50, maxHp: 50, alive: true, statuses: { burn: 1, slow: 1, weaken: 1, shock: 1 } };
  const api = {
    damageCircle: (x, z, r, amount, element) => calls.push({ k: 'dmg', amount, element }),
    chain: (from, jumps, range, amount, element) => calls.push({ k: 'dmg', amount, element, jumps }),
    status: (id, status, seconds, power) => calls.push({ k: 'status', status, seconds, power }),
    zone: (kind, x, z, r, seconds, dps, element) => calls.push({ k: 'zone', dps, seconds, element }),
    heal: (amount) => calls.push({ k: 'heal', amount }),
    knockback: () => {},
    nearest: () => [enemy],
    player: () => ({ x: 0, z: 0, hp: 10, maxHp: 100, fx: 0, fz: 1 }),
    enemy: () => enemy,
    rng: () => 0.5,
    emit: () => {},
  };
  const ev = { target: 'enemy', id: 'e', kind: 'spear', x: 1, z: 0, fx: 0, fz: 1, amount: hit, charge: 1, source: 'strike', heavy: true };
  let pairs = [];
  try {
    pairs = def.fx(pw) || [];
  } catch {
    return [];
  }
  for (const [, fn] of pairs) {
    try {
      fn(api, ev);
    } catch {
      /* a stand-in api cannot answer everything: skip that effect */
    }
  }
  return calls;
}

/** The power of a card (or a held blessing) at a level. */
const powerAt = (card, level) => powerOf({ kind: card.kind, rarity: card.rarity || 'common', level });

/**
 * The stat lines of an offered card, at most `max`. A Soma card compares its level now with the next one (from -> to); a new card
 * shows what it gives, compared with the prince's own number where there is one (Move speed 6.5 -> 7.3 m/s).
 */
export function cardStats(card, max = 1) {
  if (!card) return [];
  if (Array.isArray(card.stats)) return card.stats.slice(0, max);
  const def = BY_ID[card.id];
  if (!def) return [];
  const soma = !!card.soma || Number.isFinite(card.levelTo);
  const level = Math.max(1, Number(card.level) || 1);
  const now = linesAt(def, powerAt(card, level));
  if (!soma) return now.slice(0, max).map(clean);
  const next = linesAt(def, powerAt(card, Math.max(level, Number(card.levelTo) || level + 1)));
  return next
    .map((n) => {
      const o = now.find((x) => x.key === n.key);
      return { ...n, from: o ? o.to : n.from };
    })
    .slice(0, max)
    .map(clean);
}

function clean({ label, from, to, unit }) {
  const o = { label, to };
  if (from != null && String(from) !== String(to)) o.from = from;
  if (unit) o.unit = unit;
  return o;
}
