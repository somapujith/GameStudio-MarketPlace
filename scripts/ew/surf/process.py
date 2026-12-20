"""Eternal Wars painted surfaces (WORLD/surfaces): source paintings -> web textures in public/art/eternal-wars/surfaces/.

    python scripts/ew/surf/process.py [--src <fx dir>] [--out <dir>] [--preview <dir>]

Inputs (assets-source/eternal-wars/fx/): tex-paataala-floor.png, tex-hall-floor.png (top-down 3 x 3 tile sheets), tex-cliff.png (a rock face,
side view), decal-mandala.png (one medallion on white), decal-ground.png (8 floor decals, 4 x 2 on white).

Outputs (webp, power of two; the game builds the mipmaps): for each texture a medium/high size and a low-tier size (`-lo`):
  floor-paataala, floor-hall   1024 / 512   RGB   3 x 3 cells cut exactly at the joint crossings, so ANY cell sits next to any other (the floor
                                                  shader swaps and mirrors cells per tile); the crossing rosette is re-stamped identically.
  cliff                        1024 / 512   RGB   seamless both ways (offset + min-error-cut blend: the stitch runs where the two ends agree)
  mandala                      1024 / 512   RGBA  the white keyed out (flood fill from the border), colours bled under the transparent texels
  decals                       1024x512 / 512x256 RGBA  atlas of the 8 decals, 4 columns x 2 rows, each centred in its cell
  band-paataala, band-hall     1024x128 / 512x64 RGB  the ornamental border band (tiles along u): gold rails, a frieze of lotus petals
  ornaments                    1024x512 / 512x256 RGBA  [inset floor panel | corner rosette]
A preview folder (default: none) gets tiled previews for checking the seams by eye. The seam numbers are printed: for every texture that tiles,
the mean colour step across a seam vs. the mean step between neighbouring texels inside (a seam is invisible when they are close).
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DEFAULT_SRC = 'A:/Coding/Projects/GameHub/assets-source/eternal-wars/fx'
DEFAULT_OUT = os.path.join(ROOT, 'public', 'art', 'eternal-wars', 'surfaces')


# ------------------------------------------------------------------------------------------------ helpers
def load_rgb(path):
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255.0


def to_img(a, mode='RGB'):
    return Image.fromarray(np.clip(a * 255.0 + 0.5, 0, 255).astype(np.uint8), mode)


def resize(a, w, h):
    """High-quality resize of a float image (any channel count)."""
    out = []
    for c in range(a.shape[2]):
        im = Image.fromarray(np.ascontiguousarray(a[..., c]).astype(np.float32), 'F').resize((w, h), Image.LANCZOS)
        out.append(np.asarray(im))
    return np.clip(np.stack(out, axis=2), 0, 1)


def save_webp(a, path, quality=86):
    mode = 'RGBA' if a.shape[2] == 4 else 'RGB'
    kw = dict(quality=quality, method=6)
    if mode == 'RGBA':
        kw['alpha_quality'] = 92
        kw['exact'] = True  # keep the bled colours under alpha 0 (the mipmaps average them in)
    to_img(a, mode).save(path, 'WEBP', **kw)
    return os.path.getsize(path)


def seam_report(a):
    """Mean colour step across the wrap seams vs. between neighbouring texels inside."""
    a = a[..., :3]
    return {
        'inside_x': round(float(np.abs(a[:, 1:] - a[:, :-1]).mean()), 4), 'wrap_x': round(float(np.abs(a[:, 0] - a[:, -1]).mean()), 4),
        'inside_y': round(float(np.abs(a[1:] - a[:-1]).mean()), 4), 'wrap_y': round(float(np.abs(a[0] - a[-1]).mean()), 4),
    }


def bleed(rgb, alpha, thresh=0.02):
    """Fill the colour of transparent texels with the colour of the nearest opaque one (no white or black fringes in the mipmaps)."""
    solid = alpha > thresh
    if solid.all() or not solid.any():
        return rgb
    dist, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    out = rgb[iy, ix]
    soft = np.stack([ndimage.gaussian_filter(out[..., c], 6) for c in range(3)], axis=2)
    w = np.clip(dist / 12.0, 0, 1)[..., None]
    out = out * (1 - w) + soft * w
    return np.where(solid[..., None], rgb, out)


def key_white(rgb, bg_thresh=0.9, enclosed=0.0, halo=2):
    """Alpha for a painting on white: the background is the near-white region connected to the border (white inside the painting stays);
    a 2 px band along it gets a partial alpha from how far each texel is from white, and its colour is un-mixed from the white."""
    whiteness = rgb.min(axis=2)
    lab, _ = ndimage.label(whiteness > bg_thresh)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg = np.isin(lab, border[border > 0])
    if enclosed > 0:
        bg |= whiteness > enclosed  # also the white caught inside closed outlines (crack loops)
    ring = ndimage.binary_dilation(bg, iterations=halo) & ~bg
    a_edge = np.clip((1.0 - whiteness) / 0.45, 0, 1)
    alpha = np.where(bg, 0.0, np.where(ring, a_edge, 1.0))
    a3 = np.maximum(alpha, 1e-3)[..., None]
    fg = np.clip((rgb - (1 - a3)) / a3, 0, 1)
    rgb = np.where(((alpha > 0) & (alpha < 0.999))[..., None], fg, rgb)
    return rgb, np.clip(ndimage.gaussian_filter(alpha, 0.6), 0, 1)


# ------------------------------------------------------------------------------------------------ floors: re-grid the 3 x 3 sheet
def joint_profile(a, kind, axis):
    """1D signal that peaks on the joint lines (axis 0: one value per column x; axis 1: per row y). gold: the inlay; dark: the grout."""
    s = np.clip(a[..., 0] - a[..., 2], 0, 1) if kind == 'gold' else 1.0 - a.mean(axis=2)
    p = s.mean(axis=axis)
    return np.convolve(np.r_[p[-4:], p, p[:4]], np.ones(5) / 5, mode='same')[4:-4]


def find_joints(p, n=3, search=45):
    """Centres of the n joint lines of a sheet of n cells (circular: the first may straddle the wrap), sub-pixel."""
    L = len(p)
    base = np.median(p)
    out = []
    for k in range(n):
        c = int(round(k * L / n))
        idx = np.arange(c - search, c + search + 1)
        seg = p[idx % L]
        i = int(np.argmax(seg))
        lo, hi = max(0, i - 6), min(len(seg), i + 7)
        w = np.clip(seg[lo:hi] - base, 0, None)
        pos = float((np.arange(lo, hi) * w).sum() / max(w.sum(), 1e-6))
        out.append(c - search + pos)
    return out


def sample_bilinear(a, xs, ys):
    H, W, _ = a.shape
    x0 = np.floor(xs).astype(int)
    y0 = np.floor(ys).astype(int)
    fx = (xs - x0)[..., None]
    fy = (ys - y0)[..., None]
    x0 %= W
    y0 %= H
    x1 = (x0 + 1) % W
    y1 = (y0 + 1) % H
    return a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x1] * fx * (1 - fy) + a[y1, x0] * (1 - fx) * fy + a[y1, x1] * fx * fy


def regrid(a, xj, yj, C):
    """Cut the cells between the joint centres (wrapping) and resample each to C x C: returns the (nC x nC) sheet, joints exactly on the cell edges."""
    H, W, _ = a.shape
    xs = list(xj) + [xj[0] + W]
    ys = list(yj) + [yj[0] + H]
    n = len(xj)
    out = np.zeros((C * n, C * n, 3), np.float32)
    t = np.arange(C) / C  # cell edge texel = the joint centre
    for j in range(n):
        for i in range(n):
            X, Y = np.meshgrid(xs[i] + t * (xs[i + 1] - xs[i]), ys[j] + t * (ys[j + 1] - ys[j]))
            out[j * C:(j + 1) * C, i * C:(i + 1) * C] = sample_bilinear(a, X, Y)
    return out


def stamp_crossings(sheet, C, n, radius, src_ij=(1, 1)):
    """Re-stamp the rosette at every joint crossing with one and the same rosette (from crossing src_ij), feathered: any four cells then meet
    in a whole rosette whatever the floor shader puts next to what."""
    S = C * n
    r = radius
    yy, xx = np.mgrid[-r:r, -r:r]
    patch = sheet[(src_ij[1] * C + yy) % S, (src_ij[0] * C + xx) % S].copy()
    d = np.sqrt(xx.astype(np.float32) ** 2 + yy.astype(np.float32) ** 2) / r
    m = np.clip((1.0 - d) / 0.25, 0, 1)[..., None]
    for j in range(n):
        for i in range(n):
            Y = (j * C + yy) % S
            X = (i * C + xx) % S
            sheet[Y, X] = sheet[Y, X] * (1 - m) + patch * m
    return sheet


def unify_joints(sheet, C, n, half):
    """Every cell's border carries half a joint line; cells from different places of the painting meet once the shader swaps them. Blend each
    border band toward the mean joint profile across ALL the joints (keeping 40 % of its own painting), so any two halves join."""
    S = C * n
    prof = np.zeros((2 * half, 3), np.float32)
    count = 0
    for k in range(n):
        o = k * C
        idx = (np.arange(o - half, o + half)) % S
        prof += sheet[:, idx].mean(axis=0)  # across the vertical joints (columns)
        prof += sheet[idx, :].mean(axis=1)  # across the horizontal joints (rows)
        count += 2
    prof /= count
    w = (1.0 - np.abs(np.arange(-half, half) + 0.5) / half) ** 0.7 * 0.6  # strongest on the joint centre
    for k in range(n):
        o = k * C
        idx = (np.arange(o - half, o + half)) % S
        sheet[:, idx] = sheet[:, idx] * (1 - w[None, :, None]) + prof[None, :, :] * w[None, :, None]
        sheet[idx, :] = sheet[idx, :] * (1 - w[:, None, None]) + prof[:, None, :] * w[:, None, None]
    return sheet


def process_floor(src, name, kind, out_dir, preview, rosette_r, joint_half):
    a = load_rgb(src)
    xj = find_joints(joint_profile(a, kind, 0))
    yj = find_joints(joint_profile(a, kind, 1))
    C = 342  # 3 x 342 = 1026, resized to 1024 at the end (each cell exactly a third of the texture)
    sheet = regrid(a, xj, yj, C)
    sheet = unify_joints(sheet, C, 3, joint_half)
    sheet = stamp_crossings(sheet, C, 3, rosette_r)
    rep = {'joints_x': [round(v, 1) for v in xj], 'joints_y': [round(v, 1) for v in yj]}
    cells = [sheet[j * C:(j + 1) * C, i * C:(i + 1) * C] for j in range(3) for i in range(3)]
    # any cell next to any other (the shader swaps them): the step across a joint vs. the step inside a cell
    rep['any_pair_step_x'] = round(float(np.mean([np.abs(p[:, -1] - q[:, 0]).mean() for p in cells for q in cells])), 4)
    rep['any_pair_step_y'] = round(float(np.mean([np.abs(p[-1] - q[0]).mean() for p in cells for q in cells])), 4)
    rep['inside_step'] = round(float(np.mean([np.abs(c[:, 1:] - c[:, :-1]).mean() for c in cells])), 4)
    big = resize(sheet, 1024, 1024)
    lo = resize(sheet, 512, 512)
    rep.update(seam_report(big))
    rep['avg'] = '#%02x%02x%02x' % tuple(int(v * 255) for v in big.reshape(-1, 3).mean(axis=0))
    rep['bytes'] = save_webp(big, os.path.join(out_dir, f'{name}.webp'))
    rep['bytes_lo'] = save_webp(lo, os.path.join(out_dir, f'{name}-lo.webp'))
    if preview:
        rng = np.random.default_rng(3)
        cs = 1024 / 3
        rows = []
        for j in range(6):
            row = []
            for i in range(6):
                cj, ci = divmod(int(rng.integers(9)), 3)
                c = big[int(cj * cs):int(cj * cs) + 341, int(ci * cs):int(ci * cs) + 341]
                if rng.random() < 0.5:
                    c = c[:, ::-1]
                if kind != 'gold' and rng.random() < 0.5:
                    c = c[::-1]
                row.append(c)
            rows.append(np.concatenate(row, axis=1))
        to_img(np.concatenate(rows, axis=0)).resize((1200, 1200), Image.LANCZOS).save(os.path.join(preview, f'{name}-swapped.png'))
    return rep


# ------------------------------------------------------------------------------------------------ cliff: min-error-cut wrap in both axes
def seamless_axis(img, axis, overlap, feather=4):
    """Make img wrap along `axis` (1 = x): the last `overlap` texels (what continues past the end) and the first ones are joined along the cut
    where they differ least (dynamic programming), feathered. The result is `overlap` texels shorter along that axis."""
    if axis == 0:
        return seamless_axis(img.transpose(1, 0, 2), 1, overlap, feather).transpose(1, 0, 2)
    H, W, _ = img.shape
    b = overlap
    P = img[:, W - b:]
    Q = img[:, :b]
    err = ((P - Q) ** 2).sum(axis=2)
    err[:, :feather + 1] = 1e9
    err[:, b - feather - 1:] = 1e9
    cost = err.copy()
    back = np.zeros(err.shape, np.int64)
    for y in range(1, H):
        prev = cost[y - 1]
        st = np.stack([np.r_[np.inf, prev[:-1]], prev, np.r_[prev[1:], np.inf]])
        k = st.argmin(axis=0)
        cost[y] += st.min(axis=0)
        back[y] = k - 1
    path = np.zeros(H, np.int64)
    path[-1] = int(cost[-1].argmin())
    for y in range(H - 1, 0, -1):
        path[y - 1] = np.clip(path[y] + back[y, path[y]], 0, b - 1)
    m = np.clip((np.arange(b)[None, :] - path[:, None]) / feather + 0.5, 0, 1)[..., None]
    return np.concatenate([P * (1 - m) + Q * m, img[:, b:W - b]], axis=1)


def process_cliff(src, out_dir, preview):
    a = load_rgb(src)
    before = seam_report(a)
    s = seamless_axis(seamless_axis(a, 1, 140), 0, 140)
    big = resize(s, 1024, 1024)
    lo = resize(s, 512, 512)
    rep = {'before': before, 'after': seam_report(big)}
    rep['avg'] = '#%02x%02x%02x' % tuple(int(v * 255) for v in big.reshape(-1, 3).mean(axis=0))
    rep['bytes'] = save_webp(big, os.path.join(out_dir, 'cliff.webp'))
    rep['bytes_lo'] = save_webp(lo, os.path.join(out_dir, 'cliff-lo.webp'))
    if preview:
        to_img(np.tile(big, (2, 2, 1))).resize((1200, 1200), Image.LANCZOS).save(os.path.join(preview, 'cliff-tiled.png'))
    return rep


# ------------------------------------------------------------------------------------------------ mandala and decals
def square_crop(rgb, alpha, margin=1.02, thresh=0.5):
    ys, xs = np.nonzero(alpha > thresh)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    half = max(xs.max() - xs.min(), ys.max() - ys.min()) / 2 * margin + 2
    size = int(np.ceil(half * 2))
    sq = np.zeros((size, size, 4), np.float32)
    ox, oy = int(round(cx - half)), int(round(cy - half))
    H, W = alpha.shape
    sx0, sy0 = max(0, ox), max(0, oy)
    sx1, sy1 = min(W, ox + size), min(H, oy + size)
    sq[sy0 - oy:sy1 - oy, sx0 - ox:sx1 - ox, :3] = rgb[sy0:sy1, sx0:sx1]
    sq[sy0 - oy:sy1 - oy, sx0 - ox:sx1 - ox, 3] = alpha[sy0:sy1, sx0:sx1]
    sq[..., :3] = bleed(sq[..., :3], sq[..., 3])
    return sq, (int(xs.max() - xs.min()), int(ys.max() - ys.min()))


def process_mandala(src, out_dir, preview):
    rgb, alpha = key_white(load_rgb(src))
    sq, _ = square_crop(rgb, alpha, 1.0)
    big = resize(sq, 1024, 1024)
    lo = resize(sq, 512, 512)
    rep = {'disc_px': sq.shape[0], 'bytes': save_webp(big, os.path.join(out_dir, 'mandala.webp')), 'bytes_lo': save_webp(lo, os.path.join(out_dir, 'mandala-lo.webp'))}
    if preview:
        bg = np.ones((1024, 1024, 3), np.float32) * np.array([0.25, 0.15, 0.28])
        to_img(bg * (1 - big[..., 3:]) + big[..., :3] * big[..., 3:]).save(os.path.join(preview, 'mandala-on-floor.png'))
    return rep, sq


DECAL_NAMES = ['cracks', 'rubble', 'moss', 'scorch', 'ink', 'petals', 'tiles', 'pebbles']


def process_decals(src, out_dir, preview, cell=256):
    rgb = load_rgb(src)
    H, W, _ = rgb.shape
    cols, rows = 4, 2
    atlas = np.zeros((rows * cell, cols * cell, 4), np.float32)
    info = []
    for k in range(cols * rows):
        j, i = divmod(k, cols)
        x0, x1 = int(i * W / cols), int((i + 1) * W / cols)
        y0, y1 = int(j * H / rows), int((j + 1) * H / rows)
        c_rgb, c_a = key_white(rgb[y0:y1, x0:x1], enclosed=0.93, halo=8)  # light grey edge strokes become see-through
        sq, (bw, bh) = square_crop(c_rgb, c_a, 1.05, 0.3)
        inner = cell - 8  # a 4 px clear margin: the mipmaps never bleed a neighbour in
        atlas[j * cell + 4:j * cell + 4 + inner, i * cell + 4:i * cell + 4 + inner] = resize(sq, inner, inner)
        info.append({'name': DECAL_NAMES[k], 'w': bw, 'h': bh})
    atlas[..., :3] = bleed(atlas[..., :3], atlas[..., 3])
    lo = resize(atlas, atlas.shape[1] // 2, atlas.shape[0] // 2)
    rep = {'cells': info, 'bytes': save_webp(atlas, os.path.join(out_dir, 'decals.webp')), 'bytes_lo': save_webp(lo, os.path.join(out_dir, 'decals-lo.webp'))}
    if preview:
        bg = np.ones(atlas.shape[:2] + (3,), np.float32) * np.array([0.42, 0.3, 0.45])
        to_img(bg * (1 - atlas[..., 3:]) + atlas[..., :3] * atlas[..., 3:]).save(os.path.join(preview, 'decals-on-floor.png'))
    return rep


# ------------------------------------------------------------------------------------------------ ornaments painted here from our own art
def stone_strip(floor_big, w, h, rng, dark, skip=()):
    """A strip of the floor's own painted stone (cell interiors, away from the joints), darkened: the ground of a band or a panel."""
    cs = floor_big.shape[0] // 3
    m = int(cs * 0.2)
    out = np.zeros((h, w, 3), np.float32)
    x = 0
    f = 32
    while x < w:
        k = int(rng.integers(9))
        if k in skip:
            continue
        cj, ci = divmod(k, 3)
        cell = floor_big[cj * cs + m:(cj + 1) * cs - m, ci * cs + m:(ci + 1) * cs - m]
        piece = resize(cell, cell.shape[1], h)
        if x == 0:
            take = min(piece.shape[1], w)
            out[:, :take] = piece[:, :take]
            x = take
            continue
        t = np.linspace(0, 1, f)[None, :, None]
        out[:, x - f:x] = out[:, x - f:x] * (1 - t) + piece[:, :f] * t
        rest = piece[:, f:]
        take = min(rest.shape[1], w - x)
        out[:, x:x + take] = rest[:, :take]
        x += take
    return out * dark


LOTUS_CELLS = (2, 3, 7)  # the cells of the Paataala sheet with a painted lotus (kept out of the ornament grounds)


def petal(cx, base, hw, hh):
    """An upright lotus petal (pointing toward -y): a broad body that narrows to a pointed, slightly flared tip. Returns polygon points."""
    left, right = [], []
    for s in np.linspace(0, 1, 48):
        # a teardrop: a rounded base, full sides, and straight-ish flanks that meet in a sharp tip
        w = hw * (1.0 - s) ** 1.25 * (1.0 + 1.6 * s) / 1.12 * min(1.0, (s + 0.06) / 0.22) ** 0.5
        y = base - hh * s
        left.append((cx - w, y))
        right.append((cx + w, y))
    return left + right[::-1]


def make_band(floor_big, gold, ink, dark, w=1024, h=128, ss=4, seed=5, skip=()):
    """The border band (a temple plinth's padma moulding laid flat): painted stone ground; a gold rail with a string of beads on the outer
    (bottom) side; a frieze of upright lotus petals, a second row half a step behind; a thin gold rail on the inner (top) side. The petals
    point to the top of the image (v = 1: into the room). Tiles along u (8 petals per width). Drawn at ss x and filtered down."""
    rng = np.random.default_rng(seed)
    ground = stone_strip(floor_big, w + 48, h, rng, dark, skip)
    t = np.linspace(0, 1, 48)[None, :, None]
    ground[:, :48] = ground[:, w:w + 48] * (1 - t) + ground[:, :48] * t  # wrap along u
    ground = ground[:, :w]
    W, H = w * ss, h * ss
    lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    g = tuple(int(v * 255) for v in gold) + (255,)
    gd = tuple(int(v * 255 * 0.62) for v in gold) + (255,)
    k = tuple(int(v * 255) for v in ink) + (255,)
    lw = int(2.6 * ss)
    # the outer rail (bottom) and its beads
    y0 = H - int(12 * ss)
    rail = int(7 * ss)
    d.rectangle([-10, y0 - rail - lw, W + 10, y0 + lw], fill=k)
    d.rectangle([-10, y0 - rail, W + 10, y0], fill=g)
    n_beads = 32
    br = W / n_beads * 0.32
    by = H - int(5.5 * ss)
    for i in range(-1, n_beads + 1):
        bx = (i + 0.5) * W / n_beads
        d.ellipse([bx - br - lw * 0.7, by - br - lw * 0.7, bx + br + lw * 0.7, by + br + lw * 0.7], fill=k)
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=g)
    # the inner rail (top)
    yt = int(10 * ss)
    d.rectangle([-10, yt - lw, W + 10, yt + int(4 * ss) + lw], fill=k)
    d.rectangle([-10, yt, W + 10, yt + int(4 * ss)], fill=g)
    base = y0 - rail - lw
    top = yt + int(4 * ss) + lw
    hh = (base - top) * 0.9
    n = 8
    period = W / n
    # the back row (darker gold, half a step over), then the front row
    for i in range(-1, n + 2):
        cx = (i + 0.5) * period
        d.polygon(petal(cx, base, period * 0.4 + lw, hh * 0.86 + lw), fill=k)
        d.polygon(petal(cx, base, period * 0.4, hh * 0.86), fill=gd)
    for i in range(-1, n + 2):
        cx = i * period
        d.polygon(petal(cx, base + lw * 0.2, period * 0.42 + lw, hh + lw), fill=k)
        d.polygon(petal(cx, base, period * 0.42, hh), fill=g)
        d.polygon(petal(cx, base - lw * 0.5, period * 0.2 + lw * 0.6, hh * 0.62 + lw * 0.6), fill=k)
        d.polygon(petal(cx, base - lw * 0.5, period * 0.2, hh * 0.62), fill=gd)
    la = np.asarray(lay.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255.0
    # painted wear: the gold is uneven (brush noise from the ground itself)
    lum = ground.mean(axis=2, keepdims=True)
    wear = np.clip((lum - lum.mean()) * 3.0 + 0.92, 0.62, 1.12)
    col = la[..., :3] * np.where(la[..., :3].mean(axis=2, keepdims=True) > 0.2, wear, 1.0)
    a = la[..., 3:]
    return np.clip(ground * (1 - a) + col * a, 0, 1)


def make_panel(mandala_rgba, floor_big, gold, ink, size=512, seed=9):
    """An inset floor panel: a square of dark painted stone in a gold double frame with the mandala's lotus heart in the middle."""
    rng = np.random.default_rng(seed)
    ground = np.concatenate([stone_strip(floor_big, size, size // 2, rng, 0.6, LOTUS_CELLS) for _ in range(2)], axis=0)
    m = mandala_rgba
    c = m.shape[0] // 2
    r = int(m.shape[0] * 0.168)  # inside the ring that holds the lotus (the beasts begin outside it)
    heart = m[c - r:c + r, c - r:c + r].copy()
    yy, xx = np.mgrid[-r:r, -r:r]
    dd = np.sqrt(xx.astype(np.float32) ** 2 + yy.astype(np.float32) ** 2)
    heart[..., 3] *= np.clip((r * 0.97 - dd) / 3.0, 0, 1)
    ring = np.clip(1.0 - np.abs(dd - r * 0.95) / (r * 0.03), 0, 1)
    heart[..., :3] *= (1 - ring * 0.9)[..., None]
    hs = int(size * 0.64)
    heart = resize(heart, hs, hs)
    o = (size - hs) // 2
    a = heart[..., 3:]
    ground[o:o + hs, o:o + hs] = ground[o:o + hs, o:o + hs] * (1 - a) + heart[..., :3] * a
    ss = 4
    Wp = size * ss
    lay = Image.new('RGBA', (Wp, Wp), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    g = tuple(int(v * 255) for v in gold) + (255,)
    k = tuple(int(v * 255) for v in ink) + (255,)
    lw = 4 * ss
    for inset, wid in ((12, 14), (38, 6)):
        e = inset * ss
        ww = wid * ss
        d.rectangle([e - lw, e - lw, Wp - e + lw, Wp - e + lw], outline=k, width=ww + 2 * lw)
        d.rectangle([e, e, Wp - e, Wp - e], outline=g, width=ww)
    for cx in (25, size - 25):
        for cy in (25, size - 25):
            X, Y, s = cx * ss, cy * ss, 8 * ss
            d.polygon([(X, Y - s - lw), (X + s + lw, Y), (X, Y + s + lw), (X - s - lw, Y)], fill=k)
            d.polygon([(X, Y - s), (X + s, Y), (X, Y + s), (X - s, Y)], fill=g)
    la = np.asarray(lay.resize((size, size), Image.LANCZOS)).astype(np.float32) / 255.0
    out = ground * (1 - la[..., 3:]) + la[..., :3] * la[..., 3:]
    return np.concatenate([np.clip(out, 0, 1), np.ones((size, size, 1), np.float32)], axis=2)


def make_rosette(hall_big, floor_big, size=512, skip=()):
    """The corner rosette of the border band: the eight-petal flower of the hall floor's crossings (masked out of its tile) on a round plate of
    painted stone with a gold and ink ring."""
    C = hall_big.shape[0] // 3
    r = int(C * 0.16)
    yy, xx = np.mgrid[-r:r, -r:r]
    patch = hall_big[(C + yy) % hall_big.shape[0], (C + xx) % hall_big.shape[1]].copy()
    goldness = patch[..., 0] - patch[..., 2]
    flower = ndimage.binary_fill_holes(ndimage.binary_dilation(goldness > 0.22, iterations=3))
    lab, nl = ndimage.label(flower)
    keep = lab == lab[r, r] if nl else flower
    fa = ndimage.gaussian_filter(keep.astype(np.float32), 1.0)[..., None]
    R = int(r * 1.45)
    rng = np.random.default_rng(4)
    plate = stone_strip(floor_big, 2 * R, 2 * R, rng, 0.55, skip)
    o = R - r
    plate[o:o + 2 * r, o:o + 2 * r] = plate[o:o + 2 * r, o:o + 2 * r] * (1 - fa) + patch * fa
    Y, X = np.mgrid[-R:R, -R:R]
    d = np.sqrt(X.astype(np.float32) ** 2 + Y.astype(np.float32) ** 2) / R
    gold = np.array([0.95, 0.70, 0.25], np.float32)
    ring_g = np.clip(1.0 - np.abs(d - 0.9) / 0.045, 0, 1)[..., None]
    ring_k = np.clip(1.0 - np.abs(d - 0.9) / 0.085, 0, 1)[..., None]
    plate = plate * (1 - ring_k * 0.9)
    plate = plate * (1 - ring_g) + gold * ring_g
    edge_k = np.clip(1.0 - np.abs(d - 0.985) / 0.03, 0, 1)[..., None]
    plate = plate * (1 - edge_k * 0.9)
    alpha = np.clip((1.0 - d) / 0.015, 0, 1)
    rgba = np.concatenate([plate, alpha[..., None]], axis=2)
    rgba[..., :3] = bleed(rgba[..., :3], rgba[..., 3])
    return resize(rgba, size, size)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=DEFAULT_SRC)
    ap.add_argument('--out', default=DEFAULT_OUT)
    ap.add_argument('--preview', default=None)
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    if o.preview:
        os.makedirs(o.preview, exist_ok=True)
    S = lambda n: os.path.join(o.src, n)
    report = {}
    report['floor-paataala'] = process_floor(S('tex-paataala-floor.png'), 'floor-paataala', 'gold', o.out, o.preview, rosette_r=60, joint_half=9)
    report['floor-hall'] = process_floor(S('tex-hall-floor.png'), 'floor-hall', 'dark', o.out, o.preview, rosette_r=96, joint_half=5)
    report['cliff'] = process_cliff(S('tex-cliff.png'), o.out, o.preview)
    rep, mandala = process_mandala(S('decal-mandala.png'), o.out, o.preview)
    report['mandala'] = rep
    report['decals'] = process_decals(S('decal-ground.png'), o.out, o.preview)
    fp = np.asarray(Image.open(os.path.join(o.out, 'floor-paataala.webp')).convert('RGB')).astype(np.float32) / 255.0
    fh = np.asarray(Image.open(os.path.join(o.out, 'floor-hall.webp')).convert('RGB')).astype(np.float32) / 255.0
    ink = (0.07, 0.035, 0.08)
    for name, floor, g, dark, skip in (('band-paataala', fp, (0.93, 0.66, 0.27), 0.6, LOTUS_CELLS), ('band-hall', fp * np.array([0.72, 0.74, 1.0], np.float32), (0.95, 0.70, 0.25), 0.5, LOTUS_CELLS)):  # the hall's cells carry ogee arcs: its band lies on darker, cooler plain stone
        band = make_band(floor, g, ink, dark, skip=skip)
        report[name] = {'bytes': save_webp(band, os.path.join(o.out, f'{name}.webp')), 'bytes_lo': save_webp(resize(band, 512, 64), os.path.join(o.out, f'{name}-lo.webp'))}
        report[name].update(seam_report(band))
        if o.preview:
            to_img(np.tile(band, (1, 2, 1))).save(os.path.join(o.preview, f'{name}.png'))
    panel = make_panel(mandala, fp, (0.93, 0.66, 0.27), ink)
    rosette = make_rosette(resize(fh, 1026, 1026), fp, skip=LOTUS_CELLS)
    orn = np.concatenate([panel, rosette], axis=1)
    orn[..., :3] = bleed(orn[..., :3], orn[..., 3])
    report['ornaments'] = {'bytes': save_webp(orn, os.path.join(o.out, 'ornaments.webp')), 'bytes_lo': save_webp(resize(orn, 512, 256), os.path.join(o.out, 'ornaments-lo.webp'))}
    if o.preview:
        bg = np.ones(orn.shape[:2] + (3,), np.float32) * np.array([0.3, 0.2, 0.32])
        to_img(bg * (1 - orn[..., 3:]) + orn[..., :3] * orn[..., 3:]).save(os.path.join(o.preview, 'ornaments.png'))
    json.dump(report, sys.stdout, indent=1)
    print()


if __name__ == '__main__':
    main()
