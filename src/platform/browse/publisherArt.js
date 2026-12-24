// The cinematic art of a game, for the cine hub (posters, wide cards, hero backdrops). Every game with a painted cover
// under public/art/cinematic/ is listed here; a game without one (a new plugin) falls back to its manifest's SVG cover.
const COVERS = {
  'hyderabad-tycoon': ['hero', '01'],
  'ludo-lanes': ['ludo', '02'],
  'tambola-night': ['tambola', '04'],
  'word-rush': ['word', '05'],
  'carrom-club': ['carrom', '03'],
  autowala: ['autowala', '06'], // 1672x941 painting: an auto splashing past Charminar at dusk (the title is baked into its left third)
};

/** `{ src, number }` of a game's painted cover (720x480 or 2:1), or null. */
export function publisherArt(game) {
  const own = game?.art?.poster;
  if (typeof own?.src === 'string' && own.src.startsWith('/') && !own.src.startsWith('//')) return own;
  const cover = COVERS[game?.id];
  return cover ? { src: `/art/cinematic/${cover[0]}.webp`, number: cover[1] } : null;
}

/**
 * The full-bleed backdrop of a title (home hero slide, game page). `flip` mirrors art whose quiet side is on the
 * right so the title text always sits on the calm left; `pos` is the object-position that keeps the subject in view.
 */
const BACKDROPS = {
  'hyderabad-tycoon': { src: '/art/cinematic/hero.webp', pos: '86% 40%', phonePos: '64% 30%' },
  // the same painting with its baked-in title painted out of the sky (the page puts its own title there). The auto and Charminar are on the
  // right two thirds; on a phone the crop is narrow, so keep the auto in view
  autowala: { src: '/art/cinematic/autowala-hero.webp', pos: '72% 50%', phonePos: '78% 50%' },
};
const DETAIL_BACKDROPS = {
  'hyderabad-tycoon': { src: '/art/cinematic/nawabi-setup.webp', pos: '30% 40%', phonePos: '32% 30%', flip: true },
};

export function backdropArt(game, { detail = false } = {}) {
  const id = game?.id;
  const supplied = (detail && game?.art?.detailBackdrop) || game?.art?.backdrop;
  if (typeof supplied?.src === 'string' && supplied.src.startsWith('/') && !supplied.src.startsWith('//')) return supplied;
  const own = (detail && DETAIL_BACKDROPS[id]) || BACKDROPS[id];
  if (own) return own;
  const art = publisherArt(game);
  return art ? { src: art.src, pos: '62% 45%', phonePos: '60% 40%' } : null;
}
