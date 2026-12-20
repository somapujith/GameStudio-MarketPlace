"""Eternal Wars: a procedural EXPLOSION BLOB CLUSTER flipbook (8 frames), the stand-in for the painted fx-blast sheet.

    python scripts/ew/fx/blast_proc.py <out.png>      (a preview strip of the 8 frames over grey)

The look of a 2D animated-film explosion: dense ROUND FLAT BLOBS with bold dark ink outlines, bright yellow-white at the heart, orange and
deep red outward, each blob with a flat lighter crescent; frame 1 a tight hot core, 2-4 the cluster grows, 5 the biggest with flying chunks
and ink specks, 6-7 the blobs break into curling dark smoke puffs with ember dots, 8 thin grey wisps. frames() -> 8 x (alpha, straight rgb)
float arrays (S x S), the slicer (slice_fx.py) packs them like a painted sheet's flipbook when assets-source has no fx-blast.png.
"""
import math
import sys

import numpy as np

S = 256
INK = np.array([0.09, 0.03, 0.06])
HEAT = [  # heart -> rim: white-yellow, yellow, orange, red-orange, deep red
    np.array([1.0, 0.98, 0.86]),
    np.array([1.0, 0.86, 0.3]),
    np.array([1.0, 0.58, 0.12]),
    np.array([0.93, 0.3, 0.08]),
    np.array([0.66, 0.12, 0.07]),
]
SMOKE = [np.array([0.22, 0.15, 0.16]), np.array([0.34, 0.26, 0.27]), np.array([0.48, 0.41, 0.41])]
EXPAND = [0.16, 0.42, 0.62, 0.78, 0.92, 1.0, 1.05, 1.1]


def heat_col(h):
    """h 0 (heart) .. 1 (rim) -> a flat band colour (no blending: bands)."""
    k = min(len(HEAT) - 1, max(0, int(h * len(HEAT))))
    return HEAT[k]


def blobs(rng, n):
    out = []
    for i in range(n):
        a = rng.random() * math.tau
        d = math.sqrt(rng.random()) * 0.95
        r = 0.16 + rng.random() * 0.16 - d * 0.06
        up = 0.25 + rng.random() * 0.25  # the cloud rises: blobs drift up as it grows
        out.append((a, d, r, up, rng.random()))
    return out


def frame(f, seed=7):
    """One frame: (alpha S x S, straight colour S x S x 3)."""
    rng = np.random.default_rng(seed)
    B = blobs(rng, 26)
    ys, xs = np.mgrid[0:S, 0:S].astype(np.float32) + 0.5
    alpha = np.zeros((S, S), np.float32)
    col = np.zeros((S, S, 3), np.float32)
    cx, cy = S / 2, S * 0.56
    R = S * 0.4
    e = EXPAND[f]
    cool = max(0.0, (f - 4) / 3.0)  # 0 until frame 5, 1 at frame 8
    ink_w = 3.2 if f < 6 else 2.4

    queue = []

    def disc(px, py, r, fill, light=None, ink=True, a=1.0):
        queue.append((px, py, r, fill, light, ink, a))

    def flush():
        # ink first for every disc, then the fills: the outline runs round the OUTSIDE of the mass only, the inside reads by colour
        for (px, py, r, fill, light, ink, a) in queue:
            if ink:
                m = np.hypot(xs - px, ys - py) < r + ink_w
                col[m] = INK
                alpha[m] = np.maximum(alpha[m], a)
        for (px, py, r, fill, light, ink, a) in queue:
            d = np.hypot(xs - px, ys - py)
            m = d < r
            col[m] = fill
            alpha[m] = np.maximum(alpha[m], a)
            if light is not None:
                # a flat lighter crescent toward the upper left
                dl = np.hypot(xs - (px - r * 0.22), ys - (py - r * 0.24))
                m2 = m & (dl < r * 0.68)
                col[m2] = light
        queue.clear()

    # draw from the rim to the heart (the bright inner blobs sit on top, their ink lines overlapping the outer ones)
    order = sorted(B, key=lambda b: -b[1])
    if f == 0:
        disc(cx, cy, R * 0.34, HEAT[1], HEAT[0])
        for k in range(5):
            a = k / 5 * math.tau + 0.4
            disc(cx + math.cos(a) * R * 0.22, cy + math.sin(a) * R * 0.2, R * 0.16, HEAT[1], HEAT[0])
        disc(cx, cy, R * 0.2, HEAT[0])
    else:
        for (a, d, r, up, j) in order:
            dd = d * e
            px = cx + math.cos(a) * dd * R
            py = cy + math.sin(a) * dd * R * 0.85 - up * R * e * (0.35 + cool * 0.6)
            rr = r * R * (0.75 + 0.55 * e) * (1.0 - 0.25 * cool * (0.5 + j))
            if cool > 0 and j < 0.35 + cool * 0.6:
                # this blob has gone to smoke
                tone = SMOKE[min(2, int((d + cool * 0.6) * 2))]
                if f == 7:
                    if j > 0.55:
                        continue
                    tone = SMOKE[2]
                    rr *= 0.7
                disc(px, py, rr, tone, tone * 1.35 + 0.05, ink=True)
            else:
                h = min(0.99, d * 0.6 + (1 - e) * 0.08 + cool * 0.45 + j * 0.12)
                c = heat_col(h)
                lc = heat_col(max(0.0, h - 0.25))
                disc(px, py, rr, c, lc)
        if f <= 4:
            # the hot heart on top
            disc(cx, cy - R * 0.08 * e, R * (0.2 + 0.08 * e), HEAT[1], HEAT[0])
            disc(cx - R * 0.03, cy - R * 0.12 * e, R * 0.12, HEAT[0], ink=False)
    flush()
    if f in (4, 5):
        # flying chunks and ink specks
        for k in range(10):
            a = rng.random() * math.tau
            d = R * (1.05 + rng.random() * 0.35) * e
            r = 2.5 + rng.random() * 5.5
            fill = INK if k % 3 else HEAT[3]
            disc(cx + math.cos(a) * d, cy + math.sin(a) * d * 0.85 - R * 0.2, r, fill, ink=k % 3 == 0)
    if f in (5, 6):
        # ember dots in the smoke
        for k in range(9):
            a = rng.random() * math.tau
            d = R * rng.random() * 0.9 * e
            disc(cx + math.cos(a) * d, cy + math.sin(a) * d * 0.8 - R * 0.3 * cool, 2.2 + rng.random() * 2.5, HEAT[1], ink=False)
    flush()
    return alpha, np.clip(col, 0, 1)


def frames(seed=7):
    return [frame(f, seed) for f in range(8)]


if __name__ == '__main__':
    from PIL import Image

    out = sys.argv[1] if len(sys.argv) > 1 else 'blast-preview.png'
    strip = np.full((S, S * 8, 3), 0.35, np.float32)
    for f, (a, c) in enumerate(frames()):
        strip[:, f * S:(f + 1) * S] = c * a[..., None] + strip[:, f * S:(f + 1) * S] * (1 - a[..., None])
    Image.fromarray((strip * 255).astype(np.uint8)).save(out)
    print(out)
