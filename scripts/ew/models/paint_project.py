# The hand-painted texture pass, step 3 of 3: project the repainted views (Codex, line-and-paint, painted-<view>.png) back onto the
# model's own UV texture. Inputs come from bl_views.py (every texel's position and normal, every view's camera and visible points).
#   python paint_project.py <views dir> <out.png> [--keep 0.0..1] [--views front,back,...]
# Per texel: for every view that SEES it (the view's visible point at the texel's pixel is the texel itself), a weight that grows with
# how squarely the view faces the surface (cos^3) and falls near the view's silhouette (a repaint never lands exactly on the edge);
# the weighted mean of the views' painted colours. Texels no view sees keep the original colour (graded toward the paint). Each painted
# view is first registered to its render (the figure's box) and its colours balanced to the front view, so the views agree.
import json, sys, os, argparse
import numpy as np
from PIL import Image
from scipy import ndimage

ap = argparse.ArgumentParser()
ap.add_argument("dir"); ap.add_argument("out")
ap.add_argument("--keep", type=float, default=0.0, help="how much of the original colour stays under the paint")
ap.add_argument("--views", default=None)
ap.add_argument("--eps", type=float, default=0.014, help="visibility tolerance, metres")
ap.add_argument("--edge", type=float, default=10.0, help="px from the silhouette over which a view fades in")
a = ap.parse_args()
D = a.dir
cams = json.load(open(os.path.join(D, "cams.json")))
S = cams["tex"]
P = np.load(os.path.join(D, "tex-pos.npy"))[::-1]  # Blender's rows start at the bottom: flip to the PNG's top-first rows
N = np.load(os.path.join(D, "tex-nrm.npy"))[::-1]
valid = P[..., 3] > 0.5
orig = np.asarray(Image.open(os.path.join(D, "tex-orig.png")).convert("RGB").resize((S, S), Image.LANCZOS)).astype(np.float32) / 255
pts = P[valid][:, :3]
nrm = N[valid][:, :3]
nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-8
acc = np.zeros((len(pts), 3), np.float32)
wsum = np.zeros(len(pts), np.float32)
GREY = np.array([0.78, 0.78, 0.78], np.float32)

def fg_mask(img):
    border = np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])
    bgc = np.median(border, axis=0)  # the repaint's own grey (it is never exactly the render's)
    d = np.abs(img - bgc).max(axis=2)
    m = d > 0.06
    m = ndimage.binary_opening(m, iterations=2)
    lab, n = ndimage.label(m)
    if n > 1:
        sizes = ndimage.sum(m, lab, range(1, n + 1)); m = lab == (1 + int(np.argmax(sizes)))
    return ndimage.binary_fill_holes(m)

def bbox(m):
    ys, xs = np.nonzero(m)
    return xs.min(), ys.min(), xs.max(), ys.max()

names = a.views.split(",") if a.views else [n for n in cams["views"] if os.path.exists(os.path.join(D, f"painted-{n}.png"))]
ref_mean = None
report = {}
for name in sorted(names, key=lambda n: 0 if n == "front" else 1):
    c = cams["views"][name]
    w, h = c["w"], c["h"]
    vp = np.load(os.path.join(D, f"view-{name}-pos.npy"))  # top row first
    rmask = vp[..., 3] > 0.5
    painted = np.asarray(Image.open(os.path.join(D, f"painted-{name}.png")).convert("RGB").resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    pmask = fg_mask(painted)
    # register: the painted figure's box onto the render's box (scale + offset per axis)
    rx0, ry0, rx1, ry1 = bbox(rmask); px0, py0, px1, py1 = bbox(pmask)
    sx = (px1 - px0) / max(1, rx1 - rx0); sy = (py1 - py0) / max(1, ry1 - ry0)
    # sample painted at render pixel (x, y): painted x = px0 + (x - rx0) * sx
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mx = px0 + (xx - rx0) * sx; my = py0 + (yy - ry0) * sy
    reg = np.stack([ndimage.map_coordinates(painted[..., k], [my, mx], order=1, mode="nearest") for k in range(3)], -1)
    # colour balance to the front view (a partial per-channel gain inside the figure)
    m_in = rmask & (ndimage.map_coordinates(pmask.astype(np.float32), [my, mx], order=0, mode="constant") > 0.5)
    mean = reg[m_in].mean(axis=0)
    if ref_mean is None: ref_mean = mean
    gain = 1 + 0.7 * (ref_mean / np.maximum(mean, 1e-3) - 1)
    reg = np.clip(reg * gain, 0, 1)
    # the fade-in from the silhouette (the repaint's edge is the least trustworthy part)
    edge = ndimage.distance_transform_edt(rmask)
    edge_w = np.clip(edge / a.edge, 0, 1)
    # project the texels into this view
    M = np.array(c["matrix"], np.float64); Mi = np.linalg.inv(M)
    pc = (Mi[:3, :3] @ pts.T).T + Mi[:3, 3]
    span_y = c["ortho"] if h >= w else c["ortho"] * h / w
    span_x = span_y * w / h
    fx = (pc[:, 0] / span_x + 0.5) * w
    fy = (0.5 - pc[:, 1] / span_y) * h
    ix = np.clip(np.round(fx).astype(int), 0, w - 1); iy = np.clip(np.round(fy).astype(int), 0, h - 1)
    seen = vp[iy, ix]
    vis = (seen[:, 3] > 0.5) & (np.linalg.norm(seen[:, :3] - pts, axis=1) < a.eps)
    vdir = -np.array(c["dir"], np.float32)  # toward the camera
    face = np.clip(nrm @ vdir, 0, 1)
    wv = vis * face ** 3 * edge_w[iy, ix]
    col = np.stack([ndimage.map_coordinates(reg[..., k], [fy, fx], order=1, mode="nearest") for k in range(3)], -1)
    acc += col * wv[:, None]; wsum += wv
    report[name] = {"visible": float(vis.mean()), "scale": [round(sx, 3), round(sy, 3)], "gain": [round(float(g), 3) for g in gain]}

painted_col = acc / np.maximum(wsum, 1e-6)[:, None]
cover = np.clip((wsum - 0.01) / 0.12, 0, 1)
o = orig[valid]
# where no view saw a texel: the original, nudged toward the paint's palette (a gain matching the painted texels' mean)
seen_mask = wsum > 0.05
if seen_mask.any():
    g2 = painted_col[seen_mask].mean(axis=0) / np.maximum(o[seen_mask].mean(axis=0), 1e-3)
    o_graded = np.clip(o * (1 + 0.8 * (g2 - 1)), 0, 1)
else:
    o_graded = o
res = o_graded * (1 - cover[:, None]) + painted_col * cover[:, None]
res = res * (1 - a.keep) + o * a.keep
tex = np.zeros((S, S, 3), np.float32)
tex[valid] = res
# bleed into the gutters (no seams at the mip levels)
_, (iy2, ix2) = ndimage.distance_transform_edt(~valid, return_indices=True)
tex = tex[iy2, ix2]
Image.fromarray((np.clip(tex, 0, 1) * 255 + 0.5).astype(np.uint8)).save(a.out)
cov = float((wsum > 0.05).mean())
print("PAINTED", a.out, "texels", int(valid.sum()), "covered", round(cov, 3), json.dumps(report))
