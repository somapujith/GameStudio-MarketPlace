# The hand-painted texture pass without an image model (when Codex is not available): turn bl_views.py's flat-albedo renders into
# cel-painted views with ink line art; paint_project.py then projects them back exactly like a Codex repaint.
#   python paint_procedural.py <views dir> [--colors 16] [--line 2] [--keep 0.25] [--force]
# 1. One palette for the whole character (k-means in Lab over the model's own texture), so every view simplifies to the same flat
#    colours; a little of the original modulation stays (keep) so the paint does not go plastic.
# 2. Ink: where clearly different flat colours meet (after a majority filter drops the specks), where the surface jumps in depth (an
#    arm over the chest, a fold over a fold) and where it creases (the visible points' normals turn sharply); a dark of the local
#    colour, anti-aliased, ~2 px at the render's 1024 x 1536.
# Writes painted-<view>.png for every view-<view>.png without one (--force: all).
import argparse, os, json
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.cluster.vq import kmeans2

ap = argparse.ArgumentParser()
ap.add_argument("dir")
ap.add_argument("--colors", type=int, default=16)
ap.add_argument("--line", type=float, default=2.0)
ap.add_argument("--keep", type=float, default=0.25)
ap.add_argument("--force", action="store_true")
a = ap.parse_args()
D = a.dir

def to_lab(rgb):
    l = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], np.float32)
    xyz = l @ M.T / np.array([0.9505, 1.0, 1.089], np.float32)
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

tex = np.asarray(Image.open(os.path.join(D, "tex-orig.png")).convert("RGB")).astype(np.float32) / 255
P = np.load(os.path.join(D, "tex-pos.npy"))[::-1]
valid = P[..., 3] > 0.5
if valid.shape != tex.shape[:2]:
    valid = np.asarray(Image.fromarray(valid.astype(np.uint8) * 255).resize(tex.shape[1::-1])) > 127
samp = tex[valid]
rng = np.random.default_rng(7)
samp = samp[rng.choice(len(samp), min(60000, len(samp)), replace=False)]
cent_lab, idx = kmeans2(to_lab(samp), a.colors, minit="++", seed=7, iter=30)
pal = np.array([np.median(samp[idx == k], axis=0) if np.any(idx == k) else np.zeros(3) for k in range(a.colors)], np.float32)
lum = pal @ np.array([0.2126, 0.7152, 0.0722], np.float32)
pal = np.clip(lum[:, None] + (pal - lum[:, None]) * 1.15, 0, 1)  # a cleaner, slightly richer flat colour per cluster
print("PALETTE", a.colors, ["#%02x%02x%02x" % tuple((p * 255).astype(int)) for p in pal])

cams = json.load(open(os.path.join(D, "cams.json")))
for name in cams["views"]:
    out = os.path.join(D, f"painted-{name}.png")
    if os.path.exists(out) and not a.force: continue
    img = np.asarray(Image.open(os.path.join(D, f"view-{name}.png")).convert("RGB")).astype(np.float32) / 255
    vp = np.load(os.path.join(D, f"view-{name}-pos.npy"))
    cov = vp[..., 3] > 0.5
    h, w = cov.shape
    lab = to_lab(img)
    best = np.zeros((h, w), np.int32); bd = np.full((h, w), np.inf, np.float32)
    for k in range(a.colors):
        d = ((lab - cent_lab[k]) ** 2).sum(-1)
        m = d < bd; bd[m] = d[m]; best[m] = k
    counts = np.stack([ndimage.uniform_filter((best == k).astype(np.float32), 5) for k in range(a.colors)], 0)
    lab_img = counts.argmax(0)
    flat = pal[lab_img]
    soft = np.stack([ndimage.gaussian_filter(img[..., c], 1.2) for c in range(3)], -1)
    col = flat * (1 - a.keep) + soft * a.keep
    # ink 1: borders between clearly different flat colours
    cl = cent_lab[lab_img]
    dl = np.zeros((h, w), np.float32)
    dl[:, 1:] = np.maximum(dl[:, 1:], np.linalg.norm(cl[:, 1:] - cl[:, :-1], axis=-1))
    dl[1:, :] = np.maximum(dl[1:, :], np.linalg.norm(cl[1:, :] - cl[:-1, :], axis=-1))
    e_col = dl > 22
    # ink 2: depth jumps; ink 3: creases (normals of the visible points)
    pos = vp[..., :3]
    pix = cams["height"] * 1.12 / h
    jump = np.zeros((h, w), np.float32)
    jump[:, 1:] = np.maximum(jump[:, 1:], np.linalg.norm(pos[:, 1:] - pos[:, :-1], axis=-1))
    jump[1:, :] = np.maximum(jump[1:, :], np.linalg.norm(pos[1:, :] - pos[:-1, :], axis=-1))
    e_depth = (jump > pix * 14) & cov
    gy, gx = np.gradient(pos, axis=(0, 1))
    nrm = np.cross(gx, gy)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True) + 1e-9
    nb = np.zeros((h, w), np.float32)
    nb[:, 1:] = np.maximum(nb[:, 1:], 1 - (nrm[:, 1:] * nrm[:, :-1]).sum(-1))
    nb[1:, :] = np.maximum(nb[1:, :], 1 - (nrm[1:, :] * nrm[:-1, :]).sum(-1))
    e_crease = (ndimage.median_filter(nb, 3) > 0.35) & cov
    sil = cov & ~ndimage.binary_erosion(cov, iterations=1)
    ink = e_col | e_depth | e_crease | sil
    ink = ndimage.binary_opening(ink, structure=np.ones((1, 2))) | ndimage.binary_opening(ink, structure=np.ones((2, 1)))
    if a.line > 1.5: ink = ndimage.binary_dilation(ink, iterations=int(round(a.line / 2)))
    ink = np.clip(ndimage.gaussian_filter(ink.astype(np.float32), 0.6) * 1.4, 0, 1) * cov
    dark = col * 0.18 + np.array([0.06, 0.03, 0.06], np.float32)
    col = col * (1 - ink[..., None] * 0.92) + dark * (ink[..., None] * 0.92)
    col = np.where(cov[..., None], col, np.array([0.78, 0.78, 0.78], np.float32))
    Image.fromarray((np.clip(col, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out)
    print("PAINTED-VIEW", name, "ink", round(float(ink[cov].mean()), 3))
