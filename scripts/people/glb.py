"""Minimal GLB reader / writer (numpy) for the people pipeline: read accessors, edit the JSON, re-pack the buffer.

Only what the pipeline needs: one buffer, accessors with bufferViews (no sparse), images in bufferViews.
"""
import json, struct
import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
COMP_ID = {np.dtype(v): k for k, v in COMP.items()}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
TYPE_OF = {v: k for k, v in NCOMP.items()}


class GLB:
    def __init__(self, gltf, bin_=b''):
        self.json = gltf
        self.bin = bin_

    @staticmethod
    def load(path):
        d = open(path, 'rb').read()
        magic, ver, total = struct.unpack('<4sII', d[:12])
        assert magic == b'glTF' and ver == 2, path
        off, js, bn = 12, None, b''
        while off < total:
            ln, kind = struct.unpack('<I4s', d[off:off + 8])
            chunk = d[off + 8:off + 8 + ln]
            if kind == b'JSON':
                js = json.loads(chunk)
            elif kind == b'BIN\x00':
                bn = chunk
            off += 8 + ln
        return GLB(js, bn)

    # ---- reading -------------------------------------------------------------------------------------------
    def view_bytes(self, vi):
        v = self.json['bufferViews'][vi]
        o = v.get('byteOffset', 0)
        return self.bin[o:o + v['byteLength']]

    def accessor(self, ai, normalize=True):
        a = self.json['accessors'][ai]
        dt = np.dtype(COMP[a['componentType']])
        n = NCOMP[a['type']]
        v = self.json['bufferViews'][a['bufferView']]
        base = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride', 0) or dt.itemsize * n
        cnt = a['count']
        if stride == dt.itemsize * n:
            arr = np.frombuffer(self.bin, dtype=dt, count=cnt * n, offset=base).reshape(cnt, n).copy()
        else:
            raw = np.frombuffer(self.bin, dtype=np.uint8, count=stride * (cnt - 1) + dt.itemsize * n, offset=base)
            arr = np.stack([np.frombuffer(raw[i * stride:i * stride + dt.itemsize * n].tobytes(), dtype=dt) for i in range(cnt)])
        if normalize and a.get('normalized'):
            if dt == np.int8: arr = np.maximum(arr / 127.0, -1)
            elif dt == np.uint8: arr = arr / 255.0
            elif dt == np.int16: arr = np.maximum(arr / 32767.0, -1)
            elif dt == np.uint16: arr = arr / 65535.0
            arr = arr.astype(np.float32)
        return arr if n > 1 else arr[:, 0]

    # ---- writing -------------------------------------------------------------------------------------------
    def save(self, path):
        js = json.dumps(self.json, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
        js += b' ' * ((4 - len(js) % 4) % 4)
        bn = self.bin + b'\x00' * ((4 - len(self.bin) % 4) % 4)
        out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + (8 + len(bn) if bn else 0))
        out += struct.pack('<I4s', len(js), b'JSON') + js
        if bn:
            out += struct.pack('<I4s', len(bn), b'BIN\x00') + bn
        open(path, 'wb').write(out)
        return len(out)


class Packer:
    """Builds a fresh binary buffer: add typed arrays (accessors) and raw blobs (images)."""

    def __init__(self):
        self.parts, self.size, self.views, self.accessors = [], 0, [], []

    def _blob(self, data, align=4):
        pad = (-self.size) % align
        if pad:
            self.parts.append(b'\x00' * pad)
            self.size += pad
        off = self.size
        self.parts.append(data)
        self.size += len(data)
        return off

    def view(self, data, target=None):
        off = self._blob(bytes(data))
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            v['target'] = target
        self.views.append(v)
        return len(self.views) - 1

    def accessor(self, arr, normalized=False, target=None, minmax=False):
        arr = np.ascontiguousarray(arr)
        n = 1 if arr.ndim == 1 else arr.shape[1]
        a = {'bufferView': self.view(arr.tobytes(), target), 'componentType': COMP_ID[arr.dtype], 'count': int(arr.shape[0]),
             'type': TYPE_OF[n]}
        if normalized:
            a['normalized'] = True
        if minmax:
            m = arr.reshape(arr.shape[0], n)
            a['min'] = [float(x) if arr.dtype.kind == 'f' else int(x) for x in m.min(0)]
            a['max'] = [float(x) if arr.dtype.kind == 'f' else int(x) for x in m.max(0)]
        self.accessors.append(a)
        return len(self.accessors) - 1

    def finish(self, gltf):
        gltf['bufferViews'] = self.views
        gltf['accessors'] = self.accessors
        gltf['buffers'] = [{'byteLength': self.size}] if self.size else []
        if not self.size:
            gltf.pop('buffers'); gltf.pop('bufferViews'); gltf.pop('accessors')
        return b''.join(self.parts)


def repack(g, keep_minmax=True):
    """Rewrite every accessor / image bufferView that the JSON still references into a compact new buffer."""
    p = Packer()
    amap = {}
    j = g.json

    def acc(ai, target=None):
        if ai in amap:
            return amap[ai]
        a = j['accessors'][ai]
        arr = g.accessor(ai, normalize=False)
        na = p.accessor(arr, normalized=a.get('normalized', False), target=target)
        if keep_minmax and 'min' in a:
            p.accessors[na]['min'] = a['min']; p.accessors[na]['max'] = a['max']
        amap[ai] = na
        return na

    for m in j.get('meshes', []):
        for pr in m['primitives']:
            pr['attributes'] = {k: acc(v, 34962) for k, v in pr['attributes'].items()}
            if 'indices' in pr:
                pr['indices'] = acc(pr['indices'], 34963)
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            s['inverseBindMatrices'] = acc(s['inverseBindMatrices'])
    for an in j.get('animations', []):
        for s in an['samplers']:
            s['input'] = acc(s['input']); s['output'] = acc(s['output'])
    for im in j.get('images', []):
        if 'bufferView' in im:
            im['bufferView'] = p.view(g.view_bytes(im['bufferView']))
    g.bin = p.finish(j)
    return g
