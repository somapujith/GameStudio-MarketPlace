"""Offline recolouring of Rocketbox textures: skin -> warm South Asian browns, hair -> black / grey-black, a cloth -> another
colour (e.g. the khaki auto-driver shirt). Works in CIE Lab so the texture's own shading detail is kept:

    L' = Lt + (L - Lr) * kL      a' = at + (a - ar) * kc      b' = bt + (b - br) * kc

where (Lr, ar, br) is the median colour of reference patches picked on the texture (catalog: UV points, 0..1 from the image's
top-left) and (Lt, at, bt) the target tone. The mask is a soft similarity to the references (chroma distance + a looser
lightness window), optionally limited to UV rectangles, feathered with a small blur. Every recoloured avatar is rendered and
looked at before it ships (docs/people/assets/).

Spec (catalog avatars[].recolour):
  {"skin": {"tone": "brown", "head": [[u, v], ...], "body": [[u, v], ...], "tol": 14},
   "hair": {"tone": "black", "head": [[u, v], ...], "tol": 10, "rect": [[u0, v0, u1, v1], ...]},
   "cloth": [{"part": "body", "at": [[u, v], ...], "to": "khaki", "tol": 12, "rect": [...]}]}
"""
import numpy as np
from PIL import Image, ImageFilter

TONES = {  # Lab targets (D65), from the original South Asian Rocketbox faces (Male_Adult_15, Male_Adult_17) and darker/lighter
    'light-brown': (58, 15, 25), 'wheat': (54, 15, 25), 'brown': (48, 15, 24), 'dark-brown': (42, 14, 21), 'deep-brown': (35, 12, 17),
    'black': (13, 1.0, 1.5), 'grey-black': (24, 0.5, 1.0), 'salt-pepper': (38, 0.3, 1.0),
    'khaki': (60, 2, 24), 'khaki-dark': (52, 3, 24), 'olive': (45, -6, 18), 'maroon': (30, 28, 10), 'navy': (25, 3, -22),
}
K = {'skin': (0.85, 0.6), 'hair': (0.35, 0.2), 'cloth': (1.0, 0.5)}


def srgb_to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def lab_to_srgb(lab):
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200
    f = np.stack([fx, fy, fz], -1)
    xyz = np.where(f ** 3 > 216 / 24389, f ** 3, (116 * f - 16) / (24389 / 27)) * np.array([0.95047, 1.0, 1.08883])
    Mi = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]])
    c = np.clip(xyz @ Mi.T, 0, 1)
    c = np.where(c > 0.0031308, 1.055 * c ** (1 / 2.4) - 0.055, 12.92 * c)
    return np.clip(np.round(c * 255), 0, 255).astype(np.uint8)


def ref_colour(lab, pts, r=6):
    h, w = lab.shape[:2]
    vals = []
    for u, v in pts:
        x, y = int(u * (w - 1)), int(v * (h - 1))
        vals.append(lab[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1].reshape(-1, 3))
    return np.median(np.concatenate(vals), 0)


def rect_mask(shape, rects):
    if not rects:
        return np.ones(shape, bool)
    h, w = shape
    m = np.zeros(shape, bool)
    for u0, v0, u1, v1 in rects:
        m[int(v0 * h):int(v1 * h), int(u0 * w):int(u1 * w)] = True
    return m


def soft_mask(lab, ref, tol, ltol=40, rects=None):
    dc = np.hypot(lab[..., 1] - ref[1], lab[..., 2] - ref[2])
    dl = np.abs(lab[..., 0] - ref[0])
    d = dc + np.maximum(0, dl - ltol) * 0.5
    m = np.clip(1 - (d - tol) / tol, 0, 1)
    m = m * rect_mask(m.shape, rects)
    img = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(max(1, lab.shape[0] // 1024)))
    return np.asarray(img, dtype=np.float64) / 255


def shift(lab, ref, tone, kind):
    t = np.array(TONES[tone] if isinstance(tone, str) else tone, dtype=np.float64)
    kL, kc = K[kind]
    out = np.empty_like(lab)
    out[..., 0] = t[0] + (lab[..., 0] - ref[0]) * kL
    out[..., 1] = t[1] + (lab[..., 1] - ref[1]) * kc
    out[..., 2] = t[2] + (lab[..., 2] - ref[2]) * kc
    return out


WL = 0.35      # weight of lightness in the class distance (chroma decides most; lightness separates dark hair from skin)
MARGIN = 4.0   # Lab units of soft margin between competing classes


def _dist(lab, ref):
    return np.sqrt((lab[..., 1] - ref[1]) ** 2 + (lab[..., 2] - ref[2]) ** 2 + (WL * (lab[..., 0] - ref[0])) ** 2)


def _cdist(lab, pts):
    """distance to a class = to its nearest sample point (each point its own median patch: face, neck, chest... differ)."""
    return np.min(np.stack([_dist(lab, ref_colour(lab, [p])) for p in pts]), 0)


def _blur(m):
    img = Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(max(1, m.shape[0] // 1024)))
    return np.asarray(img, dtype=np.float64) / 255


IRIS = {'brown': (30, 9, 18), 'dark-brown': (22, 7, 13)}


def brown_iris(lab, tone, debug=None):
    """Rocketbox head textures carry the eyeball at the same UV spot (about u 0.267, v 0.93, top-left origin): find the pupil (the
    darkest blob near there), then shift the iris disc around it to brown, keeping its fibres (the sclera and the highlight stay)."""
    h, w = lab.shape[:2]
    x0, x1, y0, y1 = int(0.17 * w), int(0.37 * w), int(0.83 * h), int(1.0 * h)
    win = lab[y0:y1, x0:x1]
    sclera = (win[..., 0] > 58) & (np.hypot(win[..., 1], win[..., 2]) < 22)
    if sclera.sum() < 50:
        return lab
    ys, xs = np.nonzero(sclera)
    ey, ex = ys.mean(), xs.mean()                       # eyeball centre ~ iris centre
    k = max(1, w // 512)
    sm = np.asarray(Image.fromarray(np.clip(win[..., 0] * 2.55, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2 * k)), dtype=np.float64)
    yy, xx = np.mgrid[0:sm.shape[0], 0:sm.shape[1]]
    sm[np.hypot(yy - ey, xx - ex) > 0.025 * w] = 1e9   # the pupil: darkest point near the eyeball centre
    cy, cx = np.unravel_index(np.argmin(sm), sm.shape)
    cy, cx = cy + y0, cx + x0
    r = 0.0165 * w
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(yy - cy, xx - cx)
    m = np.clip((r - d) / (0.25 * r), 0, 1) * np.clip((74 - lab[..., 0]) / 8, 0, 1)
    t = np.array(IRIS.get(tone, IRIS['brown']))
    ref = np.array([lab[..., 0][d < r].mean(), lab[..., 1][d < r].mean(), lab[..., 2][d < r].mean()])
    out = lab.copy()
    out[..., 0] = lab[..., 0] * (1 - m) + (t[0] + (lab[..., 0] - ref[0]) * 0.7) * m
    out[..., 1] = lab[..., 1] * (1 - m) + (t[1] + (lab[..., 1] - ref[1]) * 0.3) * m
    out[..., 2] = lab[..., 2] * (1 - m) + (t[2] + (lab[..., 2] - ref[2]) * 0.3) * m
    if debug is not None: debug['iris'] = (int(cx), int(cy), float(r))
    return out


def recolour_array(rgb, spec, part, refs=None, debug=None):
    """rgb uint8 (h, w, 3) of a head or body colour texture -> recoloured uint8.

    Classes (hair, cloths, skin) with reference colours on this texture compete: a pixel belongs to the class whose reference is
    nearest (soft margin), and only if it is close enough to that reference (tol) and inside the class's UV rectangles. So blond
    hair next to fair skin splits by redness, dark hair from skin by lightness, and nothing else on the texture is touched."""
    lab = srgb_to_lab(rgb.astype(np.float64))
    refs = refs if refs is not None else {}
    classes = []  # (name, ref, tol, rects, tone, kind, points)
    hair = spec.get('hair')
    if hair and hair.get(part):
        classes.append(('hair', ref_colour(lab, hair[part]), hair.get('tol', 12), hair.get('rect' if part == 'head' else 'bodyRect'),
                        hair.get('tone', 'black'), 'hair', hair[part]))
    for i, cl in enumerate(spec.get('cloth', [])):
        if cl.get('part', 'body') == part:
            classes.append((f'cloth{i}', ref_colour(lab, cl['at']), cl.get('tol', 12), cl.get('rect'), cl['to'], 'cloth', cl['at']))
    skin = spec.get('skin')
    if skin and skin.get(part):
        classes.append(('skin', ref_colour(lab, skin[part]), skin.get('tol', 14), skin.get('rect' if part == 'head' else 'bodyRect'),
                        skin.get('tone', 'brown'), 'skin', skin[part]))
    if not classes:
        return rgb
    if part == 'head' and spec.get('eyes', 'brown' if skin else None):
        lab = brown_iris(lab, spec.get('eyes', 'brown'), debug)
    D = np.stack([_cdist(lab, c[6]) for c in classes])
    out = lab.copy()
    for k, (name, ref, tol, rects, tone, kind, _pts) in enumerate(classes):
        others = np.delete(D, k, 0).min(0) if len(classes) > 1 else np.full(D.shape[1:], 1e9)
        close = np.clip(1 - (D[k] - tol) / tol, 0, 1)
        win = np.clip(0.5 + (others - D[k]) / (2 * MARGIN), 0, 1)
        m = _blur(close * win * rect_mask(D.shape[1:], rects))
        out = out * (1 - m[..., None]) + shift(lab, ref, tone, kind) * m[..., None]
        if debug is not None:
            if name.startswith('cloth'): debug.setdefault('cloth', []).append(m)
            else: debug[name] = m
    return lab_to_srgb(out)


_refs = {}


def apply_full(src_path, im, spec, part):
    """PIL RGB at source resolution -> recoloured PIL RGB. Head first: its skin reference is reused for the body when the
    spec gives no body points."""
    key = (spec_key(spec), src_path.rsplit('_', 2)[0])
    refs = _refs.setdefault(key, {})
    arr = recolour_array(np.asarray(im.convert('RGB')), spec, part, refs)
    return Image.fromarray(arr)


def apply(im, spec, part):
    """alpha textures (lashes, hair cards): with hair.alpha, the opaque pixels get the hair shift (ref = their median), alpha kept."""
    hair = spec.get('hair')
    if not hair or not hair.get('alpha'):
        return im
    rgba = np.asarray(im.convert('RGBA'))
    lab = srgb_to_lab(rgba[..., :3].astype(np.float64))
    a = rgba[..., 3] > 128
    if a.sum() < 16:
        return im
    ref = np.median(lab[a], 0)
    out = lab_to_srgb(shift(lab, ref, hair.get('tone', 'black'), 'hair'))
    return Image.fromarray(np.dstack([out, rgba[..., 3]]), 'RGBA')


VERSION = 3  # bump when the recolour code changes: avatar_post.py caches recoloured textures by (texture, spec, VERSION)


def spec_key(spec):
    import json
    return json.dumps(spec, sort_keys=True) + f'#v{VERSION}'
