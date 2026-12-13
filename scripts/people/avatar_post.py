"""Finish an avatar: attach tiered WebP textures and the contract material to the untextured GLB from blender_avatar.py.

  python -I scripts/people/avatar_post.py --raw a.raw.glb --info a.json --src <cache>/avatars/<Name> --tier hi|lo --out a.glb
         [--recolour '<json>'] [--texdir <dir for the processed PNG previews>]

Tiers (contract): hi = colour 1024 px + normal 512 px; lo = colour 512 px, no normal map. The alpha-tested texture (lashes, fringe,
hair cards: Rocketbox `*_opacity_color.tga`) stays at its native 512 x 256 in hi and 256 x 128 in lo.
Material: metalness 0, roughness 0.7, no other channels; opaque primitives single-sided, the alpha one MASK 0.5 + double-sided.
"""
import sys; sys.dont_write_bytecode = True
import argparse, io, json, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import GLB, repack  # noqa: E402
import recolour as rc  # noqa: E402

TIERS = {'hi': {'color': 1024, 'normal': 512, 'alpha_div': 1, 'q': 82, 'qn': 80},
         'lo': {'color': 512, 'normal': 0, 'alpha_div': 2, 'q': 80, 'qn': 0},
         # first-person forearms + hands: textures cropped to the kept UV islands (info.uvCrop), long side 1024 / 512
         'hands': {'color': 1024, 'normal': 512, 'alpha_div': 1, 'q': 85, 'qn': 85, 'crop': True}}


def fit(size, long):
    w, h = size
    k = long / max(w, h)
    return max(4, int(round(w * k / 4)) * 4), max(4, int(round(h * k / 4)) * 4)


def crop(im, box):
    W, H = im.size
    return im.crop((int(box[0] * W), int(box[1] * H), int(np.ceil(box[2] * W)), int(np.ceil(box[3] * H))))


def uv_coverage(g, mat_index, size):
    """pixels of a (w, h) texture covered by the UV triangles of the primitives using material mat_index (+ 2 px margin)."""
    from PIL import ImageDraw, ImageFilter
    W, H = size
    img = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(img)
    for m in g.json['meshes']:
        for p in m['primitives']:
            if p.get('material') != mat_index:
                continue
            uv = g.accessor(p['attributes']['TEXCOORD_0']) % 1.0001
            idx = g.accessor(p['indices']).reshape(-1, 3)
            for t in idx:
                d.polygon([(float(uv[i, 0] * W), float(uv[i, 1] * H)) for i in t], fill=255)
    return np.asarray(img.filter(ImageFilter.MaxFilter(5))) > 0


def bleed(im, mask):
    """push-pull fill of the texture gutter (pixels no UV triangle covers) with the colours of the nearest islands, so mip
    levels and the downscale never blend the black gutter into hems, sleeves and seams."""
    a = np.asarray(im.convert('RGB'), dtype=np.float32)
    m = mask.astype(np.float32)
    levels = [(a * m[..., None], m)]
    while min(levels[-1][1].shape) > 1:
        sa, sm = levels[-1]
        h, w = sm.shape
        if h % 2 or w % 2:
            sa = np.pad(sa, ((0, h % 2), (0, w % 2), (0, 0)))
            sm = np.pad(sm, ((0, h % 2), (0, w % 2)))
        h2, w2 = sm.shape[0] // 2, sm.shape[1] // 2
        levels.append((sa.reshape(h2, 2, w2, 2, 3).sum((1, 3)), sm.reshape(h2, 2, w2, 2).sum((1, 3))))
    sa, sm = levels[-1]
    col = sa / np.maximum(sm, 1e-6)[..., None]
    for sa, sm in reversed(levels[:-1]):
        up = np.repeat(np.repeat(col, 2, 0), 2, 1)[:sm.shape[0], :sm.shape[1]]
        col = np.where((sm > 0)[..., None], sa / np.maximum(sm, 1e-6)[..., None], up)
    out = np.where(mask[..., None], a, col)
    return Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8))


def recoloured(src, im, spec, part, cache_dir):
    """full-resolution recolour, cached per (texture, spec) so the hi and lo passes do the work once."""
    import hashlib
    key = hashlib.sha1((os.path.basename(src) + rc.spec_key(spec)).encode()).hexdigest()[:12]
    fn = os.path.join(cache_dir, f'recol-{os.path.splitext(os.path.basename(src))[0]}-{key}.png') if cache_dir else None
    if fn and os.path.exists(fn):
        return Image.open(fn).convert('RGB')
    out = rc.apply_full(src, im, spec, part)
    if fn:
        os.makedirs(cache_dir, exist_ok=True)
        out.save(fn)
    return out


def webp(img, q, alpha=False):
    b = io.BytesIO()
    if alpha:
        img.save(b, 'WEBP', quality=q, method=6, alpha_quality=90, exact=False)
    else:
        img.convert('RGB').save(b, 'WEBP', quality=q, method=6)
    return b.getvalue()


_cache = {}


def load(path, mode):
    k = (path, mode)
    if k not in _cache:
        _cache[k] = Image.open(path).convert(mode)
    return _cache[k]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True)
    ap.add_argument('--info', required=True)
    ap.add_argument('--src', required=True)
    ap.add_argument('--tier', choices=TIERS, required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--recolour', default='')
    ap.add_argument('--texdir', default='')
    a = ap.parse_args()
    T = TIERS[a.tier]
    info = json.load(open(a.info))
    recol = json.loads(a.recolour) if a.recolour else None
    g = GLB.load(a.raw)
    j = g.json
    images, textures = [], []
    blobs = []

    def add_image(data, name):
        blobs.append(data)
        images.append({'name': name, 'mimeType': 'image/webp', '_blob': len(blobs) - 1})
        textures.append({'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': len(images) - 1}}})
        return len(textures) - 1

    # glTF material order == Blender slot order (one primitive per material); match by name
    by_name = {m['name']: m['tex'] for m in info['materials']}
    tex_ids = {}
    for mi, mat in enumerate(j['materials']):
        tex = by_name.get(mat['name'])
        if tex is None:
            raise SystemExit(f'no texture info for material {mat["name"]}')
        is_alpha = 'alpha' in tex
        key = tex['color']
        if key not in tex_ids:
            src = os.path.join(a.src, tex['color'])
            if is_alpha:
                im = load(src, 'RGBA')
                # hair cards / lashes / fringe: long side <= half the colour size (512 hi, 256 lo)
                im = im.resize(fit(im.size, min(max(im.size), T['color'] // 2)), Image.LANCZOS)
                if recol: im = rc.apply(im, recol, part='alpha')
                tex_ids[key] = add_image(webp(im, T['q'], alpha=True), os.path.splitext(tex['color'])[0])
            else:
                im = load(src, 'RGB')
                if recol: im = recoloured(src, im, recol, 'head' if '_head_' in tex['color'] else 'body', a.texdir)
                box = info.get('uvCrop', {}).get(mat['name']) if T.get('crop') else None
                if box:
                    im = crop(im, box)
                im = bleed(im, uv_coverage(g, mi, im.size))
                im = im.resize(fit(im.size, T['color']) if box else (T['color'], T['color']), Image.LANCZOS)
                tex_ids[key] = add_image(webp(im, T['q']), os.path.splitext(tex['color'])[0])
            if a.texdir:
                os.makedirs(a.texdir, exist_ok=True)
                Image.open(io.BytesIO(blobs[-1])).save(os.path.join(a.texdir, f'{a.tier}-{os.path.splitext(tex["color"])[0]}.png'))
        pbr = {'baseColorTexture': {'index': tex_ids[key]}, 'metallicFactor': 0.0, 'roughnessFactor': 0.7}
        newmat = {'name': mat['name'], 'pbrMetallicRoughness': pbr}
        if is_alpha:
            newmat.update({'alphaMode': 'MASK', 'alphaCutoff': 0.5, 'doubleSided': True})
        if T['normal'] and 'normal' in tex:
            nk = tex['normal']
            if nk not in tex_ids:
                im = load(os.path.join(a.src, nk), 'RGB')
                box = info.get('uvCrop', {}).get(mat['name']) if T.get('crop') else None
                if box:
                    im = crop(im, box)
                im = bleed(im, uv_coverage(g, mi, im.size))
                im = im.resize(fit(im.size, T['normal']) if box else (T['normal'], T['normal']), Image.LANCZOS)
                tex_ids[nk] = add_image(webp(im, T['qn']), os.path.splitext(nk)[0])
            newmat['normalTexture'] = {'index': tex_ids[nk]}
        mat.clear(); mat.update(newmat)

    # attributes: keep only what the contract allows
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: v for k, v in p['attributes'].items() if k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')}
    # images go into the buffer through a temporary bufferView list, then repack
    base_views = len(j.get('bufferViews', []))
    off = len(g.bin)
    extra = b''
    for i, b in enumerate(blobs):
        pad = (-(off + len(extra))) % 4
        extra += b'\x00' * pad
        j['bufferViews'].append({'buffer': 0, 'byteOffset': off + len(extra), 'byteLength': len(b)})
        extra += b
    g.bin += extra
    for im in images:
        im['bufferView'] = base_views + im.pop('_blob')
    j['images'] = images
    j['textures'] = textures
    j['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    used = set(j.get('extensionsUsed', [])) | {'EXT_texture_webp'}
    j['extensionsUsed'] = sorted(used)
    j['extensionsRequired'] = sorted(set(j.get('extensionsRequired', [])) | {'EXT_texture_webp'})
    j['asset'] = {'version': '2.0', 'generator': 'GameHub scripts/people (Blender 5.3 + avatar_post.py)',
                  'copyright': 'Microsoft Rocketbox avatars, MIT licence (see LICENSE-rocketbox.txt)'}
    for n in j['nodes']:
        n.pop('extras', None)
    j.pop('extras', None)
    repack(g)
    size = g.save(a.out)
    print(f'[post] {a.tier} {os.path.basename(a.out)} {size} bytes, images {[len(b) for b in blobs]}')


if __name__ == '__main__':
    main()
