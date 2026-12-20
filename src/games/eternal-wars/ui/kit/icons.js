// The painted icon map (UI agent): public/art/eternal-wars/icons/<kind>/<id>.webp, made by the lead. A file that is not there yet
// falls back to the SVG glyph (Icons.jsx). Each URL is probed ONCE with a HEAD request: the dev server and the hub's SPA fallback
// answer unknown paths with the page itself (200 text/html), so only an image/* content type counts (as render/sky/index.js does).
// Pure apart from the injected fetch; unit-tested in kit.test.js.
import { ART } from '../art.js';

export const ICON_ROOT = `${ART}/icons`;

/** Kinds: blessings (by blessing id), givers (heraldic sigils), slots, currency, weapons, misc. */
export const ICON_KINDS = Object.freeze(['blessings', 'givers', 'slots', 'currency', 'weapons', 'misc']);

const CURRENCY_ALIAS = { coin: 'gold', gems: 'gold', karma: 'punya' };
const SLOT_ALIAS = { divine: 'cast', heavy: 'special' };

/** The URL of a painted icon, or null for an unknown kind / empty id. */
export function iconUrl(kind, id) {
  if (!ICON_KINDS.includes(kind) || id == null || id === '') return null;
  let key = String(id)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');
  if (!key) return null;
  if (kind === 'currency') key = CURRENCY_ALIAS[key] || key;
  if (kind === 'slots') key = SLOT_ALIAS[key] || key;
  return `${ICON_ROOT}/${kind}/${key}.webp`;
}

/** The painted icon of a held blessing or an offer card: its own id; a forge ember shows the equipped weapon. */
export function blessingIconUrl(b) {
  if (!b) return null;
  if (b.kind === 'ember' || b.side === 'forge') return iconUrl('weapons', b.weapon || 'khadga');
  return iconUrl('blessings', b.id);
}

const cache = new Map(); // url -> true | false | Promise<boolean>
const subs = new Map(); // url -> Set<fn>

/** The known state of a URL: true (an image), false (missing), undefined (not probed yet / in flight). */
export function iconKnown(url) {
  const v = cache.get(url);
  return typeof v === 'boolean' ? v : undefined;
}

/** Probe once; resolves true when the server sends an image. Never rejects. */
export function probeIcon(url, fetchFn = typeof fetch === 'function' ? fetch : null) {
  if (!url) return Promise.resolve(false);
  const known = cache.get(url);
  if (typeof known === 'boolean') return Promise.resolve(known);
  if (known) return known;
  const p = (fetchFn ? Promise.resolve().then(() => fetchFn(url, { method: 'HEAD' })) : Promise.resolve(null))
    .then((r) => !!r && r.ok && /^image\//.test(r.headers?.get?.('content-type') || ''))
    .catch(() => false)
    .then((ok) => {
      cache.set(url, ok);
      for (const fn of subs.get(url) || []) fn(ok);
      subs.delete(url);
      return ok;
    });
  cache.set(url, p);
  return p;
}

/** Wait for a probe result (used by the React hook). Returns an unsubscribe. */
export function onIconKnown(url, fn) {
  if (!subs.has(url)) subs.set(url, new Set());
  subs.get(url).add(fn);
  return () => subs.get(url)?.delete(fn);
}

/** Tests: forget every probe. */
export function resetIconCache() {
  cache.clear();
  subs.clear();
}

/** Tests / debug: mark URLs as present or missing without a request. */
export function primeIcons(urls, ok = true) {
  for (const u of urls) cache.set(u, !!ok);
}
