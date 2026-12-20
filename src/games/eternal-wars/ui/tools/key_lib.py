"""Shared helpers for keying the painted UI sheets (white background) into alpha pieces. Used by cut-painted-ui.py."""
import numpy as np
from PIL import Image
from scipy import ndimage as ndi


def load(path):
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float32)


def key_white(rgb, t_bg=30.0, big_hole=600, band=3):
    """Key a white background out of painted art.
    Background = near-white pixels connected to the sheet edge, plus enclosed near-white holes larger than `big_hole` px (the empty
    insides of frames). Small pale specks inside the art (highlights) stay. Edge pixels within `band` px of the background get a soft
    alpha from their distance to white and are un-mixed from the white matte (so no white fringe survives on dark backdrops)."""
    d = 255.0 - rgb.min(axis=2)  # 0 = white, 255 = has a fully dark channel
    near = d < t_bg
    lab, n = ndi.label(near)
    if n:
        sizes = ndi.sum(near, lab, index=np.arange(1, n + 1))
        edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
        keep = np.zeros(n + 1, bool)
        for i in range(1, n + 1):
            if i in edge or sizes[i - 1] > big_hole:
                keep[i] = True
        bg = keep[lab]
    else:
        bg = np.zeros(d.shape, bool)
    near_bg = ndi.binary_dilation(bg, iterations=band) & ~bg
    a = np.ones(d.shape, np.float32)
    a[bg] = 0.0
    soft = np.clip((d - 6.0) / 200.0, 0.0, 1.0)
    a[near_bg] = soft[near_bg]
    a[a < 0.03] = 0.0
    # un-mix the white matte: obs = a*C + (1-a)*255  ->  C = (obs - (1-a)*255) / a
    out = rgb.copy()
    m = a > 0
    out[m] = (rgb[m] - (1.0 - a[m, None]) * 255.0) / a[m, None]
    out = np.clip(out, 0, 255)
    return np.dstack([out, a * 255.0]).astype(np.uint8)


def pieces(rgba, merge=6, min_area=200):
    """Bounding boxes (x0, y0, x1, y1) of the separate pieces on a keyed sheet, merging parts closer than `merge` px."""
    solid = rgba[..., 3] > 8
    grown = ndi.binary_dilation(solid, iterations=merge) if merge else solid
    lab, n = ndi.label(grown)
    out = []
    for i, sl in enumerate(ndi.find_objects(lab), start=1):
        if sl is None:
            continue
        ys, xs = sl
        sub = solid[sl] & (lab[sl] == i)
        if int(sub.sum()) < min_area:
            continue
        yy, xx = np.nonzero(sub)
        out.append((xs.start + int(xx.min()), ys.start + int(yy.min()), xs.start + int(xx.max()) + 1, ys.start + int(yy.max()) + 1))
    return out


def crop(rgba, box, pad=2):
    x0, y0, x1, y1 = box
    H, W = rgba.shape[:2]
    return rgba[max(0, y0 - pad):min(H, y1 + pad), max(0, x0 - pad):min(W, x1 + pad)]


def resize(rgba, size):
    """Resize RGBA without halos: resample premultiplied colour, then un-premultiply (Pillow's 'RGBa' mode is premultiplied)."""
    im = Image.fromarray(np.ascontiguousarray(rgba), 'RGBA').convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')
    return np.asarray(im)


def scale(rgba, f):
    h, w = rgba.shape[:2]
    return resize(rgba, (max(1, round(w * f)), max(1, round(h * f))))


def save_webp(rgba, path, quality=90):
    Image.fromarray(np.ascontiguousarray(rgba), 'RGBA').save(path, 'WEBP', quality=quality, alpha_quality=100, method=6)
