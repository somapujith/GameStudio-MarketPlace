"""Finish an animation library: raw fully-sampled GLB from blender_anims.py -> the contract library.

  python -I scripts/people/post_anims.py --raw m-core.raw.glb --meta m-core.meta.json --defs defs.json --out m-core.glb --report r.json

Per clip:
- channels: quaternion rotation of the 52 body bones + translation of `Bip01 Pelvis`; no scale, no face bones, no Nubs;
- window: locomotion cycles are kept whole (Rocketbox cycles end on their first pose); other LOOPING takes get the best loop
  window of 4..10 s (pose + velocity match between the window's ends, searched over the whole take); one-shots longer than 10 s
  are cut where the pose comes back closest to the first frame (3..10 s);
- loop closure: the residual between the last and first pose is spread over the clip (smoothstep), so the last key == the first;
- fps: resampled to the catalog fps (24 for idles, 30 for gestures and locomotion);
- keys: greedy reduction per channel against slerp / lerp with per-bone angular tolerances, then rotations stored as normalised
  int16 (glTF core allows it for rotation outputs), times as float32 shared between channels with identical key times.
"""
import sys; sys.dont_write_bytecode = True
import argparse, hashlib, json, math, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import GLB, Packer  # noqa: E402

MAX_LOOP = 10.0
MIN_LOOP = 4.0


def tol_for(bone):
    if bone in ('Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2', 'Bip01 Neck'):
        return 0.0015
    if any(k in bone for k in ('Head', 'Clavicle', 'Thigh', 'UpperArm')):
        return 0.0025
    if any(k in bone for k in ('Calf', 'Forearm', 'Foot')):
        return 0.003
    if 'Hand' in bone:
        return 0.004
    if 'Toe' in bone:
        return 0.006
    return 0.008  # fingers


# ---- quaternion helpers (x, y, z, w order, as glTF) ----------------------------------------------------------------
def qnorm(q):
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by,
                     aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw,
                     aw * bw - ax * bx - ay * by - az * bz], -1)


def qinv(q):
    return q * np.array([-1, -1, -1, 1.0])


def slerp(a, b, t):
    """a, b (..., 4); t broadcastable (...,)."""
    d = np.sum(a * b, -1)
    b = np.where((d < 0)[..., None], -b, b)
    d = np.abs(d)
    t = np.asarray(t, dtype=np.float64)[..., None] if np.ndim(t) else t
    th = np.arccos(np.clip(d, -1, 1))[..., None]
    s = np.sin(th)
    small = s < 1e-6
    w0 = np.where(small, 1 - t, np.sin((1 - t) * th) / np.where(small, 1, s))
    w1 = np.where(small, t, np.sin(t * th) / np.where(small, 1, s))
    return qnorm(w0 * a + w1 * b)


def qangle(a, b):
    return 2 * np.arccos(np.clip(np.abs(np.sum(a * b, -1)), 0, 1))


def qpow_id(q, t):
    """slerp(identity, q, t)."""
    ident = np.zeros_like(q); ident[..., 3] = 1
    return slerp(ident, q, t)


# ---- window search ---------------------------------------------------------------------------------------------------
def pose_dist(R, P, i, j):
    """mean body-bone angle (rad) + pelvis distance (x10) between frames i (scalar) and j (array)."""
    a = qangle(R[i][None], R[j])            # (len(j), bones)
    return a.mean(-1) + 10 * np.linalg.norm(P[i][None] - P[j], axis=-1)


def best_loop(R, P, fps, lo, hi):
    n = len(R)
    lo_f, hi_f = int(lo * fps), min(int(hi * fps), n - 1)
    best = (1e9, 0, n - 1)
    step = 2 if n > 600 else 1
    start = 30 if n - lo_f > 80 else 4      # leave a 1 s pre-roll for the closing cross-fade when the take allows it
    for i in range(start, n - lo_f - 4, step):
        j = np.arange(i + lo_f, min(i + hi_f, n - 5) + 1)
        if not len(j):
            break
        c = (pose_dist(R, P, i, j) + 0.5 * pose_dist(R, P, i - 4, j - 4) + 0.5 * pose_dist(R, P, i + 4, j + 4)) / 2
        c = c - 0.004 * (j - i) / fps          # mild preference for longer loops
        k = int(np.argmin(c))
        if c[k] < best[0]:
            best = (float(c[k]), i, int(j[k]))
    return best


def best_oneshot(R, P, fps, lo, hi):
    """window [i, j] of lo..hi s that starts and ends calm, on similar poses, with the most action in between."""
    n = len(R)
    vel = np.zeros(n)
    vel[2:-2] = np.array([pose_dist(R, P, k - 2, np.array([k + 2]))[0] for k in range(2, n - 2)]) / 4 * fps  # rad/s-ish
    lo_f, hi_f = int(lo * fps), int(hi * fps)
    best = (1e9, 0, min(n - 1, hi_f))
    step = 3 if n > 600 else 2
    for i in range(0, n - lo_f, step):
        j = np.arange(i + lo_f, min(i + hi_f, n - 1) + 1, step)
        if not len(j):
            break
        d_ij = pose_dist(R, P, i, j)
        prof = pose_dist(R, P, i, np.arange(i, j[-1] + 1))                       # deviation from the start pose
        csum = np.concatenate([[0], np.cumsum(prof)])
        act = (csum[j - i + 1] - csum[1]) / np.maximum(j - i, 1)                  # mean deviation inside the window
        c = d_ij + 0.05 * (vel[i] + vel[j]) - 0.3 * act
        k = int(np.argmin(c))
        if c[k] < best[0]:
            best = (float(c[k]), i, int(j[k]))
    return best


# ---- key reduction ---------------------------------------------------------------------------------------------------
def reduce_keys(t, v, tol, rot):
    n = len(t)
    if n <= 2:
        return np.arange(n)
    keep = [0]
    a = 0
    while a < n - 1:
        b = a + 1
        while b + 1 < n:
            c = b + 1
            mid = np.arange(a + 1, c)
            u = (t[mid] - t[a]) / (t[c] - t[a])
            if rot:
                interp = slerp(np.repeat(v[a][None], len(mid), 0), np.repeat(v[c][None], len(mid), 0), u)
                err = qangle(interp, v[mid]).max()
            else:
                interp = v[a][None] + (v[c] - v[a])[None] * u[:, None]
                err = np.linalg.norm(interp - v[mid], axis=-1).max()
            if err > tol:
                break
            b = c
        keep.append(b)
        a = b
    keep = np.array(keep)
    # a channel that never moves: two keys (start, end) so every clip still drives every body bone
    return keep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True)
    ap.add_argument('--meta', required=True)
    ap.add_argument('--defs', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--report', required=True)
    a = ap.parse_args()
    g = GLB.load(a.raw)
    j = g.json
    meta = json.load(open(a.meta))
    defs = json.load(open(a.defs))
    mclips = {c['name']: c for c in meta['clips']}
    body = meta['bodyBones']
    fps_src = meta['fps']
    names = [n.get('name') for n in j['nodes']]
    idx = {nm: i for i, nm in enumerate(names)}
    body_nodes = [idx[b] for b in body]
    pel_node = idx['Bip01 Pelvis']

    out_nodes = [dict(n) for n in j['nodes']]
    for n in out_nodes:
        n.pop('extras', None); n.pop('mesh', None); n.pop('skin', None)
    p = Packer()
    tcache = {}
    anims, report = [], {}

    def times_acc(tt):
        key = hashlib.sha1(tt.astype(np.float32).tobytes()).hexdigest()
        if key not in tcache:
            ai = p.accessor(tt.astype(np.float32), minmax=True)
            tcache[key] = ai
        return tcache[key]

    for an in j['animations']:
        name = an['name']
        d = defs[name]
        ch = {}
        for c in an['channels']:
            s = an['samplers'][c['sampler']]
            ch[(c['target']['node'], c['target']['path'])] = (g.accessor(s['input']), g.accessor(s['output']))
        t_raw = ch[(pel_node, 'translation')][0]
        n = len(t_raw)
        assert np.allclose(np.diff(t_raw), 1 / fps_src, atol=1e-4), name
        R = np.stack([ch[(nd, 'rotation')][1] for nd in body_nodes], 1).astype(np.float64)   # (n, 52, 4) xyzw
        R = qnorm(R)
        for i in range(1, n):                       # sign continuity
            f = np.sum(R[i] * R[i - 1], -1) < 0
            R[i][f] *= -1
        P = ch[(pel_node, 'translation')][1].astype(np.float64)
        dur_src = (n - 1) / fps_src
        # ---- window ----
        if d.get('locomotion'):
            i0, i1, how = 0, n - 1, 'cycle'
            cost = float(pose_dist(R, P, 0, np.array([n - 1]))[0])
        elif d['loop']:
            if dur_src <= MAX_LOOP and pose_dist(R, P, 0, np.array([n - 1]))[0] < 0.02:
                i0, i1, how = 0, n - 1, 'whole'
                cost = float(pose_dist(R, P, 0, np.array([n - 1]))[0])
            else:
                cost, i0, i1 = best_loop(R, P, fps_src, min(MIN_LOOP, dur_src * 0.6), MAX_LOOP)
                how = 'loop-window'
        else:
            if dur_src > MAX_LOOP:
                cost, i0, i1 = best_oneshot(R, P, fps_src, 3.0, MAX_LOOP)
                how = 'one-shot-cut'
            else:
                i0, i1, how = 0, n - 1, 'whole'
                cost = float(pose_dist(R, P, 0, np.array([n - 1]))[0])
        Rf, Pf = R, P
        R = R[i0:i1 + 1].copy()
        P = P[i0:i1 + 1].copy()
        m = len(R)
        dur = (m - 1) / fps_src
        # ---- loop closure ----
        F = int(min(1.0, 0.25 * dur) * fps_src)
        if d['loop'] and how == 'loop-window' and i0 >= F:
            # cross-fade the window's last F frames into the take's F frames that lead into the window's first frame:
            # the end then flows into the start with the take's own motion (pose AND velocity continuous)
            u = np.linspace(0, 1, F + 1)
            w = u * u * (3 - 2 * u)
            pre_R, pre_P = Rf[i0 - F:i0 + 1], Pf[i0 - F:i0 + 1]
            for k in range(F + 1):
                pr = pre_R[k].copy()
                tl = R[m - 1 - F + k]
                pr[np.sum(pr * tl, -1) < 0] *= -1
                R[m - 1 - F + k] = slerp(tl, pr, np.full(len(tl), w[k]))
                P[m - 1 - F + k] = P[m - 1 - F + k] * (1 - w[k]) + pre_P[k] * w[k]
            R[-1] = R[0]; P[-1] = P[0]
            how += '+xfade'
        elif d['loop']:
            u = np.linspace(0, 1, m)
            w = u * u * (3 - 2 * u)
            err = qmul(qinv(R[-1]), R[0])          # R[-1] * err = R[0]  (local, right side)
            for k in range(m):
                R[k] = qmul(R[k], qpow_id(err, w[k]))
            P = P + (P[0] - P[-1])[None] * w[:, None]
            R[-1] = R[0]
        # ---- resample ----
        fps = d.get('fps', 30)
        tt = np.arange(0, dur + 1e-6, 1 / fps)
        if dur - tt[-1] > 1e-4:
            tt = np.append(tt, dur)
        src_t = np.arange(m) / fps_src
        k0 = np.clip(np.searchsorted(src_t, tt, side='right') - 1, 0, m - 2)
        uu = (tt - src_t[k0]) / (src_t[k0 + 1] - src_t[k0])
        R2 = slerp(R[k0], R[k0 + 1], np.repeat(uu[:, None], R.shape[1], 1))
        P2 = P[k0] + (P[k0 + 1] - P[k0]) * uu[:, None]
        if d['loop']:
            R2[-1] = R2[0]; P2[-1] = P2[0]
        # ---- channels ----
        samplers, channels = [], []
        nkeys = 0
        for bi, (bn, nd) in enumerate(zip(body, body_nodes)):
            v = R2[:, bi]
            for i in range(1, len(v)):
                if np.dot(v[i], v[i - 1]) < 0: v[i] = -v[i]
            keep = reduce_keys(tt, v, tol_for(bn), True)
            q16 = np.round(np.clip(v[keep], -1, 1) * 32767).astype(np.int16)
            samplers.append({'input': times_acc(tt[keep]), 'output': p.accessor(q16, normalized=True), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': nd, 'path': 'rotation'}})
            nkeys += len(keep)
        keep = reduce_keys(tt, P2, 0.001, False)
        samplers.append({'input': times_acc(tt[keep]), 'output': p.accessor(P2[keep].astype(np.float32)), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': pel_node, 'path': 'translation'}})
        anims.append({'name': name, 'samplers': samplers, 'channels': channels})
        mc = mclips[name]
        report[name] = {'take': mc['take'], 'how': how, 'window': [round(i0 / fps_src, 3), round(i1 / fps_src, 3)],
                        'srcDur': round(dur_src, 3), 'dur': round(float(tt[-1]), 4), 'fps': fps, 'loop': d['loop'],
                        'loopCost': round(cost, 4), 'keys': nkeys + len(keep), 'speed': mc['speed'], 'turn': mc['turn']}
        print(f'[post_anims] {name:14s} {mc["take"]:32s} {how:12s} src {dur_src:6.2f}s -> {tt[-1]:5.2f}s @{fps} '
              f'window {i0 / fps_src:6.2f}-{i1 / fps_src:6.2f} cost {cost:.4f} keys {nkeys + len(keep)}', flush=True)

    out = {'asset': {'version': '2.0', 'generator': 'GameHub scripts/people (Blender 5.3 + post_anims.py)',
                     'copyright': 'Microsoft Rocketbox animations, MIT licence (see LICENSE-rocketbox.txt)'},
           'scene': 0, 'scenes': [{'name': 'lib', 'nodes': j['scenes'][j.get('scene', 0)]['nodes']}],
           'nodes': out_nodes, 'animations': anims}
    G = GLB(out)
    G.bin = p.finish(out)
    size = G.save(a.out)
    json.dump(report, open(a.report, 'w'), indent=1)
    print(f'[post_anims] {os.path.basename(a.out)} {size} bytes, {len(anims)} clips')


if __name__ == '__main__':
    main()
