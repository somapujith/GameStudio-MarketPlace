"""Eternal Wars UI art (UI agent): web-optimised copies of the painted art for the game's UI and the hub.

Run from the repo root:  python src/games/eternal-wars/ui/tools/make-art.py [--src <assets-source/eternal-wars>]
Writes public/art/eternal-wars/ (NOT backdrops/, which is the lead's):
  title.webp                     the title key art (concept 12), full-bleed background of the title screen
  cover.webp                     16:9 crop of the key art for the hub cards / game page
  icon.webp                      the prince's face, square, for the hub app icon
  portraits/<speaker>.webp       dialogue portraits, background cut out (transparent), from characters/final/portrait-<name>.png;
                                 speakers without a final portrait yet use the earlier painted portrait (characters/portraits/p0N-*.png)
  givers/<giver>.webp            blessing-card faces (indra, agni, varuna, vishasura), cropped from concept 08 and the final sheets
Re-run it when new final portraits land (portrait-yama.png, portrait-chitragupta.png, ...): they replace the interim ones.
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'public', 'art', 'eternal-wars')
DEFAULT_SRC = r'A:\Coding\Projects\GameHub\assets-source\eternal-wars'

# speaker id -> final portrait name, interim (older painted) portrait
SPEAKERS = {
    'prince': ('portrait-hero.png', 'portraits/p01-hero.png'),
    'vishasura': ('portrait-vishasura.png', 'portraits/p02-vishasura.png'),
    'yama': ('portrait-yama.png', 'portraits/p03-yama.png'),
    'chitragupta': ('portrait-chitragupta.png', 'portraits/p04-chitragupta.png'),
    'mayasura': ('portrait-mayasura.png', 'portraits/p05-mayasura.png'),
    'indra': ('portrait-indra.png', None),
    'agni': ('portrait-agni.png', None),
    'varuna': ('portrait-varuna.png', None),
}

# giver face crops: (source relative to src, box l, t, r, b)
GIVERS = {
    'indra': ('concepts/08-blessing-choice.png', (268, 0, 528, 260)),
    'agni': ('concepts/08-blessing-choice.png', (668, 0, 928, 260)),
    'vishasura': ('concepts/08-blessing-choice.png', (1128, 0, 1388, 260)),
    'varuna': ('characters/final/sheet-varuna.png', (1222, 14, 1432, 224)),
}


def save_webp(img, path, quality=80):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'WEBP', quality=quality, method=6)
    print(f'{os.path.relpath(path, ROOT)}  {img.size[0]}x{img.size[1]}  {os.path.getsize(path) // 1024} KB')


def cut_out(img, tol=34.0):
    """Paper background -> transparent: everything connected to the border that is close to the paper colour goes."""
    rgb = np.asarray(img.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    band = max(4, int(min(w, h) * 0.02))
    border = np.concatenate([rgb[:band].reshape(-1, 3), rgb[:, :band].reshape(-1, 3), rgb[:, -band:].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    near = dist < tol
    labels, n = ndimage.label(near)
    edge = set(np.unique(np.concatenate([labels[0], labels[:, 0], labels[:, -1]]))) - {0}
    mask_bg = np.isin(labels, list(edge))
    # big enclosed pockets of paper (between an arm and the body) go too
    sizes = ndimage.sum(near, labels, index=np.arange(1, n + 1))
    means = ndimage.mean(dist, labels, index=np.arange(1, n + 1))
    for i, (s, m) in enumerate(zip(sizes, means), start=1):
        if s > h * w * 0.002 and m < tol * 0.55:
            mask_bg |= labels == i
    fg = ~mask_bg
    fg = ndimage.binary_opening(fg, iterations=2)
    fg = ndimage.binary_fill_holes(fg) | (fg & ~mask_bg)
    fg = ndimage.binary_erosion(fg, iterations=1)
    alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    out = img.convert('RGBA')
    out.putalpha(alpha)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=DEFAULT_SRC)
    args = ap.parse_args()
    src = args.src
    if not os.path.isdir(src):
        sys.exit(f'no source folder {src}')

    key = Image.open(os.path.join(src, 'concepts', '12-title-key-art.png')).convert('RGB')
    save_webp(key, os.path.join(OUT, 'title.webp'), quality=74)
    # the hub cover: the whole 3:2 painting, smaller; the SVG cover slices it to any frame (16:9 cards, 2:3 posters keep the prince)
    save_webp(key.resize((1080, 720), Image.LANCZOS), os.path.join(OUT, 'cover.webp'), quality=70)

    hero = Image.open(os.path.join(src, 'characters', 'final', 'portrait-hero.png')).convert('RGB')
    save_webp(hero.crop((372, 40, 812, 480)).resize((256, 256), Image.LANCZOS), os.path.join(OUT, 'icon.webp'), quality=80)

    made = []
    for speaker, (final, interim) in SPEAKERS.items():
        path = os.path.join(src, 'characters', 'final', final)
        if not os.path.exists(path):
            path = os.path.join(src, 'characters', interim) if interim else None
        if not path or not os.path.exists(path):
            print(f'portraits/{speaker}: no source yet (the dialogue shows a name plate)')
            continue
        img = Image.open(path)
        img = img.resize((560, round(560 * img.size[1] / img.size[0])), Image.LANCZOS)
        save_webp(cut_out(img), os.path.join(OUT, 'portraits', f'{speaker}.webp'), quality=78)
        made.append(speaker)
    # the UI only asks for portraits that exist (no 404s): keep its list in step
    gen = os.path.join(ROOT, 'src', 'games', 'eternal-wars', 'ui', 'portraits.gen.js')
    with open(gen, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('// Written by ui/tools/make-art.py: the speakers with a painted portrait in public/art/eternal-wars/portraits/.\n')
        fh.write(f"export const PORTRAIT_IDS = [{', '.join(repr(s) for s in made)}];\n")
    print(f'{os.path.relpath(gen, ROOT)}: {made}')

    for giver, (rel, box) in GIVERS.items():
        img = Image.open(os.path.join(src, rel)).convert('RGB')
        face = img.crop(box).resize((192, 192), Image.LANCZOS)
        if 'sheet-' in rel:
            # a character-sheet head sits on paper: cut it out and paint it onto a water-blue wash like the concept's orbs
            cut = cut_out(face, tol=30)
            yy, xx = np.mgrid[0:192, 0:192]
            r = np.clip(np.sqrt((xx - 96) ** 2 + (yy - 80) ** 2) / 136, 0, 1)[..., None]
            wash = (np.array([88, 170, 220]) * (1 - r) + np.array([22, 40, 92]) * r).astype(np.uint8)
            bg = Image.fromarray(wash, 'RGB').convert('RGBA')
            bg.alpha_composite(cut)
            face = bg.convert('RGB')
        save_webp(face, os.path.join(OUT, 'givers', f'{giver}.webp'), quality=78)

    total = 0
    for dp, _, files in os.walk(OUT):
        if os.path.basename(dp) == 'backdrops':
            continue
        total += sum(os.path.getsize(os.path.join(dp, f)) for f in files)
    print(f'total (without backdrops/): {total // 1024} KB')


if __name__ == '__main__':
    main()
