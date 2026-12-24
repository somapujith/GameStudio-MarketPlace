// The painted covers are plain files under public/art/cinematic/: a typo here would not fail anywhere, the cards would just fall back to the SVG art.
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backdropArt, publisherArt } from './publisherArt.js';

const IDS = ['hyderabad-tycoon', 'ludo-lanes', 'tambola-night', 'word-rush', 'carrom-club', 'autowala'];
const onDisk = (src) => resolve(process.cwd(), 'public' + src);

describe('painted covers', () => {
  it.each(IDS)('%s has a cover and a backdrop that exist in public/', (id) => {
    const game = { id };
    for (const art of [publisherArt(game), backdropArt(game), backdropArt(game, { detail: true })]) {
      expect(art, `${id} has painted art`).toBeTruthy();
      expect(art.src).toMatch(/^\/art\/cinematic\/[a-z-]+\.webp$/);
      expect(existsSync(onDisk(art.src)), `${art.src} exists`).toBe(true);
      expect(statSync(onDisk(art.src)).size, `${art.src} is a real image`).toBeGreaterThan(20_000);
    }
  });

  it('Autowala: the cover keeps the painting as it is; the hero backdrop is the copy with its title painted out (the page prints its own)', () => {
    const cover = publisherArt({ id: 'autowala' });
    const hero = backdropArt({ id: 'autowala' });
    expect(cover.src).toBe('/art/cinematic/autowala.webp');
    expect(hero.src).toBe('/art/cinematic/autowala-hero.webp');
    expect(backdropArt({ id: 'autowala' }, { detail: true }).src).toBe(hero.src);
    // the auto and Charminar are on the right: the crop has to look right of centre, on a phone even more so
    expect(parseFloat(hero.pos)).toBeGreaterThan(50);
    expect(parseFloat(hero.phonePos)).toBeGreaterThan(parseFloat(hero.pos) - 1);
  });

  it('a game without painted art gets none (its manifest SVG cover is the fallback)', () => {
    expect(publisherArt({ id: 'a-new-plugin' })).toBeNull();
    expect(backdropArt({ id: 'a-new-plugin' })).toBeNull();
    expect(publisherArt(undefined)).toBeNull();
  });
  it('uses a plugin supplied poster and wide backdrop independently', () => {
    const poster={src:'/iron-warrior/cover.png',pos:'68% 50%'};
    const backdrop={src:'/iron-warrior/gallery/workshop-hero.png',pos:'64% 50%'};
    const game={id:'iron-warrior',art:{poster,backdrop}};
    expect(publisherArt(game)).toBe(poster);
    expect(backdropArt(game)).toBe(backdrop);
    expect(backdropArt(game,{detail:true})).toBe(backdrop);
  });
  it('accepts a separate detail backdrop while rejecting external plugin image paths', () => {
    const detailBackdrop={src:'/own/detail.png'};
    expect(backdropArt({id:'own',art:{detailBackdrop}},{detail:true})).toBe(detailBackdrop);
    for(const src of ['https://outside.test/art.png','//outside.test/art.png']){
      expect(publisherArt({id:'own',art:{poster:{src}}})).toBeNull();
      expect(backdropArt({id:'own',art:{backdrop:{src}}})).toBeNull();
    }
  });
});
