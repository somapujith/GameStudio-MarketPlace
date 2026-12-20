"""Eternal Wars set-dressing props (WORLD/surfaces): GPU-pod GLBs -> web GLBs in public/models/eternal-wars/props/.

    python scripts/ew/surf/props.py [--pull] [--ids h-throne,r-brazier,...] [--take s1] [--cache <dir>] [--out <dir>] [--budget 30000]

--pull copies `/workspace/final2/<id>/<id>-<take>.glb` (+ the turntable png) from the pod (ssh alias ewpod, read only) into --cache.
For every id found in the cache it writes <id>.glb (base colour <= 1024 px) and <id>-lo.glb (<= 512 px, for the low tier):
  * only what the paint shader reads: POSITION, NORMAL, TEXCOORD_0, indices and the base-colour texture (webp); metal/roughness, normal maps
    and anything else are dropped; node transforms are baked into the vertices; every primitive is merged into one;
  * a model over --budget triangles is decimated first (Blender, headless, if it is installed), the low-tier file to half the budget.
Prints one line per prop: triangles, bounds (metres, Y up, feet at 0) and bytes.
"""
import argparse
import io
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DEFAULT_OUT = os.path.join(ROOT, 'public', 'models', 'eternal-wars', 'props')
DEFAULT_CACHE = os.path.join(tempfile.gettempdir(), 'ew-props-cache')
IDS = ['h-throne', 'h-desk', 'h-pool', 'h-forge', 'h-gate', 'h-wheel', 'h-lamp', 'h-pillar', 'r-shrine', 'r-door', 'r-ruin', 'r-crystal', 'r-brazier', 'r-statue']
BLENDER = r'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe'

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    f = open(path, 'rb').read()
    magic, _, _ = struct.unpack('<III', f[:12])
    assert magic == 0x46546C67, 'not a GLB'
    o = 12
    j, b = None, b''
    while o < len(f):
        ln, typ = struct.unpack('<II', f[o:o + 8])
        chunk = f[o + 8:o + 8 + ln]
        if typ == 0x4E4F534A:
            j = json.loads(chunk)
        elif typ == 0x004E4942:
            b = chunk
        o += 8 + ln
    return j, b


def accessor(j, b, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']])
    n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0) or dt.itemsize * n
    raw = np.frombuffer(b, dtype=np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * n, offset=off)
    rows = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], dt.itemsize * n), strides=(stride, 1))
    arr = np.frombuffer(rows.copy().tobytes(), dtype=dt).reshape(a['count'], n).astype(np.float64 if dt == np.float32 else np.int64)
    if a.get('normalized'):
        arr = arr / float(np.iinfo(dt).max)
    return arr


def node_matrices(j):
    """World matrix of every node (TRS or matrix), by walking the scene."""
    def local(n):
        if 'matrix' in n:
            return np.array(n['matrix'], np.float64).reshape(4, 4).T
        t = np.array(n.get('translation', [0, 0, 0]), np.float64)
        q = np.array(n.get('rotation', [0, 0, 0, 1]), np.float64)
        s = np.array(n.get('scale', [1, 1, 1]), np.float64)
        x, y, z, w = q
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        M = np.eye(4)
        M[:3, :3] = R * s
        M[:3, 3] = t
        return M
    out = {}
    def walk(i, P):
        M = P @ local(j['nodes'][i])
        out[i] = M
        for c in j['nodes'][i].get('children', []):
            walk(c, M)
    scene = j.get('scenes', [{'nodes': list(range(len(j.get('nodes', []))))}])[j.get('scene', 0)]
    for r in scene['nodes']:
        walk(r, np.eye(4))
    return out


def extract(path):
    """One merged mesh: positions, normals, uvs, indices (world space), and the base-colour image (PIL)."""
    j, b = read_glb(path)
    mats = node_matrices(j)
    P, N, U, I = [], [], [], []
    base = 0
    tex_img = None
    for ni, M in mats.items():
        n = j['nodes'][ni]
        if 'mesh' not in n:
            continue
        for prim in j['meshes'][n['mesh']]['primitives']:
            at = prim['attributes']
            pos = accessor(j, b, at['POSITION'])
            nor = accessor(j, b, at['NORMAL']) if 'NORMAL' in at else np.zeros_like(pos)
            uv = accessor(j, b, at['TEXCOORD_0']) if 'TEXCOORD_0' in at else np.zeros((len(pos), 2))
            idx = accessor(j, b, prim['indices']).reshape(-1) if 'indices' in prim else np.arange(len(pos))
            pos = (np.c_[pos, np.ones(len(pos))] @ M.T)[:, :3]
            nm = np.linalg.inv(M[:3, :3]).T
            nor = nor @ nm.T
            nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
            P.append(pos)
            N.append(nor)
            U.append(uv)
            I.append(idx + base)
            base += len(pos)
            if tex_img is None and 'material' in prim:
                mat = j['materials'][prim['material']]
                bt = mat.get('pbrMetallicRoughness', {}).get('baseColorTexture')
                if bt is not None:
                    t = j['textures'][bt['index']]
                    src = t.get('source', t.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
                    im = j['images'][src]
                    bv = j['bufferViews'][im['bufferView']]
                    data = b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
                    tex_img = Image.open(io.BytesIO(data))
                    tex_img.load()
    return np.concatenate(P), np.concatenate(N), np.concatenate(U), np.concatenate(I), tex_img


def pad4(bs, fill=b'\x00'):
    return bs + fill * ((4 - len(bs) % 4) % 4)


def write_glb(path, pos, nor, uv, idx, img, tex_max, quality=82):
    """A minimal GLB: one node, one mesh, one material with the base-colour texture (EXT_texture_webp)."""
    w, h = img.size
    k = min(1.0, tex_max / max(w, h))
    im = img.resize((max(1, int(round(w * k))), max(1, int(round(h * k)))), Image.LANCZOS) if k < 1 else img
    has_alpha = im.mode == 'RGBA' and np.asarray(im)[..., 3].min() < 250
    im = im.convert('RGBA' if has_alpha else 'RGB')
    ib = io.BytesIO()
    im.save(ib, 'WEBP', quality=quality, method=6)
    img_bytes = ib.getvalue()
    pos = pos.astype(np.float32)
    nor = nor.astype(np.float32)
    uv = uv.astype(np.float32)
    big = len(pos) > 65535
    ind = idx.astype(np.uint32 if big else np.uint16)
    blobs = [pos.tobytes(), nor.tobytes(), uv.tobytes(), ind.tobytes(), img_bytes]
    views, off, buf = [], 0, b''
    for i, bl in enumerate(blobs):
        bl = pad4(bl)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(blobs[i])}
        if i < 3:
            v['target'] = 34962
        elif i == 3:
            v['target'] = 34963
        views.append(v)
        buf += bl
        off += len(bl)
    acc = [
        {'bufferView': 0, 'componentType': 5126, 'count': len(pos), 'type': 'VEC3', 'min': pos.min(axis=0).tolist(), 'max': pos.max(axis=0).tolist()},
        {'bufferView': 1, 'componentType': 5126, 'count': len(nor), 'type': 'VEC3'},
        {'bufferView': 2, 'componentType': 5126, 'count': len(uv), 'type': 'VEC2'},
        {'bufferView': 3, 'componentType': 5125 if big else 5123, 'count': len(ind), 'type': 'SCALAR'},
    ]
    j = {
        'asset': {'version': '2.0', 'generator': 'ew-surf props.py'},
        'extensionsUsed': ['EXT_texture_webp'], 'extensionsRequired': ['EXT_texture_webp'],
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': os.path.splitext(os.path.basename(path))[0]}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
        'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 1}, **({'alphaMode': 'MASK'} if has_alpha else {})}],
        'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'images': [{'bufferView': 4, 'mimeType': 'image/webp'}],
        'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(buf)}],
    }
    js = pad4(json.dumps(j, separators=(',', ':')).encode(), b' ')
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + buf
    open(path, 'wb').write(out)
    return len(out)


DECIMATE = r'''
import bpy, sys
a = sys.argv[sys.argv.index('--') + 1:]
src, dst, ratio = a[0], a[1], float(a[2])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    m = o.modifiers.new('dec', 'DECIMATE')
    m.ratio = ratio
    m.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=m.name)
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='WEBP', export_animations=False, export_yup=True)
'''


def decimate(src, ratio):
    if not os.path.exists(BLENDER):
        print('  (Blender not found: not decimated)')
        return src
    tmp = tempfile.mkdtemp()
    script = os.path.join(tmp, 'dec.py')
    open(script, 'w').write(DECIMATE)
    dst = os.path.join(tmp, 'dec.glb')
    subprocess.run([BLENDER, '--background', '--python', script, '--', src, dst, str(ratio)], check=True, capture_output=True)
    return dst


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pull', action='store_true')
    ap.add_argument('--ids', default=','.join(IDS))
    ap.add_argument('--take', default='s1')
    ap.add_argument('--cache', default=DEFAULT_CACHE)
    ap.add_argument('--out', default=DEFAULT_OUT)
    ap.add_argument('--budget', type=int, default=30000)
    o = ap.parse_args()
    os.makedirs(o.cache, exist_ok=True)
    os.makedirs(o.out, exist_ok=True)
    report = {}
    for pid in [s for s in o.ids.split(',') if s]:
        take = o.take
        if ':' in pid:
            pid, take = pid.split(':')
        src = os.path.join(o.cache, f'{pid}-{take}.glb')
        if o.pull:
            for ext in ('.glb', '-tt.png'):
                r = subprocess.run(['scp', '-q', '-o', 'BatchMode=yes', f'ewpod:/workspace/final2/{pid}/{pid}-{take}{ext}', o.cache], capture_output=True)
                if r.returncode and ext == '.glb':
                    print(f'{pid}: not on the pod yet')
        if not os.path.exists(src):
            continue
        pos, nor, uv, idx, img = extract(src)
        tris = len(idx) // 3
        if img is None:
            print(f'{pid}: no base-colour texture, skipped')
            continue
        rows = {}
        for suffix, tex, budget in (('', 1024, o.budget), ('-lo', 512, o.budget // 2)):
            p, n, u, i = pos, nor, uv, idx
            if tris > budget:
                p, n, u, i, _ = extract(decimate(src, budget / tris))
            size = write_glb(os.path.join(o.out, f'{pid}{suffix}.glb'), p, n, u, i, img, tex)
            rows[suffix or 'hi'] = {'tris': len(i) // 3, 'bytes': size}
        lo, hi = pos.min(axis=0), pos.max(axis=0)
        report[pid] = {'take': take, 'src_tris': tris, 'bounds': [round(float(v), 2) for v in (*lo, *hi)], **rows}
        print(pid, json.dumps(report[pid]))
    json.dump(report, open(os.path.join(o.cache, 'report.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
