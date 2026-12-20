"""Find each gate's painted emblem ring in the room plates (the round frame the reward icon sits in), for render/arena/emblems.gen.js.

The painters placed the ring differently per room (on the lintel, or high on the tower), so it is measured, not assumed: along each gate's
axis (projected into the plate with the plate camera) an elliptical template (the image of a circle on the gate's front plane) is scored
by how strongly the painting's edges run along it all the way round (a low percentile of |gradient . normal|, so a full ring beats a
partial curve). Usage:
    python scripts/ew/emblems.py <probe.jsonl from emblem-probe.mjs> <out .gen.js> [debug sheet .jpg]
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

PLATES = 'public/art/eternal-wars/plates'
Z_FRONT = 0.8  # m in front of the gate's plane: where the icon is drawn (the search uses the same plane, so it lands on the painting)
SCALE = 0.5  # work on a half-size image


def project(M, p, W, H):
    c = M @ np.array([p[0], p[1], p[2], 1.0])
    ndc = c[:3] / c[3]
    return np.array([(ndc[0] * 0.5 + 0.5) * W, (1 - (ndc[1] * 0.5 + 0.5)) * H])


def find(gray_gx, gray_gy, M, W, H, gate, y0, y1, r0, r1):
    x0, z0, h = gate['x'], gate['z'] + Z_FRONT, gate['h']
    base = project(M, (x0, 0, z0), W, H)
    ax = project(M, (x0 + 1, 0, z0), W, H) - base  # px per metre along world x
    ay = project(M, (x0, 1, z0), W, H) - base  # px per metre along world y
    th = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    cs, sn = np.cos(th), np.sin(th)
    dxs = np.arange(-0.9, 0.901, 0.05)
    ys = np.arange(h + y0, h + y1, 0.03)
    rs = np.arange(r0, r1, 0.02)
    D, Y, R = np.meshgrid(dxs, ys, rs, indexing='ij')
    D, Y, R = D.ravel(), Y.ravel(), R.ravel()
    cx = base[0] + D * ax[0] + Y * ay[0]
    cy = base[1] + D * ax[1] + Y * ay[1]
    # sample points and normals of each ellipse
    ox = R[:, None] * (cs[None, :] * ax[0] + sn[None, :] * ay[0])
    oy = R[:, None] * (cs[None, :] * ax[1] + sn[None, :] * ay[1])
    tx = R[:, None] * (-sn[None, :] * ax[0] + cs[None, :] * ay[0])
    ty = R[:, None] * (-sn[None, :] * ax[1] + cs[None, :] * ay[1])
    tl = np.hypot(tx, ty) + 1e-6
    nx, ny = ty / tl, -tx / tl
    px = cx[:, None] + ox
    py = cy[:, None] + oy
    coords = np.stack([py.ravel(), px.ravel()])
    gx = ndimage.map_coordinates(gray_gx, coords, order=1, mode='constant').reshape(px.shape)
    gy = ndimage.map_coordinates(gray_gy, coords, order=1, mode='constant').reshape(px.shape)
    s = np.abs(gx * nx + gy * ny)
    score = np.percentile(s, 35, axis=1)
    # a gentle preference for the bigger frame when two rings nest (the outer rim is the frame)
    score = score * (1 + 0.08 * (R - 0.3))
    best = int(np.argmax(score))
    return {
        'dx': round(float(D[best]), 3), 'y': round(float(Y[best]), 3), 'r': round(float(R[best]), 3), 'score': float(score[best]),
        'median': float(np.median(score)), 'cx': float(cx[best]), 'cy': float(cy[best]), 'ax': ax.tolist(), 'ay': ay.tolist(),
    }


def main():
    probe, out = sys.argv[1], sys.argv[2]
    sheet_path = sys.argv[3] if len(sys.argv) > 3 else None
    found = {}
    crops = []
    for line in open(probe, encoding='utf-8'):
        line = line.strip()
        if not line or line == 'null':
            continue
        d = json.loads(line)
        if not d['gates']:
            continue
        img = Image.open(f"{PLATES}/{d['id']}.webp").convert('RGB')
        W, H = int(img.width * SCALE), int(img.height * SCALE)
        img = img.resize((W, H), Image.LANCZOS)
        g = np.asarray(img.convert('L'), dtype=np.float32) / 255.0
        g = ndimage.gaussian_filter(g, 1.2)
        gx, gy = ndimage.sobel(g, axis=1), ndimage.sobel(g, axis=0)
        M = np.array(d['matrix'], dtype=np.float64).reshape(4, 4).T
        per = {}
        for gate in d['gates']:
            # the big frame high on the tower (empty in the painting: the icon belongs there) or, failing that, the lintel's medallion
            tower = find(gx, gy, M, W, H, gate, 1.0, 3.4, 0.42, 1.1)
            lintel = find(gx, gy, M, W, H, gate, 0.1, 1.0, 0.28, 0.7)
            f = tower if tower['score'] > max(0.3, 0.8 * lintel['score']) else lintel
            per[gate['exitId']] = [f['y'], f['r'], f['dx']]
            print(d['id'], gate['exitId'], f"tower y={tower['y']} r={tower['r']} dx={tower['dx']} s={tower['score']:.3f} | lintel y={lintel['y']} r={lintel['r']} dx={lintel['dx']} s={lintel['score']:.3f} -> {'tower' if f is tower else 'lintel'}")
            if sheet_path:
                c = img.copy()
                dr = ImageDraw.Draw(c)
                th = np.linspace(0, 2 * np.pi, 60)
                ax, ay = np.array(f['ax']), np.array(f['ay'])
                pts = [(f['cx'] + f['r'] * (np.cos(t) * ax[0] + np.sin(t) * ay[0]), f['cy'] + f['r'] * (np.cos(t) * ax[1] + np.sin(t) * ay[1])) for t in th]
                dr.line(pts + [pts[0]], fill=(0, 255, 120), width=3)
                half = 230
                box = (int(f['cx'] - half), int(f['cy'] - half), int(f['cx'] + half), int(f['cy'] + half))
                cc = c.crop(box).resize((300, 300))
                ImageDraw.Draw(cc).text((4, 4), f"{d['id']} {gate['exitId']} y{f['y']} r{f['r']}", fill=(255, 255, 0))
                crops.append(cc)
        found[d['id']] = per
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('// GENERATED by scripts/ew/emblems.py from the painted plates: do not edit. Each painted room\'s gates and where its painters put\n')
        fh.write('// the round emblem frame: plate id -> exit id -> [y (m, centre), r (m), dx (m along x)] on the plane 0.8 m in front of the gate.\n')
        fh.write('export const EMBLEMS = Object.freeze(' + json.dumps(found, indent=2) + ');\n')
    if sheet_path and crops:
        cols = 6
        rows = (len(crops) + cols - 1) // cols
        sheet = Image.new('RGB', (300 * cols, 300 * rows))
        for i, cc in enumerate(crops):
            sheet.paste(cc, ((i % cols) * 300, (i // cols) * 300))
        sheet.save(sheet_path, quality=85)


if __name__ == '__main__':
    main()
