# Eternal Wars (ACTORS): a held weapon as a painted 3D mesh, straight from the approved design sheet (no generation step, so the
# weapon IS the drawing: its own ink line, its own paint). The weapon's flat drawing is cut out of the sheet (flood fill of the paper
# from the border, stopped by the ink contour), then "inflated" into a closed volume: every pixel gets a thickness from its distance to
# the contour (round where the drawing is a shaft, a grip or a mace head; thin where it is a steel blade), front and back share the
# contour. UVs are the sheet crop itself, so both faces carry the painted design.
#   python weapon_mesh.py <weapons.json> <id> <assets-source/eternal-wars dir> <out dir>   -> <out>/<id>.obj, <id>.png, <id>.json
# Coordinates written in Blender axes (z up) so bl_weapon.py exports them unchanged; the glTF export turns them into three's socket
# space: the grip at the origin, the weapon along +z (toward the tip), its flat side across x, its thickness along y (a shield: the face
# toward +z, the drawing's up along +y).
import json, sys, os
import numpy as np
from PIL import Image
from scipy import ndimage

cfg_path, wid, src_dir, out_dir = sys.argv[1:5]
cfg = json.load(open(cfg_path))["weapons"][wid]
os.makedirs(out_dir, exist_ok=True)
im = Image.open(os.path.join(src_dir, cfg["sheet"])).convert("RGB").crop(tuple(cfg["box"]))
if cfg.get("patch"):  # a hand drawn over the weapon: rebuild those rows from the rows below (inside x), paper outside
    pt = cfg["patch"]; arr = np.asarray(im).copy()
    (y0, y1), ys, (xa, xb) = pt["rows"], pt["from"], pt["x"]
    paper = np.median(np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]]), axis=0).astype(arr.dtype)
    arr[y0:y1] = paper
    arr[y0:y1, xa:xb] = arr[ys:ys + (y1 - y0), xa:xb]
    im = Image.fromarray(arr)
scale_up = cfg.get("upscale", 1)
if scale_up != 1:
    im = im.resize((round(im.width * scale_up), round(im.height * scale_up)), Image.LANCZOS)
rgb = np.asarray(im).astype(np.float32) / 255.0
if "axis" in cfg: cfg["axis"] = [[c * scale_up for c in p] for p in cfg["axis"]]
cfg["cut"] = [[c * scale_up for c in b] for b in cfg.get("cut", [])]
H, W = rgb.shape[:2]

# ---- 1. the cut-out: paper = close to the border's colour, reached from the border without crossing ink
border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
paper = np.median(border, axis=0)
dist_paper = np.linalg.norm(rgb - paper, axis=2)
tol = cfg.get("tol", 0.12)
like = dist_paper < tol
lab, _ = ndimage.label(like)
edge_labels = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
bg = np.isin(lab, edge_labels[edge_labels > 0])
# the drawn ground shadow under a sheet item is grey-brown and soft: drop small grey bits touching the background too
fg = ~bg
fg = ndimage.binary_opening(fg, iterations=cfg.get("open", 1))  # thin sketch strokes (a drawn ground shadow) go
fg = ndimage.binary_fill_holes(fg)
fg = ndimage.gaussian_filter(fg.astype(np.float32), 1.5 * scale_up) > 0.5  # a clean contour (the paper's tooth made it ragged)
lab, n = ndimage.label(fg)
if n > 1:  # keep the weapon (the big pieces: a blade can hang on its collar by a thin line), drop specks
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    fg = np.isin(lab, 1 + np.nonzero(sizes >= max(sizes.max() * cfg.get("keepFrac", 0.05), 50))[0])
for (x0, y0, x1, y1) in cfg.get("cut", []):  # boxes to remove (a neighbour's edge in the crop)
    fg[y0:y1, x0:x1] = False

if cfg.get("disc"):  # a round shield: the true circle (the drawn ground shadow touches its rim)
    ys, xs = np.nonzero(fg)
    top = ys.min(); left = xs.min(); right = xs.max()
    r = (right - left) / 2; cx_, cy_ = (left + right) / 2, top + (right - left) / 2
    yy, xx = np.mgrid[0:H, 0:W]
    fg = (xx - cx_) ** 2 + (yy - cy_) ** 2 <= r * r

# ---- 2. thickness: round (a circle across the local width) or flat (steel); px
d = ndimage.distance_transform_edt(fg)
R = ndimage.maximum_filter(d, size=int(cfg.get("window", 2 * max(3, d.max())) ) | 1)
R = np.maximum(R, d)
hsv = np.asarray(im.convert("HSV")).astype(np.float32) / 255.0
steel = (hsv[..., 1] < cfg.get("steelSat", 0.22)) & (hsv[..., 2] > 0.45)
steel = ndimage.binary_opening(steel & fg, iterations=2)
k = np.where(steel, cfg.get("flat", 0.14), cfg.get("round", 1.0)).astype(np.float32)
k = ndimage.gaussian_filter(k, 2.0)
z = k * np.sqrt(np.maximum(0.0, d * (2 * R - d)))
back = cfg.get("back", 1.0)

# ---- 3. the frame: origin at the grip, +z toward the tip, metres per px
if cfg.get("disc"):
    ys, xs = np.nonzero(fg)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    diam_px = max(xs.max() - xs.min(), ys.max() - ys.min())
    mpp = cfg["length"] / diam_px
    def to_socket(x, y, zz):  # three: x right, y up, z out of the face
        return (x - cx) * mpp, (cy - y) * mpp, zz * mpp
    tip = (0.0, 0.0, 0.0)
else:
    (ax0, ay0), (ax1, ay1) = [np.array(p, float) for p in cfg["axis"]]
    u = np.array([ax1 - ax0, ay1 - ay0]); u /= np.linalg.norm(u)
    pv = np.array([-u[1], u[0]])
    ys, xs = np.nonzero(fg)
    t = (xs - ax0) * u[0] + (ys - ay0) * u[1]
    t0, t1 = t.min(), t.max()
    mpp = cfg["length"] / (t1 - t0)
    g = t0 + cfg["grip"] * (t1 - t0)
    gx, gy = ax0 + u[0] * g, ay0 + u[1] * g
    def to_socket(x, y, zz):  # three: z along the weapon, x across its flat side, y its thickness
        dx, dy = x - gx, y - gy
        return (dx * pv[0] + dy * pv[1]) * mpp, zz * mpp, (dx * u[0] + dy * u[1]) * mpp
    tip = (0.0, 0.0, float((t1 - g) * mpp))
    butt = (0.0, 0.0, float((t0 - g) * mpp))

# ---- 4. the mesh: a grid over the cut-out, front and back sharing the contour vertices
step = cfg.get("step", max(2, int(round(max(W, H) / 150))))
gx_n, gy_n = W // step + 1, H // step + 1
idx_front = -np.ones((gy_n, gx_n), int)
idx_back = -np.ones((gy_n, gx_n), int)
inside = np.zeros((gy_n, gx_n), bool)
for j in range(gy_n):
    for i in range(gx_n):
        x, y = min(i * step, W - 1), min(j * step, H - 1)
        inside[j, i] = fg[y, x]
# contour vertices: inside, with an outside 8-neighbour
pad = np.pad(inside, 1)
nb_out = np.zeros_like(inside)
for dj in (-1, 0, 1):
    for di in (-1, 0, 1):
        nb_out |= ~pad[1 + dj:1 + dj + gy_n, 1 + di:1 + di + gx_n]
contour = inside & nb_out
verts, uvs = [], []
def add(x, y, zz):
    sx, sy, sz = to_socket(x, y, zz)
    verts.append((sx, -sz, sy))  # three (x, y, z) -> Blender (x, -z, y)
    uvs.append((x / (W - 1), 1 - y / (H - 1)))
    return len(verts) - 1
for j in range(gy_n):
    for i in range(gx_n):
        if not inside[j, i]: continue
        x, y = min(i * step, W - 1), min(j * step, H - 1)
        zz = 0.0 if contour[j, i] else float(z[y, x])
        idx_front[j, i] = add(x, y, zz)
        idx_back[j, i] = idx_front[j, i] if contour[j, i] else add(x, y, -zz * back)
faces = []
def tri(a, b, c, f, bk):
    if min(f[a], f[b], f[c]) < 0: return
    faces.append((f[a], f[b], f[c])); faces.append((bk[a], bk[c], bk[b]))
for j in range(gy_n - 1):
    for i in range(gx_n - 1):
        a, b, c, e = (j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)
        f = {p: idx_front[p] for p in (a, b, c, e)}; bk = {p: idx_back[p] for p in (a, b, c, e)}
        n_in = sum(f[p] >= 0 for p in (a, b, c, e))
        if n_in == 4:
            tri(a, c, b, f, bk); tri(a, e, c, f, bk)
        elif n_in == 3:
            q = [p for p in (a, b, c, e) if f[p] >= 0]
            tri(q[0], q[2], q[1], f, bk)
# the winding above depends on the image axes: make the front faces (even indices) face the inflation side, flip all if not
V = np.array(verts)
side = np.array([0.0, -1.0, 0.0]) if cfg.get("disc") else np.array([0.0, 0.0, 1.0])  # three +z = Blender -Y, three +y = Blender +Z
votes = 0.0
for fc in faces[0:min(len(faces), 6000):2]:
    a_, b_, c_ = V[list(fc)]
    votes += np.sign(np.dot(np.cross(b_ - a_, c_ - a_), side))
if votes < 0:
    faces = [(a_, c_, b_) for (a_, b_, c_) in faces]

# ---- 5. the texture: the crop with its paint bled outward over the paper (no beige fringe at the contour)
_, (iy, ix) = ndimage.distance_transform_edt(~fg, return_indices=True)
bled = np.asarray(im)[iy, ix]
tw = (W + 3) // 4 * 4; th = (H + 3) // 4 * 4
tex = Image.fromarray(bled).resize((tw, th), Image.LANCZOS)
tex.save(os.path.join(out_dir, f"{wid}.png"))
with open(os.path.join(out_dir, f"{wid}.obj"), "w") as fh:
    fh.write(f"mtllib {wid}.mtl\nusemtl {wid}\n")
    for v in verts: fh.write("v %.5f %.5f %.5f\n" % v)
    for t in uvs: fh.write("vt %.5f %.5f\n" % t)
    for a, b, c in faces: fh.write(f"f {a + 1}/{a + 1} {b + 1}/{b + 1} {c + 1}/{c + 1}\n")
with open(os.path.join(out_dir, f"{wid}.mtl"), "w") as fh:
    fh.write(f"newmtl {wid}\nKd 1 1 1\nmap_Kd {wid}.png\n")
meta = {"id": wid, "tip": tip, "verts": len(verts), "faces": len(faces), "mpp": mpp, "size_px": [W, H]}
if not cfg.get("disc"): meta["butt"] = butt
Image.fromarray((fg * 255).astype(np.uint8)).save(os.path.join(out_dir, f"{wid}-mask.png"))
json.dump(meta, open(os.path.join(out_dir, f"{wid}.json"), "w"))
print("WEAPON", json.dumps(meta))
