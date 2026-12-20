"""UI textures for Eternal Wars (UI agent): python src/games/eternal-wars/ui/tools/make-ui-art.py (from the repo root).
Writes public/art/eternal-wars/ui/:
  grain.webp      256x256 tileable paper / cloth grain: dark speckles + faint woven fibres on transparent (layered over lacquer panels)
  leaf.webp       512x128 tileable palm-leaf texture for Chitragupta's ledger (warm tan with fibre streaks)
  medal-prince.webp  256x256 head crop of the prince's portrait for the HUD medallion
Deterministic (fixed seeds); numpy + Pillow only."""
import os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'public', 'art', 'eternal-wars', 'ui')
os.makedirs(OUT, exist_ok=True)


def tile_noise(rng, size, cell):
    """Tileable value noise: random lattice, bicubic-ish upsample with wrap."""
    n = size // cell
    g = rng.random((n, n))
    x = np.arange(size) / cell
    i0 = np.floor(x).astype(int) % n
    i1 = (i0 + 1) % n
    t = x - np.floor(x)
    t = t * t * (3 - 2 * t)
    a = g[i0][:, i0] * (1 - t)[None, :] + g[i0][:, i1] * t[None, :]
    b = g[i1][:, i0] * (1 - t)[None, :] + g[i1][:, i1] * t[None, :]
    return a * (1 - t)[:, None] + b * t[:, None]


def grain():
    rng = np.random.default_rng(7)
    S = 256
    fine = rng.random((S, S))
    fine = (fine + np.roll(fine, 1, 0) + np.roll(fine, 1, 1) + np.roll(np.roll(fine, 1, 0), 1, 1)) / 4  # a soft 2x2 box blur, wrapping
    mottle = 0.6 * tile_noise(rng, S, 32) + 0.4 * tile_noise(rng, S, 128)
    fib_h = tile_noise(rng, S, 1)[:, :1].repeat(S, 1)
    fib_v = tile_noise(rng, S, 1)[:1, :].repeat(S, 0)
    weave = 0.5 * fib_h + 0.5 * fib_v
    dark = np.clip(0.5 - fine, 0, 1) * 0.36 + np.clip(0.5 - mottle, 0, 1) * 0.32 + np.clip(0.42 - weave, 0, 1) * 0.34
    light = np.clip(fine - 0.74, 0, 1) * 0.22 + np.clip(mottle - 0.64, 0, 1) * 0.12
    alpha = np.clip(dark + light, 0, 0.42)
    lum = np.where(light > dark, 255, 0)
    img = np.zeros((S, S, 4), np.uint8)
    img[..., 0] = lum
    img[..., 1] = lum
    img[..., 2] = lum
    img[..., 3] = (alpha * 255).astype(np.uint8)
    Image.fromarray(img, 'RGBA').save(os.path.join(OUT, 'grain.webp'), 'WEBP', quality=80, method=6)


def leaf():
    rng = np.random.default_rng(11)
    W, H = 512, 128
    streak = tile_noise(rng, 512, 2)[:H, :1].repeat(W, 1)
    long = tile_noise(rng, 512, 64)[:H, :W]
    fine = tile_noise(rng, 512, 4)[:H, :W]
    v = 0.55 * streak + 0.3 * long + 0.15 * fine
    base = np.array([196, 160, 106], float)
    dark = np.array([142, 104, 60], float)
    col = base[None, None, :] * v[..., None] + dark[None, None, :] * (1 - v[..., None])
    img = np.clip(col, 0, 255).astype(np.uint8)
    Image.fromarray(img, 'RGB').save(os.path.join(OUT, 'leaf.webp'), 'WEBP', quality=80, method=6)


def medal():
    src = os.path.join(ROOT, 'public', 'art', 'eternal-wars', 'portraits', 'prince.webp')
    im = Image.open(src).convert('RGBA')
    cx, cy, r = 318, 158, 132
    crop = im.crop((cx - r, cy - r, cx + r, cy + r)).resize((256, 256), Image.LANCZOS)
    crop.save(os.path.join(OUT, 'medal-prince.webp'), 'WEBP', quality=86, method=6)


if __name__ == '__main__':
    grain()
    leaf()
    medal()
    print('wrote', sorted(os.listdir(OUT)))
