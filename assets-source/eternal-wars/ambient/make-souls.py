"""Eternal Wars ambient souls: key the painted soul sheets (Codex, flat chroma-green background, monochrome value studies) and pack them
into one atlas per realm, plus the cell table the game reads.

    python assets-source/eternal-wars/ambient/make-souls.py [--preview <png>]

In:  assets-source/eternal-wars/ambient/source/souls-hall-a.png, souls-hall-b.png (8 souls each), souls-asura-a.png (6 shades)
Out: public/art/eternal-wars/ambient/souls-hall.webp, souls-paataala.webp   (RGB = the painted VALUE, grey; A = coverage)
     src/games/eternal-wars/render/ambient/atlas.gen.js                       (per cell: uv rect, quad size and feet offset in units of
                                                                                 the sheet's standing soul's height)
The game tints the value bands per realm in the shader (render/ambient/souls.js), so one painting serves every palette.
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
SRC = os.path.join(HERE, 'source')
OUT_ART = os.path.join(ROOT, 'public', 'art', 'eternal-wars', 'ambient')
OUT_JS = os.path.join(ROOT, 'src', 'games', 'eternal-wars', 'render', 'ambient', 'atlas.gen.js')

CW, CH = 192, 256  # one cell (px)
PAD = 6  # px kept free round a figure inside its cell
FOOT = 4  # px under the feet

# per sheet: the file, the names of its figures left to right, and which figure is the standing reference (height 1.0)
SHEETS = {
    'hall': [
        ('souls-hall-a.png', ['pray', 'drift', 'kneel', 'old', 'child', 'sit', 'diya', 'float'], 0),
        ('souls-hall-b.png', ['pray', 'drift', 'kneel', 'old', 'child', 'sit', 'diya', 'float'], 0),
    ],
    'paataala': [
        ('souls-asura-a.png', ['hulk', 'thin', 'naga', 'imp', 'wisp', 'twins'], 0),
    ],
}
COLS = {'hall': 4, 'paataala': 3}


def key_green(rgb):
    """Alpha and value from a monochrome figure over flat green: the figure is grey (r = g = b), the matte (0, 255, 0) only adds green."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    rb = (r + b) * 0.5
    a = np.clip(1.0 - (g - rb) / 245.0, 0.0, 1.0)
    a = np.clip((a - 0.06) / 0.88, 0.0, 1.0)
    v = np.where(a > 1e-3, np.clip(rb / np.maximum(a, 1e-3), 0, 255), 0)
    return a, v


def figures(a, n):
    """The n biggest separate figures (bounding boxes left to right), parts closer than 14 px merged."""
    solid = a > 0.25
    grown = ndi.binary_dilation(solid, iterations=14)
    lab, k = ndi.label(grown)
    boxes = []
    for i, sl in enumerate(ndi.find_objects(lab), start=1):
        if sl is None:
            continue
        sub = solid[sl] & (lab[sl] == i)
        area = int(sub.sum())
        if area < 1500:
            continue
        yy, xx = np.nonzero(sub)
        ys, xs = sl
        boxes.append((area, xs.start + int(xx.min()), ys.start + int(yy.min()), xs.start + int(xx.max()) + 1, ys.start + int(yy.max()) + 1, i))
    boxes.sort(reverse=True)
    boxes = sorted(boxes[:n], key=lambda b: b[1])
    if len(boxes) != n:
        raise SystemExit(f'expected {n} figures, found {len(boxes)}')
    return boxes, lab


def build(realm):
    cells = []
    tiles = []
    for fname, names, ref in SHEETS[realm]:
        rgb = np.asarray(Image.open(os.path.join(SRC, fname)).convert('RGB')).astype(np.float32)
        a, v = key_green(rgb)
        boxes, lab = figures(a, len(names))
        ref_h = boxes[ref][4] - boxes[ref][2]
        for (area, x0, y0, x1, y1, li), name in zip(boxes, names):
            # only this figure's pixels (a neighbour's stray brush tip stays out)
            mask = ndi.binary_dilation(lab[y0:y1, x0:x1] == li, iterations=2)
            fa = a[y0:y1, x0:x1] * mask
            fv = v[y0:y1, x0:x1]
            h, w = fa.shape
            s = min((CH - PAD - FOOT) / h, (CW - 2 * PAD) / w)
            nw, nh = max(1, round(w * s)), max(1, round(h * s))
            # premultiplied resize (no dark or green fringe), then un-premultiply
            pa = Image.fromarray((fa * 255).astype(np.uint8)).resize((nw, nh), Image.LANCZOS)
            pv = Image.fromarray((fv * fa).astype(np.uint8)).resize((nw, nh), Image.LANCZOS)
            pa = np.asarray(pa).astype(np.float32) / 255.0
            pv = np.asarray(pv).astype(np.float32)
            vv = np.where(pa > 0.02, np.clip(pv / np.maximum(pa, 0.02), 0, 255), 0)
            cell_a = np.zeros((CH, CW), np.float32)
            cell_v = np.zeros((CH, CW), np.float32)
            ox = (CW - nw) // 2
            oy = CH - FOOT - nh
            cell_a[oy:oy + nh, ox:ox + nw] = pa
            cell_v[oy:oy + nh, ox:ox + nw] = vv
            cell_a[cell_a < 0.04] = 0
            tiles.append((cell_v, cell_a))
            unit = s * ref_h  # cell px per standing-soul height
            cells.append({'name': name, 'w': round(CW / unit, 4), 'h': round(CH / unit, 4), 'foot': round(FOOT / unit, 4), 'fig': round(h / ref_h, 4)})
    cols = COLS[realm]
    rows = (len(tiles) + cols - 1) // cols
    W, H = cols * CW, rows * CH
    atlas = np.zeros((H, W, 4), np.uint8)
    for i, (cv, ca) in enumerate(tiles):
        cx, cy = (i % cols) * CW, (i // cols) * CH
        atlas[cy:cy + CH, cx:cx + CW, 0] = cv.astype(np.uint8)
        atlas[cy:cy + CH, cx:cx + CW, 1] = cv.astype(np.uint8)
        atlas[cy:cy + CH, cx:cx + CW, 2] = cv.astype(np.uint8)
        atlas[cy:cy + CH, cx:cx + CW, 3] = (ca * 255).astype(np.uint8)
        # uv rect, v measured from the BOTTOM of the image (three flips textures by default)
        cells[i]['uv'] = [round(cx / W, 5), round(1 - (cy + CH) / H, 5), round((cx + CW) / W, 5), round(1 - cy / H, 5)]
    os.makedirs(OUT_ART, exist_ok=True)
    path = os.path.join(OUT_ART, f'souls-{realm}.webp')
    Image.fromarray(atlas, 'RGBA').save(path, 'WEBP', quality=88, method=6)
    print(path, os.path.getsize(path), 'bytes', f'{W}x{H}')
    return cells, atlas


def main():
    out = {}
    previews = []
    for realm in SHEETS:
        cells, atlas = build(realm)
        out[realm] = {'url': f'/art/eternal-wars/ambient/souls-{realm}.webp', 'cells': cells}
        previews.append(atlas)
    lines = []
    for realm, d in out.items():
        cells = ',\n'.join('      ' + json.dumps(c, separators=(', ', ': ')) for c in d['cells'])
        lines.append(f'  {realm}: {{\n    url: {json.dumps(d["url"])},\n    cells: [\n{cells},\n    ],\n  }},')
    js = (
        '// GENERATED by assets-source/eternal-wars/ambient/make-souls.py: do not edit. The soul atlases (one per realm): per cell its uv rect\n'
        '// [u0, v0, u1, v1] (v from the bottom), the quad it is drawn on (w, h) and the gap under the feet (foot), in units of the sheet\'s\n'
        '// standing soul\'s height; fig = the figure\'s own height in those units.\n'
        'export const SOUL_ATLAS = {\n' + '\n'.join(lines) + '\n};\n'
    )
    with open(OUT_JS, 'w', newline='\n') as f:
        f.write(js)
    print(OUT_JS)
    if '--preview' in sys.argv:
        p = sys.argv[sys.argv.index('--preview') + 1]
        h = max(a.shape[0] for a in previews)
        w = sum(a.shape[1] for a in previews)
        canvas = np.zeros((h, w, 3), np.uint8)
        canvas[:] = (40, 36, 60)
        x = 0
        for a in previews:
            al = a[..., 3:4].astype(np.float32) / 255.0
            canvas[: a.shape[0], x : x + a.shape[1]] = (a[..., :3] * al + canvas[: a.shape[0], x : x + a.shape[1]] * (1 - al)).astype(np.uint8)
            x += a.shape[1]
        Image.fromarray(canvas).save(p)
        print(p)


if __name__ == '__main__':
    main()
