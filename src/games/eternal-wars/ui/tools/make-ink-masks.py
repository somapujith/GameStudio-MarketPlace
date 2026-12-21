# Ink reveal masks of the Eternal Wars UI (UI motion): the frame sequences behind kit/ink.js. Each kind is ONE painterly "reveal map"
# (the order in which ink reaches each pixel: brush shards, bristle streaks, flung droplets, a ragged front), equalised so a threshold
# equals the share of the area covered, then cut into N hard-edged frames (the last one solid) and packed side by side in one webp.
# CSS plays a sheet with steps() (kit/ink.css), like hand-drawn animation on twos: 8-10 frames over ~170-320 ms.
#   python src/games/eternal-wars/ui/tools/make-ink-masks.py [out dir] [--preview preview.jpg]
# Output: <out>/<kind>.webp (white ink with alpha) and <out>/ink.json { kind: { frames, w, h } }. Deterministic (fixed seeds).
import json, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

OUT = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'public/art/eternal-wars/ui/ink'


def noise(h, w, cell, rng, octaves=4, persist=0.55):
    """Fractal value noise in [0, 1] (bicubic-upsampled random grids)."""
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        c = max(2.0, cell / (2 ** o))
        gh, gw = int(h / c) + 3, int(w / c) + 3
        g = rng.random((gh, gw)).astype(np.float32)
        big = np.asarray(Image.fromarray(g, 'F').resize((int(gw * c), int(gh * c)), Image.BICUBIC))
        out += amp * big[:h, :w]
        tot += amp
        amp *= persist
    out /= tot
    lo, hi = out.min(), out.max()
    return (out - lo) / max(1e-6, hi - lo)


def equalise(r):
    """Reveal map -> coverage rank in [0, 1]: threshold t then covers a share t of the area."""
    flat = r.ravel()
    order = np.argsort(flat, kind='stable')
    rank = np.empty_like(order, dtype=np.float32)
    rank[order] = np.linspace(0.0, 1.0, flat.size, dtype=np.float32)
    return rank.reshape(r.shape)


def droplets(r, rng, n, rmin, rmax, lead, front_of):
    """Flung ink drops: small discs that arrive `lead` earlier than the front around them."""
    h, w = r.shape
    yy, xx = np.mgrid[0:h, 0:w]
    for _ in range(n):
        cx, cy = rng.random() * w, rng.random() * h
        rad = (rmin + rng.random() * (rmax - rmin)) * min(w, h)
        d = np.hypot(xx - cx, (yy - cy) * (1 + 0.6 * rng.random()))
        disc = d < rad
        if disc.any():
            v = front_of(cx, cy) - lead * (0.5 + rng.random())
            r[disc] = np.minimum(r[disc], v)
    return r


def burst(w, h, ox, oy, seed, rays=11):
    """Ink bursting from a point (ox, oy in 0..1): shards shoot out along rays, the body follows with a ragged edge, drops fly ahead."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h
    asp = w / h
    dx, dy = (u - ox) * asp, (v - oy)
    far = max(np.hypot((c - ox) * asp, (e - oy)) for c in (0, 1) for e in (0, 1))
    d = np.hypot(dx, dy) / far
    a = np.arctan2(dy, dx)
    spike = np.zeros_like(d)
    for _ in range(rays):
        ang = rng.random() * 2 * np.pi
        wid = 0.05 + rng.random() * 0.12
        diff = np.angle(np.exp(1j * (a - ang)))
        spike = np.maximum(spike, (0.35 + 0.65 * rng.random()) * np.exp(-((diff / wid) ** 2)))
    warp = noise(h, w, 0.22 * max(w, h), rng, 4)
    fine = noise(h, w, 0.03 * max(w, h), rng, 3)
    r = d * (1.0 - 0.42 * spike) + 0.16 * (warp - 0.5) + 0.05 * (fine - 0.5)
    front = lambda cx, cy: np.hypot((cx / w - ox) * asp, (cy / h - oy)) / far
    r = droplets(r, rng, 26, 0.006, 0.022, 0.22, front)
    return equalise(r)


def stroke(w, h, seed, vertical=False):
    """One loaded brush dragged left -> right: a rounded head, bristle streaks that lag, ragged top and bottom edges, flecks ahead."""
    rng = np.random.default_rng(seed)  # vertical: built as a w-long horizontal stroke, then turned (top -> bottom)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h
    c = (v - 0.5) * 2  # -1 top .. 1 bottom
    rows = noise(h, 1, max(2, h / 22), rng, 3)[:, :1]  # bristles: one random lag per row, blurred a little
    rows = gaussian_filter(rows, (1.2, 0))
    head = 0.14 * c ** 2  # the head is rounded: the edges arrive later
    edge = np.clip(np.abs(c) - 0.72, 0, 1) * 1.6 * noise(h, w, 0.08 * w, rng, 3)
    body = noise(h, w, 0.25 * w, rng, 3)
    r = u * 0.82 + head + 0.10 * (rows - 0.5) + edge * 0.5 + 0.06 * (body - 0.5)
    r = droplets(r, rng, 14, 0.008, 0.03, 0.12, lambda cx, cy: cx / w * 0.82)
    m = equalise(r)
    return m.T.copy() if vertical else m


def flood(w, h, seed):
    """Ink rising from the bottom of the screen in tongues and drips (play backwards to drain it)."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h
    cols = gaussian_filter(noise(1, w, max(2, w / 9), rng, 4)[:1, :], (0, 2))  # tongues: some columns run ahead
    big = noise(h, w, 0.3 * w, rng, 4)
    fine = noise(h, w, 0.025 * w, rng, 3)
    r = (1 - v) * 0.8 + 0.22 * (cols - 0.5) + 0.14 * (big - 0.5) + 0.04 * (fine - 0.5)
    r = droplets(r, rng, 40, 0.004, 0.014, 0.16, lambda cx, cy: (1 - cy / h) * 0.8)
    return equalise(r)


# kind -> (map, frames). Frame k covers share ease(k / (N - 1)) of the area: ease-out, so the ink lands fast and settles.
KINDS = {
    'burst-c': (lambda: burst(384, 384, 0.5, 0.5, 11), 9),
    'burst-l': (lambda: burst(512, 288, 0.04, 0.55, 23, rays=9), 9),
    'burst-tl': (lambda: burst(448, 448, 0.08, 0.1, 37), 9),
    'burst-r': (lambda: np.fliplr(burst(512, 288, 0.04, 0.55, 23, rays=9)).copy(), 9),
    'stroke': (lambda: stroke(768, 176, 5), 8),
    'stroke-r': (lambda: np.fliplr(stroke(768, 176, 5)).copy(), 8),
    'stroke-v': (lambda: stroke(640, 176, 9, vertical=True), 8),
    'flood': (lambda: flood(640, 360, 3), 10),
}


def frames_of(m, n):
    h, w = m.shape
    eps = 1.6 / min(w, h)
    out = []
    for k in range(n):
        t = 1 - (1 - k / (n - 1)) ** 2.2
        if k == n - 1:
            a = np.ones_like(m)
        else:
            a = np.clip((t - m) / eps + 0.5, 0, 1)
        out.append(a)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    meta, previews = {}, []
    for kind, (make, n) in KINDS.items():
        m = make()
        fr = frames_of(m, n)
        h, w = m.shape
        sheet = np.concatenate(fr, axis=1)
        rgba = np.zeros((h, w * n, 4), np.uint8)
        rgba[..., :3] = 255
        rgba[..., 3] = (sheet * 255).round().astype(np.uint8)
        Image.fromarray(rgba, 'RGBA').save(os.path.join(OUT, f'{kind}.webp'), lossless=True, quality=100, method=6)
        meta[kind] = {'frames': n, 'w': w, 'h': h}
        previews.append(sheet)
        print(kind, n, 'frames', w, 'x', h)
    with open(os.path.join(OUT, 'ink.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    if '--preview' in sys.argv:
        p = sys.argv[sys.argv.index('--preview') + 1]
        W = 2400
        rows = []
        for s in previews:
            im = Image.fromarray(((1 - s) * 235 + 20).astype(np.uint8), 'L')
            rows.append(im.resize((W, int(im.height * W / im.width))))
        P = Image.new('L', (W, sum(r.height + 8 for r in rows)), 128)
        y = 0
        for r in rows:
            P.paste(r, (0, y))
            y += r.height + 8
        P.save(p, quality=85)
        print('preview', p)


if __name__ == '__main__':
    main()
