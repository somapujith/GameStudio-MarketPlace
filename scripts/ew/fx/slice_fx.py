"""Eternal Wars: slice the painted effect sheets into one texture atlas (+ an erosion map) for render/vfx.

    python scripts/ew/fx/slice_fx.py [--src <dir with fx-*.png>] [--debug <dir>]

Each source sheet is 8 separate elements on a plain WHITE background, 2 rows x 4. For every sheet:
  1. key the white out: near-white pixels connected to a cell border are background (flood fill from the cell edges); an enclosed
     near-white region is a HOLE (background) when ink rims it, else a painted white-hot CORE (kept);
  2. the edge band next to the background is un-blended from white (colour-to-alpha), so the dark ink outline keeps its anti-aliasing;
  3. the pieces are grouped per cell (by centroid) and cropped (flipbooks: one fixed square per cell, so frames keep scale and centre);
  4. an erosion field per element: the distance to the shape's edge (normalised) mixed with fbm noise -> the shader dissolves from the
     edges and thin parts inward, breaking up the shape;
  5. colour is premultiplied in LINEAR light and stored sRGB-encoded (the GPU's sRGB decode gives back premultiplied linear colour).
A handful of small greyscale sprites (spark shard, droplet, ember, rock chip, ash flake, twinkle, puff) are drawn procedurally for the
particles; the shader recolours them with a ramp per instance.
Output: public/art/eternal-wars/fx/fx-atlas.webp (2048 x 2048 RGBA, lossy colour q92 + lossless alpha), fx-erode.webp (1024 x 1024 grey) and
src/games/eternal-wars/render/vfx/atlas-index.js (element rects).
"""
import argparse
import hashlib
import json
import math
import os
import sys
import zlib

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
DEFAULT_SRC = r'A:\Coding\Projects\GameHub\assets-source\eternal-wars\fx'
OUT_DIR = os.path.join(ROOT, 'public', 'art', 'eternal-wars', 'fx')
INDEX_JS = os.path.join(ROOT, 'src', 'games', 'eternal-wars', 'render', 'vfx', 'atlas-index.js')
ATLAS = 2048
ERODE_DIV = 2
PAD = 6

# family -> (file, scale applied to the source pixels, options)
SHEETS = [
    ('slash', 'fx-slash.png', 0.62, {}),
    ('impact', 'fx-impact.png', 0.5, {}),
    ('fire', 'fx-fire.png', 0.5, {'flipbook': True}),
    ('lightning', 'fx-lightning.png', 0.5, {}),
    ('water', 'fx-water.png', 0.48, {}),
    ('shadow', 'fx-shadow.png', 0.46, {}),
    ('dust', 'fx-dust.png', 0.46, {}),
    ('decal', 'decal-ground.png', 0.42, {'only': [0, 3, 4]}),
    # the explosion blob cluster flipbook: the painted sheet when assets-source has it, else blast_proc.py's procedural frames
    ('blast', 'fx-blast.png', 0.46, {'flipbook': True, 'procedural': 'blast_proc'}),
]
# enclosed white regions to force: (family, cell) -> 'hole' | 'core'
HOLE_OVERRIDE = {
    ('slash', 3): 'hole', ('impact', 4): 'hole', ('lightning', 3): 'hole', ('dust', 1): 'hole', ('water', 5): 'hole',
}


def srgb_to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def fbm(h, w, seed, octaves=4, base=24.0):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    tot = 0.0
    scale = base
    for _ in range(octaves):
        gh = max(2, int(math.ceil(h / scale)) + 2)
        gw = max(2, int(math.ceil(w / scale)) + 2)
        g = rng.random((gh, gw)).astype(np.float32)
        up = ndimage.zoom(g, (scale, scale), order=3)[:h, :w]
        if up.shape != (h, w):
            up = np.pad(up, ((0, h - up.shape[0]), (0, w - up.shape[1])), mode='edge')
        out += amp * up
        tot += amp
        amp *= 0.5
        scale /= 2.0
    out /= tot
    out -= out.min()
    out /= max(1e-6, out.max())
    return out


def key_sheet(rgb, family, debug=None):
    """rgb float 0..255 (H, W, 3) -> (alpha 0..1, straight colour 0..1) with the white background removed."""
    H, W, _ = rgb.shape
    mn = rgb.min(2)
    mx = rgb.max(2)
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    cand = (mn >= 232) & ((mx - mn) <= 20)
    lab, n = ndimage.label(cand, structure=[[0, 1, 0], [1, 1, 1], [0, 1, 0]])
    # cell borders: image edges + the grid lines between cells
    border = np.zeros((H, W), bool)
    border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
    for k in range(1, 4):
        border[:, int(round(W * k / 4))] = True
    border[int(round(H / 2)), :] = True
    touching = np.unique(lab[border & cand])
    bg = np.isin(lab, touching[touching > 0])
    # enclosed regions: hole when rimmed by ink, else a painted core
    sizes = ndimage.sum(np.ones_like(lab), lab, index=np.arange(1, n + 1))
    objs = ndimage.find_objects(lab)
    for i in range(1, n + 1):
        if i in touching:
            continue
        sl = objs[i - 1]
        if sl is None:
            continue
        y0, y1 = max(0, sl[0].start - 4), min(H, sl[0].stop + 4)
        x0, x1 = max(0, sl[1].start - 4), min(W, sl[1].stop + 4)
        reg = lab[y0:y1, x0:x1] == i
        ring = ndimage.binary_dilation(reg, iterations=3) & ~reg
        rl = lum[y0:y1, x0:x1][ring]
        inkish = (rl < 110).mean() if rl.size else 0
        cy = (sl[0].start + sl[0].stop) / 2
        cx = (sl[1].start + sl[1].stop) / 2
        cell = int(cy // (H / 2)) * 4 + int(cx // (W / 4))
        force = HOLE_OVERRIDE.get((family, cell))
        hole = inkish > 0.45 or sizes[i - 1] < 40 and inkish > 0.25
        if force == 'hole' and sizes[i - 1] > 400:
            hole = True
        if force == 'core':
            hole = False
        if hole:
            bg[y0:y1, x0:x1] |= reg
    # alpha: 0 on the background, colour-to-alpha (from white) in a thin band next to it, 1 inside
    dist = ndimage.distance_transform_edt(~bg)
    band = (~bg) & (dist <= 2.5)
    a_c2a = np.clip((255.0 - mn) / 255.0, 0, 1)
    a_c2a = np.clip(a_c2a / 0.8, 0, 1)
    alpha = np.where(bg, 0.0, np.where(band, a_c2a, 1.0))
    # straight colour: un-blend from white where alpha < 1
    a3 = np.maximum(alpha, 1e-4)[..., None]
    col = (rgb - 255.0 * (1 - alpha[..., None])) / a3
    col = np.clip(col, 0, 255) / 255.0
    col = np.where(alpha[..., None] >= 0.999, rgb / 255.0, col)
    # tiny specks of noise
    fg = alpha > 0.02
    flab, fn = ndimage.label(fg)
    if fn:
        fs = ndimage.sum(np.ones_like(flab), flab, index=np.arange(1, fn + 1))
        small = np.isin(flab, np.nonzero(fs < 10)[0] + 1)
        alpha[small] = 0
    if debug is not None:
        Image.fromarray((alpha * 255).astype(np.uint8)).save(os.path.join(debug, f'{family}-alpha.png'))
    return alpha.astype(np.float32), col.astype(np.float32)


def elements_of(alpha, col, family, opts, scale):
    H, W = alpha.shape
    cw, ch = W / 4, H / 2
    fg = alpha > 0.02
    lab, n = ndimage.label(fg, structure=np.ones((3, 3)))
    coms = ndimage.center_of_mass(fg, lab, index=np.arange(1, n + 1)) if n else []
    cell_of = np.zeros(n + 1, int) - 1
    for i, (cy, cx) in enumerate(coms, start=1):
        cell_of[i] = min(1, int(cy // ch)) * 4 + min(3, int(cx // cw))
    out = []
    only = opts.get('only')
    for cell in range(8):
        if only is not None and cell not in only:
            continue
        mask = np.isin(lab, np.nonzero(cell_of == cell)[0])
        if not mask.any():
            print(f'  ! {family}[{cell}] is empty', file=sys.stderr)
            continue
        r, c = cell // 4, cell % 4
        if opts.get('flipbook'):
            # one fixed square per cell, centred on the cell centre (frames keep their scale and position)
            side = int(min(cw, ch)) - 4
            cy, cx = (r + 0.5) * ch, (c + 0.5) * cw
            y0, x0 = int(round(cy - side / 2)), int(round(cx - side / 2))
            y1, x1 = y0 + side, x0 + side
        else:
            ys, xs = np.nonzero(mask)
            y0, y1 = max(0, ys.min() - 3), min(H, ys.max() + 4)
            x0, x1 = max(0, xs.min() - 3), min(W, xs.max() + 4)
        a = np.where(mask, alpha, 0)[y0:y1, x0:x1]
        cc = col[y0:y1, x0:x1]
        out.append({'family': family, 'cell': cell, 'a': a, 'col': cc, 'src': (x0, y0, x1 - x0, y1 - y0), 'scale': scale,
                    'pivot': (((c + 0.5) * cw - x0) / (x1 - x0), ((r + 0.5) * ch - y0) / (y1 - y0)) if opts.get('flipbook') else (0.5, 0.5)})
    return out


def erosion(a, seed):
    """0 outside; inside: low at the edge and on thin parts, high deep inside, with noise -> dissolve order."""
    inside = a > 0.35
    if not inside.any():
        return np.zeros_like(a)
    d = ndimage.distance_transform_edt(inside).astype(np.float32)
    ref = max(2.0, float(np.percentile(d[inside], 92)))
    dn = np.clip(d / ref, 0, 1) ** 0.75
    h, w = a.shape
    nz = fbm(h, w, seed, base=max(10.0, min(h, w) / 6))
    e = 0.62 * dn + 0.38 * nz
    e = np.where(a > 0.02, 0.025 + 0.975 * np.clip(e, 0, 1), 0.0)
    # the anti-aliased rim dissolves first
    e = np.where(inside, e, np.minimum(e, 0.02 + 0.03 * a))
    return e.astype(np.float32)


def resize_f(arr, w, h):
    im = Image.fromarray(arr.astype(np.float32), 'F')
    return np.asarray(im.resize((w, h), Image.Resampling.LANCZOS), np.float32)


def finish(el):
    """premultiplied linear RGBA + erosion at the atlas scale."""
    a = el['a']
    col = el['col']
    lin = srgb_to_lin(col) * a[..., None]
    ero = erosion(a, seed=zlib.crc32(f"{el['family']}:{el['cell']}".encode()) & 0xFFFF)
    sh, sw = a.shape
    w = max(4, int(round(sw * el['scale'])))
    h = max(4, int(round(sh * el['scale'])))
    A = np.clip(resize_f(a, w, h), 0, 1)
    rgb = np.stack([np.clip(resize_f(lin[..., k], w, h), 0, None) for k in range(3)], -1)
    rgb = np.minimum(rgb, A[..., None])
    E = np.clip(resize_f(ero, w, h), 0, 1)
    E = np.where(A > 0.01, np.maximum(E, 0.02), 0)
    el['A'], el['RGB'], el['E'], el['w'], el['h'] = A, rgb, E, w, h
    return el


# ---------------------------------------------------------------- procedural greyscale sprites (recoloured in the shader)
def sdf_sprite(name, w, h, sdf, outline=2.2, core=None):
    """sdf(x, y) in pixels (negative inside). Luminance ramp: ink outline 0.06, fill 0.5, hot core 1.0."""
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32) + 0.5
    d = sdf(xs, ys)
    a = np.clip(0.5 - d, 0, 1)
    ink = np.clip(d + outline + 0.5, 0, 1)
    lum = 0.5 * (1 - ink) + 0.06 * ink
    if core is not None:
        c = core(xs, ys)
        hot = np.clip(0.5 - c, 0, 1)
        lum = lum * (1 - hot) + 1.0 * hot
    lin = srgb_to_lin(np.clip(lum, 0, 1))
    rgb = np.stack([lin * a] * 3, -1)
    inside = a > 0.35
    dd = ndimage.distance_transform_edt(inside).astype(np.float32)
    e = np.where(a > 0.02, 0.03 + 0.97 * np.clip(dd / max(1.0, dd.max()), 0, 1) ** 0.6, 0)
    return {'family': 'prim', 'cell': name, 'A': a.astype(np.float32), 'RGB': rgb.astype(np.float32), 'E': e.astype(np.float32),
            'w': w, 'h': h, 'src': (0, 0, w, h), 'scale': 1.0, 'pivot': (0.5, 0.5)}


def lens(L, W):
    # an almond along x, pointed at both ends
    def f(x, y):
        u = (x - L / 2) / (L / 2)
        half = (W / 2 - 2) * np.clip(1 - u * u, 0, 1) ** 0.8
        return np.abs(y - W / 2) - half
    return f


def prims():
    out = []
    L, W = 112, 28
    out.append(sdf_sprite('shard', L, W, lens(L, W), outline=2.4, core=lambda x, y: lens(L, W)(x, y) + 5.5))
    # droplet: a circle with a short pointed tail to the left (+x is the travel direction)
    def drop(x, y):
        cx, cy, r = 40.0, 24.0, 15.0
        circ = np.hypot(x - cx, y - cy) - r
        u = np.clip((cx - x) / 34.0, 0, 1)
        tail = np.abs(y - cy) - r * (1 - u) ** 1.4
        tail = np.where(x < cx, np.maximum(tail, x - cx), 99)
        tail = np.where(x < cx - 34, 99, tail)
        return np.minimum(circ, tail)
    out.append(sdf_sprite('drop', 60, 48, drop, outline=2.4, core=lambda x, y: np.hypot(x - 44, y - 19) - 4.5))
    # ember: a flame tongue pointing up
    def ember(x, y):
        cx, cy = 22.0, 44.0
        circ = np.hypot(x - cx, y - cy) - 13
        u = np.clip((cy - y) / 38.0, 0, 1)
        wob = 3.0 * np.sin(u * 5.0)
        tongue = np.abs(x - cx - wob * u) - 13 * (1 - u) ** 1.2
        tongue = np.where(y < cy, np.maximum(tongue, y - cy), 99)
        tongue = np.where(y < 4, 99, tongue)
        return np.minimum(circ, tongue)
    out.append(sdf_sprite('ember', 44, 62, ember, outline=2.2, core=lambda x, y: np.hypot((x - 22) * 1.3, y - 46) - 6))
    # rock chip: an irregular pentagon
    pts = np.array([[6, 18], [16, 5], [34, 8], [40, 26], [22, 38], [8, 32]], np.float32)
    def poly(x, y):
        d = np.full(x.shape, 1e9, np.float32)
        s = np.ones(x.shape, np.float32)
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            e = b - a
            wx, wy = x - a[0], y - a[1]
            t = np.clip((wx * e[0] + wy * e[1]) / (e @ e), 0, 1)
            dx, dy = wx - e[0] * t, wy - e[1] * t
            d = np.minimum(d, np.hypot(dx, dy))
            c1 = y >= a[1]
            c2 = y < b[1]
            c3 = e[0] * wy > e[1] * wx
            flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
            s = np.where(flip, -s, s)
        return s * d
    out.append(sdf_sprite('chip', 46, 44, poly, outline=2.2, core=lambda x, y: np.hypot(x - 18, y - 14) - 5))
    # ash flake: a thin twisted sliver
    def flake(x, y):
        u = (x - 20) / 18
        return np.abs(y - 10 - 3 * np.sin(u * 2.5)) - 5 * np.clip(1 - u * u, 0, 1)
    out.append(sdf_sprite('flake', 40, 20, flake, outline=1.8))
    # twinkle: a 4-point star
    def twinkle(x, y):
        dx, dy = np.abs(x - 32), np.abs(y - 32)
        return np.minimum(dx * 0.22 + dy, dy * 0.22 + dx) - 7
    out.append(sdf_sprite('twinkle', 64, 64, twinkle, outline=2.0, core=lambda x, y: np.hypot(x - 32, y - 32) - 5))
    # puff: a cloud of overlapping circles (flat, outlined)
    circles = [(30, 44, 20), (52, 34, 22), (74, 46, 19), (48, 56, 18), (62, 58, 16)]
    def puff(x, y):
        d = np.full(x.shape, 1e9, np.float32)
        for cx, cy, r in circles:
            d = np.minimum(d, np.hypot(x - cx, y - cy) - r)
        return d
    out.append(sdf_sprite('puff', 100, 84, puff, outline=2.6, core=lambda x, y: np.hypot(x - 46, y - 34) - 9))
    # blot: an ink spatter thrown along +x: a ragged blob, satellite drops strewn ahead of it, two thin streaks
    rng = np.random.default_rng(31)
    sats = []
    for _ in range(9):
        a = rng.normal(0, 0.55)
        d = 30 + rng.random() * 30
        sats.append((44 + np.cos(a) * d, 40 + np.sin(a) * d * 0.8, 1.8 + rng.random() * 4.2))
    for _ in range(4):
        a = rng.random() * 6.283
        d = 22 + rng.random() * 8
        sats.append((44 + np.cos(a) * d, 40 + np.sin(a) * d, 1.5 + rng.random() * 2.0))
    def blot(x, y):
        ang = np.arctan2(y - 40, x - 40)
        r = 18 * (1 + 0.11 * np.sin(5 * ang + 1.3) + 0.07 * np.sin(9 * ang + 0.4) + 0.08 * np.cos(3 * ang))
        d = np.hypot(x - 40, (y - 40) * 1.1) - r
        for cx, cy, rr in sats:
            d = np.minimum(d, np.hypot(x - cx, y - cy) - rr)
        for oy, ln in ((-7, 44), (6, 38)):
            u = np.clip((x - 52) / ln, 0, 1)
            streak = np.abs(y - 40 - oy * 0.7 - u * oy * 0.5) - 4.2 * (1 - u) ** 1.1
            streak = np.where((x > 52) & (x < 52 + ln), streak, 99)
            d = np.minimum(d, streak)
        return d
    out.append(sdf_sprite('blot', 112, 80, blot, outline=1.6, core=lambda x, y: np.hypot(x - 36, y - 35) - 4))
    return out


def pack(els, size):
    """Shelf packer, tallest first. Sets el['x'], el['y']. Returns the used height."""
    order = sorted(els, key=lambda e: (-e['h'], -e['w']))
    x = y = shelf = 0
    for e in order:
        if x + e['w'] + PAD > size:
            x = 0
            y += shelf + PAD
            shelf = 0
        e['x'], e['y'] = x + PAD // 2, y + PAD // 2
        x += e['w'] + PAD
        shelf = max(shelf, e['h'])
    return y + shelf + PAD


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=DEFAULT_SRC)
    ap.add_argument('--debug', default=None)
    ap.add_argument('--fit', type=float, default=1.22, help='extra scale on every sheet (1.22: the blast flipbook fits)')
    args = ap.parse_args()
    if args.debug:
        os.makedirs(args.debug, exist_ok=True)
    els = []
    for family, fname, scale, opts in SHEETS:
        path = os.path.join(args.src, fname)
        if opts.get('procedural') and not os.path.exists(path):
            sys.dont_write_bytecode = True  # no __pycache__ next to the scripts
            import blast_proc
            got = []
            for f, (a, col) in enumerate(blast_proc.frames()):
                got.append({'family': family, 'cell': f, 'a': a, 'col': col, 'src': (0, 0, blast_proc.S, blast_proc.S),
                            'scale': 0.62 * args.fit, 'pivot': (0.5, 0.56)})
            print(f'{family}: {len(got)} procedural frames (no {fname})')
            els += [finish(e) for e in got]
            continue
        rgb = np.asarray(Image.open(path).convert('RGB'), np.float32)
        alpha, col = key_sheet(rgb, family, args.debug)
        got = elements_of(alpha, col, family, opts, scale * args.fit)
        print(f'{family}: {len(got)} elements')
        els += [finish(e) for e in got]
    els += prims()
    used = pack(els, ATLAS)
    print(f'packed {len(els)} elements, {used} / {ATLAS} px used')
    if used > ATLAS:
        sys.exit(f'does not fit: rerun with --fit {ATLAS / used * 0.98:.3f}')
    rgba = np.zeros((ATLAS, ATLAS, 4), np.float32)
    ero = np.zeros((ATLAS, ATLAS), np.float32)
    for e in els:
        y, x, h, w = e['y'], e['x'], e['h'], e['w']
        rgba[y:y + h, x:x + w, :3] = e['RGB']
        rgba[y:y + h, x:x + w, 3] = e['A']
        ero[y:y + h, x:x + w] = e['E']
    out = np.zeros((ATLAS, ATLAS, 4), np.uint8)
    out[..., :3] = np.round(lin_to_srgb(rgba[..., :3]) * 255)
    out[..., 3] = np.round(np.clip(rgba[..., 3], 0, 1) * 255)
    os.makedirs(OUT_DIR, exist_ok=True)
    atlas_path = os.path.join(OUT_DIR, 'fx-atlas.webp')
    # lossy colour (q92, sharp enough for flat paint; 2.4 MB lossless -> ~1 MB), lossless alpha
    Image.fromarray(out, 'RGBA').save(atlas_path, quality=92, alpha_quality=100, method=6, exact=True)
    eh = ATLAS // ERODE_DIV
    E = np.asarray(Image.fromarray(ero, 'F').resize((eh, eh), Image.Resampling.BOX), np.float32)
    erode_path = os.path.join(OUT_DIR, 'fx-erode.webp')
    Image.fromarray(np.round(np.clip(E, 0, 1) * 255).astype(np.uint8), 'L').convert('RGB').save(erode_path, lossless=True, method=6)
    if args.debug:
        # a preview over a mid grey (straight colour = premultiplied / alpha)
        a = rgba[..., 3:4]
        prev = lin_to_srgb(rgba[..., :3] + srgb_to_lin(np.full(3, 0.35, np.float32)) * (1 - a))
        Image.fromarray(np.round(prev * 255).astype(np.uint8)).save(os.path.join(args.debug, 'atlas-preview.png'))
        Image.fromarray(np.round(np.clip(ero, 0, 1) * 255).astype(np.uint8)).save(os.path.join(args.debug, 'erode-preview.png'))
    h = hashlib.sha1(open(atlas_path, 'rb').read() + open(erode_path, 'rb').read()).hexdigest()[:10]
    fam = {}
    for e in els:
        key = e['family']
        rect = [e['x'], e['y'], e['w'], e['h'], round(e['pivot'][0], 4), round(e['pivot'][1], 4)]
        if key == 'prim':
            fam.setdefault('prim', {})[e['cell']] = rect
        else:
            fam.setdefault(key, {})[e['cell']] = rect
    lines = [
        '// GENERATED by scripts/ew/fx/slice_fx.py: do not edit. The painted effect atlas (public/art/eternal-wars/fx/).',
        '// Each element: [x, y, w, h, pivotU, pivotV] in atlas pixels (origin top-left; pivot = the anchor inside the rect, 0..1).',
        f"export const FX_ATLAS = Object.freeze({{ size: {ATLAS}, url: '/art/eternal-wars/fx/fx-atlas.webp?v={h}', erode: '/art/eternal-wars/fx/fx-erode.webp?v={h}' }});",
        'export const FX_RECTS = Object.freeze({',
    ]
    for key, d in fam.items():
        if key == 'prim':
            inner = ', '.join(f'{k}: {json.dumps(v)}' for k, v in d.items())
            lines.append(f'  prim: Object.freeze({{ {inner} }}),')
        else:
            arr = [d[k] for k in sorted(d)]
            lines.append(f'  {key}: Object.freeze([')
            for v in arr:
                lines.append(f'    {json.dumps(v)},')
            lines.append('  ]),')
    lines.append('});')
    with open(INDEX_JS, 'w', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')
    print('wrote', atlas_path, os.path.getsize(atlas_path), 'bytes;', erode_path, os.path.getsize(erode_path), 'bytes;', INDEX_JS)


if __name__ == '__main__':
    main()
