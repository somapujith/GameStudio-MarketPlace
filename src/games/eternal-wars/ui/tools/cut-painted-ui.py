"""Cut the painted UI sheets into alpha pieces (UI agent).
  python src/games/eternal-wars/ui/tools/cut-painted-ui.py [sheet-dir]
Sheets (hand-painted on WHITE): assets-source/eternal-wars/ui-art/ui-{panel,dialogue,cards,hud,ornaments}.png (in the main checkout).
Each sheet is keyed (white -> alpha, see key_lib.key_white), cut into its pieces, cleaned for 9-slicing where needed (the crest / tab /
plate lotus are lifted off and patched over with plain edge so the frame can stretch), scaled, and written as WebP with alpha to
public/art/eternal-wars/ui/painted/. Sizes are chosen so 4K draws them at about 1:1 (1080p at about 1:2). Deterministic."""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import key_lib as K  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..', '..'))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets-source', 'eternal-wars', 'ui-art')
if not os.path.isdir(SRC):
    SRC = os.path.abspath(os.path.join(ROOT, '..', '..', 'GameHub', 'assets-source', 'eternal-wars', 'ui-art'))
OUT = os.path.join(ROOT, 'public', 'art', 'eternal-wars', 'ui', 'painted')
os.makedirs(OUT, exist_ok=True)
MANIFEST = {}


def sheet(name):
    rgba = K.key_white(K.load(os.path.join(SRC, f'{name}.png')))
    boxes = K.pieces(rgba)
    boxes.sort(key=lambda b: (b[1] // 60, b[0]))
    return rgba, boxes


def patch(rgba, dst, src_x):
    """Copy columns: the rectangle dst=(x0, y0, x1, y1) gets the same rows from columns starting at src_x (plain edge over an ornament)."""
    x0, y0, x1, y1 = dst
    rgba[y0:y1, x0:x1] = rgba[y0:y1, src_x:src_x + (x1 - x0)]


def lifted(before, after, box):
    """The ornament that a patch removed, alone: pixels of `box` that the patch changed, the rest transparent."""
    x0, y0, x1, y1 = box
    a = before[y0:y1, x0:x1].astype(np.float32)
    b = after[y0:y1, x0:x1].astype(np.float32)
    diff = np.abs(a - b).max(axis=2)
    keep = np.clip((diff - 18.0) / 40.0, 0.0, 1.0)
    out = before[y0:y1, x0:x1].copy()
    out[..., 3] = (out[..., 3].astype(np.float32) * keep).astype(np.uint8)
    return out


# the lacquer of the painted panels and plates came out navy; the world is warm plum and umber, so their dark fill is re-tinted
# (luminance kept, so the brush grain survives; gold, bronze and ink are left alone)
WARM = np.array([1.30, 0.94, 1.02], np.float32)


def warm(img, limit=96):
    out = img.copy()
    rgb = out[..., :3].astype(np.float32)
    dark = rgb.max(axis=2) < limit
    lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    w = np.clip((limit - rgb.max(axis=2)) / 24.0, 0.0, 1.0)[..., None]  # soft edge into the gold
    tinted = np.clip(lum[..., None] * WARM, 0, 255)
    rgb = np.where(dark[..., None], rgb * (1 - w) + tinted * w, rgb)
    out[..., :3] = rgb.astype(np.uint8)
    return out


def write(name, img, f=1.0, q=90):
    out = K.scale(img, f) if f != 1.0 else np.ascontiguousarray(img)
    K.save_webp(out, os.path.join(OUT, f'{name}.webp'), q)
    MANIFEST[name] = [int(out.shape[1]), int(out.shape[0])]
    return out


def hud():
    rgba, b = sheet('ui-hud')
    assert len(b) == 12, b
    frame, fill, d0, d1, d2, d3, ring, p0, p1, p2, pl0, pl1 = b
    write('hp-frame', K.crop(rgba, frame), 0.5)
    write('hp-fill', K.crop(rgba, fill, 0), 0.5)
    for nm, box in zip(['common', 'rare', 'epic', 'divine'], [d0, d1, d2, d3]):
        write(f'diamond-{nm}', K.crop(rgba, box), 0.45)
    write('ring', warm(K.crop(rgba, ring)), 0.45)
    write('pip-lit', K.crop(rgba, p0), 0.5)
    write('pip-dim', K.crop(rgba, p1), 0.5)
    # the button plates: lift the top-centre lotus off (it would stretch) and keep it as its own piece
    for nm, box in (('plate', pl0), ('plate-hi', pl1)):
        x0, y0, x1, y1 = box
        cx = (x0 + x1) // 2
        before = rgba.copy()
        patch(rgba, (cx - 72, y0 - 4, cx + 72, y0 + 70), x0 + 130)
        if nm == 'plate-hi':
            write('plate-lotus', lifted(before, rgba, (cx - 66, y0 - 2, cx + 66, y0 + 56)), 0.5)
        sub = rgba[box[1] - 4:box[3] + 4, box[0] - 4:box[2] + 4]
        write(nm, warm(K.crop(sub, K.pieces(sub)[0])), 0.5)


def cards():
    rgba, b = sheet('ui-cards')
    assert len(b) == 4, b
    for nm, box in zip(['common', 'rare', 'epic', 'divine'], b):
        write(f'card-{nm}', K.crop(rgba, box), 1.0, 92)


def ornaments():
    rgba, b = sheet('ui-ornaments')
    assert len(b) == 11, b
    div_s, div_m, c_tl, c_tr, div_l, c_bl, c_br, underline, seal, chev_l, chev_r = b
    write('divider-s', K.crop(rgba, div_s), 0.5)
    write('divider-m', K.crop(rgba, div_m), 0.5)
    write('divider-l', K.crop(rgba, div_l), 0.5)
    write('underline', K.crop(rgba, underline), 0.5)
    for nm, box in (('tl', c_tl), ('tr', c_tr), ('bl', c_bl), ('br', c_br)):
        write(f'corner-{nm}', K.crop(rgba, box), 0.5)
    write('seal', warm(K.crop(rgba, seal)), 0.5)
    write('chevron-l', K.crop(rgba, chev_l), 0.5)
    write('chevron-r', K.crop(rgba, chev_r), 0.5)


def panel():
    rgba, b = sheet('ui-panel')
    assert len(b) == 1, b
    x0, y0, x1, y1 = b[0]
    cx = (x0 + x1) // 2
    # the crest sits on the top edge, centred: lift it off, patch the edge with plain edge from further left
    before = rgba.copy()
    patch(rgba, (cx - 150, 0, cx + 150, y0 + 160), cx - 480)
    write('panel-crest', lifted(before, rgba, (cx - 140, y0 - 2, cx + 140, y0 + 118)), 0.6)
    write('panel', warm(K.crop(rgba, K.pieces(rgba)[0])), 0.6)


def dialogue():
    rgba, b = sheet('ui-dialogue')
    assert len(b) == 1, b
    x0, y0, x1, y1 = b[0]
    # the nameplate tab overlaps the top-left edge: lift it off and patch the edge with plain edge from the middle
    tab = (160, y0, 579, 162)
    write('nametab', K.crop(rgba, tab, 1), 0.6)
    patch(rgba, (152, 0, 600, 190), 760)
    write('dialogue', K.crop(rgba, (x0, 112, x1, y1)), 0.6)


if __name__ == '__main__':
    hud()
    cards()
    ornaments()
    panel()
    dialogue()
    with open(os.path.join(OUT, 'manifest.json'), 'w') as fh:
        json.dump(MANIFEST, fh, indent=1, sort_keys=True)
    print(json.dumps(MANIFEST, sort_keys=True))
