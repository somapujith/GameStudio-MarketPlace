# Eternal Wars (RIG): landmarks and joint positions of a generated character, from its vertices alone (numpy, no Blender).
# Coordinates are Blender's: z up, the character faces -Y, its left is +X, the feet stand on z = 0.
# k is the skeleton scale: the armpits of the 1.85 m game skeleton (render/actors/rig.js) sit at 1.38 m, so k = armpit height / 1.38.
# Every length below is in units of k (the 1.85 m skeleton's metres), so one set of proportions fits the prince and the 2.5 m brute.
#   fit(co, cfg) -> (J, info): J maps joint names to np.array([x, y, z]); info holds the measured landmarks (printed by the build).
import numpy as np

SIDES = (("L", 1.0), ("R", -1.0))


def _components(p2, cell):
    """Connected components of 2-D or 3-D points on a grid (8 / 26-neighbourhood). Returns a label per point."""
    ij = np.floor(p2 / cell).astype(np.int64)
    keys, inv = np.unique(ij, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    look = {tuple(int(v) for v in key): i for i, key in enumerate(keys)}
    par = list(range(len(keys)))
    dim = keys.shape[1]
    offs = [o for o in np.ndindex(*(3,) * dim) if any(v != 1 for v in o)]

    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]
            a = par[a]
        return a

    for i, key in enumerate(keys):
        base = [int(v) - 1 for v in key]
        for o in offs:
            j = look.get(tuple(b + v for b, v in zip(base, o)))
            if j is not None:
                ra, rb = find(i), find(j)
                if ra != rb:
                    par[ra] = rb
    lab = np.array([find(i) for i in range(len(keys))])
    return lab[inv]


def prop_mask(co, props, k):
    """Vertices of held props (models.json selectors); they are left out of the body landmarks and made rigid later."""
    H = float(co[:, 2].max())
    mask = np.zeros(len(co), bool)
    per = []
    for pr in props or []:
        if "line" in pr:
            a, b = np.array(pr["line"][0], np.float64), np.array(pr["line"][1], np.float64)
            ab = b - a
            t = np.clip(((co - a) @ ab) / float(ab @ ab), 0, 1)
            d = np.linalg.norm(a + t[:, None] * ab - co, axis=1)
            sel = d < (pr.get("ra", pr["r"]) * (1 - t) + pr["r"] * t)
        elif "box" in pr:
            lo, hi = np.array(pr["box"][0]), np.array(pr["box"][1])
            sel = np.all((co >= lo) & (co <= hi), axis=1)
        else:
            x0, y0, r = pr["x"], pr["y"], pr["r"]
            z0, z1 = pr.get("z", [0, H])
            hz, hr = pr.get("headZ", H * 2), pr.get("headR", r)
            rough = (np.hypot(co[:, 0] - x0, co[:, 1] - y0) < 2.5 * r) & (co[:, 2] > z0) & (co[:, 2] < min(z1, hz))
            cz, cx, cy = [], [], []
            for zz in np.linspace(z0, min(z1, hz), 16):
                q = co[rough & (np.abs(co[:, 2] - zz) < 0.04 * k)]
                if len(q) > 6:
                    cz.append(zz)
                    cx.append(np.median(q[:, 0]))
                    cy.append(np.median(q[:, 1]))
            if len(cz) >= 4:
                ax, ay = np.polyfit(cz, cx, 1), np.polyfit(cz, cy, 1)
            else:
                ax, ay = np.array([0, x0]), np.array([0, y0])
            px, py = np.polyval(ax, co[:, 2]), np.polyval(ay, co[:, 2])
            d = np.hypot(co[:, 0] - px, co[:, 1] - py)
            rad = np.where(co[:, 2] >= hz, hr, r)
            sel = (d < rad) & (co[:, 2] >= z0) & (co[:, 2] <= z1)
            pr = dict(pr, axis=(ax.tolist(), ay.tolist()))
        for ex in pr.get("exclude", []):
            lo, hi = np.array(ex[0]), np.array(ex[1])
            sel &= ~np.all((co >= lo) & (co <= hi), axis=1)
        sel &= ~mask
        mask |= sel
        per.append((pr, sel))
    return mask, per


def armpit_height(P, H):
    """The highest slice below which an arm stays apart from the torso: per slice and side a sizeable 2-D component (an arm's
    cross-section, not a hair strand) level with the torso (not behind it), for 6 slices in a row. Returns (z, {side: seed}):
    z of the higher side (a cape can hide one arm), the seed the arm's centroid there (3-D)."""
    zs = np.arange(0.86 * H, 0.42 * H, -0.005 * H)
    ok = {1: [], -1: []}
    cen = {1: [], -1: []}
    for z in zs:
        q = P[np.abs(P[:, 2] - z) < 0.004 * H]
        good = {1: None, -1: None}
        if len(q) >= 50:
            lab = _components(q[:, :2], 0.012 * H)
            torso = lab[np.argmin(np.abs(q[:, 0]) + 0.3 * np.abs(q[:, 1] - np.median(q[:, 1])))]
            ty = float(np.median(q[lab == torso][:, 1]))
            for L in np.unique(lab):
                if L == torso:
                    continue
                m = q[lab == L]
                if len(m) < 40:
                    continue
                ext = m[:, :2].max(0) - m[:, :2].min(0)
                if max(ext) < 0.03 * H or max(ext) > 0.14 * H:
                    continue
                c = m.mean(0)
                if abs(c[0]) < 0.08 * H or abs(c[1] - ty) > 0.07 * H:
                    continue
                sd = 1 if c[0] > 0 else -1
                if good[sd] is None or abs(c[0]) > abs(good[sd][0]):
                    good[sd] = c
        for sd in (1, -1):
            ok[sd].append(good[sd] is not None)
            cen[sd].append(good[sd])
    found = {}
    for sd in (1, -1):
        for i in range(len(zs) - 6):
            if all(ok[sd][i:i + 6]):
                found[sd] = (float(zs[i]), cen[sd][i + 2])
                break
    if not found:
        return None, {}
    z = max(v[0] for v in found.values())
    seeds = {sd: v[1] for sd, v in found.items()}
    for sd in (1, -1):
        if sd not in seeds:
            m = seeds[-sd].copy()
            m[0] = -m[0]
            seeds[sd] = m
    return z, seeds


def _front(co, z, half, xw, k):
    """The front-most y (min y) of the central column at height z (|x| < xw)."""
    q = co[(np.abs(co[:, 2] - z) < half * k) & (np.abs(co[:, 0]) < xw * k)]
    return float(np.percentile(q[:, 1], 2)) if len(q) > 8 else None


def _crotch(co, k):
    """The highest slice (0.6k .. 1.05k) where the legs part around x = 0, or None (robes, skirts)."""
    for z in np.arange(1.05 * k, 0.6 * k, -0.006 * k):
        q = co[(np.abs(co[:, 2] - z) < 0.006 * k) & (np.abs(co[:, 0]) < 0.35 * k)]
        if len(q) < 20:
            continue
        xs = np.sort(q[:, 0])
        left, right = xs[xs > 0], xs[xs < 0]
        if len(left) < 5 or len(right) < 5:
            continue
        gap = left.min() - right.max()
        if gap > 0.012 * k and left.min() < 0.12 * k and right.max() > -0.12 * k:
            return float(z)
    return None


def _arm_points(body, s, seed, origin, k):
    """Points of one arm. 1: horizontal slices from the seed (the arm's centroid just below the armpit) down, in each the 2-D
    component nearest the previous centroid (a hanging arm). 2: when that loses the arm short of a full arm's length (a bent
    elbow, a forearm held forward), shells of distance from the shoulder carry on from the last centroid in 3-D."""
    pts, cents = [], []
    prev = np.asarray(seed, np.float64).copy()
    step = 0.02 * k
    z = prev[2]
    lost = 0
    while z > 0.2 * k:
        q = body[np.abs(body[:, 2] - z) < step / 2]
        z -= step
        if len(q) < 10:
            lost += 1
            if lost > 2:
                break
            continue
        lab = _components(q[:, :2], 0.018 * k)
        torso_lab = lab[np.argmin(np.abs(q[:, 0]) + 0.3 * np.abs(q[:, 1] - np.median(q[:, 1])))]
        best, bd = None, 1e9
        for L in np.unique(lab):
            if L == torso_lab:
                continue
            m = q[lab == L]
            if len(m) < 6:
                continue
            c = m.mean(0)
            if c[0] * s <= 0.05 * k:
                continue
            ext = m[:, :2].max(0) - m[:, :2].min(0)
            if max(ext) > 0.2 * k:
                continue
            dd = np.linalg.norm(c[:2] - prev[:2])
            if dd < bd:
                best, bd = m, dd
        if best is None or bd > (0.1 if not cents else 0.07) * k:
            lost += 1
            if lost > 2:
                break
            continue
        lost = 0
        prev = best.mean(0)
        pts.append(best)
        cents.append(prev)
    reach = float(np.linalg.norm(prev - origin))
    if reach < 0.62 * k:
        d0 = np.linalg.norm(body - origin, axis=1)
        side = body[:, 0] * s > 0.03 * k
        r = reach
        sstep = 0.025 * k
        lost = 0
        while r < 1.1 * k:
            m_all = body[side & (d0 >= r) & (d0 < r + sstep)]
            r += sstep
            if len(m_all) < 8:
                lost += 1
                if lost > 2:
                    break
                continue
            lab = _components(m_all, 0.022 * k)
            best, bd = None, 1e9
            for L in np.unique(lab):
                m = m_all[lab == L]
                if len(m) < 8:
                    continue
                ext = m.max(0) - m.min(0)
                if max(ext) > 0.28 * k:
                    continue
                c = m.mean(0)
                dd = np.linalg.norm(c - prev)
                if dd < bd:
                    best, bd = m, dd
            if best is None or bd > 0.09 * k:
                lost += 1
                if lost > 2:
                    break
                continue
            lost = 0
            prev = best.mean(0)
            pts.append(best)
            cents.append(prev)
    return (np.concatenate(pts) if pts else np.zeros((0, 3))), np.array(cents)


def _polyline_at(poly, cum, u):
    """The point at arc length u along a polyline (cum: cumulative lengths)."""
    u = float(np.clip(u, 0, cum[-1]))
    i = int(np.searchsorted(cum, u))
    if i <= 0:
        return poly[0].copy()
    if i >= len(cum):
        return poly[-1].copy()
    f = (u - cum[i - 1]) / max(1e-9, cum[i] - cum[i - 1])
    return poly[i - 1] * (1 - f) + poly[i] * f


def _arm(body, s, sh, seed, k):
    """Shoulder -> elbow -> wrist -> hand landmarks of one arm (proportions along the arm's own centre line)."""
    pts, cents = _arm_points(body, s, seed, sh, k)
    out = {"n": len(pts)}
    if len(pts) < 60:
        # fall back: a 30 degree A-pose straight arm
        d = np.array([0.5 * s, 0.0, -0.87])
        out.update(elbow=sh + d * 0.3 * k, wrist=sh + d * 0.56 * k, tip=sh + d * 0.75 * k, pts=pts, fallback=True)
        return out
    # centre line: centroids of the arm points binned by their distance from the shoulder (works for a bent elbow too)
    dist = np.linalg.norm(pts - sh, axis=1)
    far = pts[np.argmax(dist)]
    dmax = float(dist.max())
    edges = np.linspace(0.12 * k, dmax, 14)
    poly = [sh.copy()]
    for a, b in zip(edges[:-1], edges[1:]):
        m = pts[(dist >= a) & (dist < b)]
        if len(m) > 4:
            poly.append(m.mean(0))
    poly.append(far)
    poly = np.array(poly)
    seg = np.linalg.norm(np.diff(poly, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    L = float(cum[-1])
    elbow = _polyline_at(poly, cum, L * 0.186 / 0.44)
    wrist = _polyline_at(poly, cum, L * 0.332 / 0.44)
    # the elbow bends backwards: keep it at least 1 cm behind the shoulder-wrist line (Rigify's IK needs a bend)
    a, b = sh, wrist
    t = np.clip((elbow - a) @ (b - a) / max(1e-9, (b - a) @ (b - a)), 0, 1)
    foot = a + t * (b - a)
    if elbow[1] - foot[1] < 0.012 * k:
        elbow[1] = foot[1] + 0.012 * k
    out.update(elbow=elbow, wrist=wrist, tip=far, pts=pts, poly=poly, length=L, fallback=False)
    return out


def _hand(arm, s, k):
    """Hand frame from the points past the wrist: direction (to the finger tips), palm normal, thumb side, length, width."""
    pts, wrist, tip, elbow = arm["pts"], arm["wrist"], arm["tip"], arm["elbow"]
    fore = wrist - elbow
    fore /= np.linalg.norm(fore)
    hdir0 = tip - wrist
    hl0 = float(np.linalg.norm(hdir0))
    hdir0 = hdir0 / hl0 if hl0 > 1e-6 else fore
    hp = pts[((pts - wrist) @ hdir0) > -0.01 * k] if len(pts) else np.zeros((0, 3))
    res = {"fore": fore}
    if len(hp) > 30:
        m = hp.mean(0)
        u, sv, vt = np.linalg.svd(hp - m, full_matrices=False)
        ax = vt[0] if vt[0] @ hdir0 > 0 else -vt[0]
        hdir = ax * 0.6 + hdir0 * 0.4
        hdir /= np.linalg.norm(hdir)
        normal = vt[2] - (vt[2] @ hdir) * hdir
        normal /= np.linalg.norm(normal)
        proj = (hp - wrist) @ hdir
        hl = float(max(0.12 * k, min(0.24 * k, proj.max())))
        width_axis = np.cross(hdir, normal)
        wv = (hp - m) @ width_axis
        width = float(max(0.06 * k, min(0.13 * k, np.percentile(wv, 95) - np.percentile(wv, 5))))
        # the thumb side: the proximal half of the hand carries the thumb's extra mass
        prox = hp[proj < 0.5 * hl]
        lean = float(((prox - m) @ width_axis).mean()) if len(prox) > 10 else 0.0
    else:
        hdir, hl, width, lean = hdir0, 0.19 * k, 0.09 * k, 0.0
        normal = np.cross(hdir, np.array([0.0, 1.0, 0.0]))
        normal /= np.linalg.norm(normal)
        width_axis = np.cross(hdir, normal)
    # palm toward the body's midline (relaxed arms), unless the arm is raised forward: then palm faces down/in
    medial = np.array([-s, 0.0, 0.0])
    if normal @ medial < 0:
        normal = -normal
    width_axis = np.cross(hdir, normal)
    # anatomical thumb side for this palm (right hand: hdir x palm, left hand: the opposite)
    thumb_anat = np.cross(hdir, normal) * (1.0 if s < 0 else -1.0)
    thumb = thumb_anat
    if abs(lean) > 0.12 * width:
        geo = width_axis * np.sign(lean)
        if geo @ thumb_anat < 0:
            # the geometry disagrees: the palm is the other way round (palms back); flip the normal, keep the geometric thumb
            normal = -normal
            thumb = geo
    res.update(dir=hdir, normal=normal, thumb=thumb, len=hl, width=width, lean=lean)
    return res


def sample_surface(co, tris, n=400000, seed=7):
    """Points spread evenly over the triangles (a generated mesh's vertices are too sparse for 2 cm slices)."""
    a, b, c = co[tris[:, 0]], co[tris[:, 1]], co[tris[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)
    rng = np.random.default_rng(seed)
    pick = rng.choice(len(tris), size=n, p=area / area.sum())
    u, v = rng.random(n), rng.random(n)
    flip = u + v > 1
    u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
    return a[pick] + (b[pick] - a[pick]) * u[:, None] + (c[pick] - a[pick]) * v[:, None]


def fit(co, cfg, tris=None):
    """Joint positions (Blender coordinates) for the full skeleton of scripts/ew/rig. co: (n, 3) welded vertices, tris: (m, 3)."""
    H = float(co[:, 2].max())
    P = sample_surface(co, tris) if tris is not None else co
    pm, _ = prop_mask(P, cfg.get("props"), H / 1.85)
    body = P[~pm]
    armpit, seeds = armpit_height(body, H)
    k = (armpit / 1.38) if armpit else H / 1.85
    info = {"H": H, "armpit": armpit, "k": k}
    J = {}
    # ---- legs and feet
    crotch = _crotch(body, k)
    info["crotch_raw"] = crotch
    if crotch is None or not (0.78 * k <= crotch <= 1.0 * k):
        crotch = 0.88 * k
    info["crotch"] = crotch
    hip_z = crotch + 0.065 * k
    feet = {}
    for s, sx in SIDES:
        side = body[(body[:, 0] * sx > 0.015 * k)]
        low = side[side[:, 2] < 0.05 * k]
        if len(low) < 20:
            low = side[side[:, 2] < 0.1 * k]
        toe = low[np.argmin(low[:, 1])]
        heel = low[np.argmax(low[:, 1])]
        ank = side[(side[:, 2] > 0.07 * k) & (side[:, 2] < 0.11 * k)]
        if len(ank) > 10:
            # the ankle column: the points nearest the foot's own line (robes and dhotis hang around it)
            c = np.median(ank[:, :2], axis=0)
            near = ank[np.linalg.norm(ank[:, :2] - c, axis=1) < 0.07 * k]
            c = near[:, :2].mean(0) if len(near) > 5 else c
        else:
            c = np.array([toe[0] * 0.5 + heel[0] * 0.5, heel[1] - 0.06 * k])
        ankle = np.array([c[0], min(c[1], heel[1] - 0.05 * k), 0.075 * k])
        toe_tip = np.array([toe[0], toe[1], 0.018 * k])
        heel_p = np.array([heel[0], heel[1], 0.0])
        ball = heel_p + 0.72 * (toe_tip - heel_p)
        ball[2] = 0.03 * k
        feet[s] = dict(ankle=ankle, toe=toe_tip, heel=heel_p, ball=ball)
    for s, sx in SIDES:
        f = feet[s]
        knee_z = (hip_z + f["ankle"][2]) * 0.5 + 0.015 * k
        q = body[(np.abs(body[:, 2] - knee_z) < 0.03 * k) & (body[:, 0] * sx > 0.01 * k)]
        if len(q) > 20:
            lab = _components(q[:, :2], 0.02 * k)
            # the component nearest the line from the ankle straight up
            best, bd = None, 1e9
            for L in np.unique(lab):
                m = q[lab == L]
                d = np.linalg.norm(m[:, :2].mean(0) - f["ankle"][:2])
                if d < bd and len(m) > 8:
                    best, bd = m, d
            kc = best[:, :2].mean(0)
        else:
            kc = f["ankle"][:2].copy()
        hip_x = sx * float(np.clip(abs(kc[0]) * 0.85, 0.07 * k, 0.14 * k))
        J["thigh" + s] = np.array([hip_x, kc[1] + 0.01 * k, hip_z])
        knee = np.array([kc[0], kc[1], knee_z])
        # the knee bends forwards: at least 1.2 cm in front of the hip-ankle line
        a, b = J["thigh" + s], f["ankle"]
        line_y = a[1] + (b[1] - a[1]) * (a[2] - knee_z) / max(1e-6, a[2] - b[2])
        knee[1] = min(knee[1], line_y - 0.012 * k)
        J["shin" + s] = knee
        J["foot" + s] = f["ankle"]
        J["toe" + s] = f["ball"]
        J["toetip" + s] = f["toe"]
        J["heel" + s] = f["heel"]
    # ---- torso
    pel_y = 0.5 * (J["thighL"][1] + J["thighR"][1]) + 0.01 * k
    J["hips"] = np.array([0.0, pel_y, hip_z + 0.035 * k])
    chest_z = (armpit or 1.38 * k) - 0.06 * k
    fr = _front(body, chest_z, 0.02, 0.1, k)
    chest_y = (fr + 0.12 * k) if fr is not None else pel_y
    chest_y = float(np.clip(chest_y, pel_y - 0.06 * k, pel_y + 0.06 * k))
    J["chest"] = np.array([0.0, chest_y, chest_z])
    hz = J["hips"][2]
    J["spine"] = np.array([0.0, pel_y + (chest_y - pel_y) * 0.3 + 0.008 * k, hz + (chest_z - hz) * 0.3])
    J["spine1"] = np.array([0.0, pel_y + (chest_y - pel_y) * 0.65 + 0.008 * k, hz + (chest_z - hz) * 0.64])
    # the throat: the most recessed point of the front profile between the chest and the chin (the neck's front)
    ap = armpit or 1.38 * k
    prof = []
    for z in np.arange(ap + 0.12 * k, ap + 0.46 * k, 0.02 * k):
        f = _front(body, z, 0.012, 0.06, k)
        if f is not None:
            prof.append((z, f))
    if len(prof) >= 5:
        pz = np.array([p[0] for p in prof])
        pf = np.convolve(np.array([p[1] for p in prof]), np.ones(3) / 3, mode="same")
        i = int(np.argmax(pf[1:-1])) + 1
        throat, nf = float(pz[i]), float(pf[i])
    else:
        throat, nf = ap + 0.28 * k, _front(body, ap + 0.28 * k, 0.015, 0.06, k)
    info["throat"] = throat
    neck_z = throat - 0.1 * k
    head_z = throat + 0.07 * k
    neck_y = float(np.clip((nf + 0.075 * k) if nf is not None else chest_y, chest_y - 0.06 * k, chest_y + 0.08 * k))
    J["neck"] = np.array([0.0, neck_y, neck_z])
    J["head"] = np.array([0.0, neck_y - 0.01 * k, head_z])
    top = body[(np.abs(body[:, 0]) < 0.12 * k) & (body[:, 2] > head_z)]
    J["headtop"] = np.array([0.0, neck_y, min(float(top[:, 2].max()) if len(top) else head_z + 0.25 * k, head_z + 0.26 * k)])
    info["neck_front"] = nf
    # ---- arms
    sh_z = (armpit or 1.38 * k) + 0.07 * k
    arms = {}
    for s, sx in SIDES:
        # the shoulder joint: above the arm's seed (its centroid just below the armpit), a little toward the neck; then the upper
        # arm's own line (the first centroids of the tracked arm) is extended up to the shoulder height
        seed = seeds.get(int(sx))
        if seed is None:
            seed = np.array([sx * 0.25 * k, chest_y, sh_z - 0.1 * k])
        sh = np.array([seed[0] - sx * 0.03 * k, seed[1], sh_z])
        pts, cents = _arm_points(body, sx, seed, sh, k)
        top = cents[: max(3, len(cents) // 4)] if len(cents) else cents
        if len(top) >= 3:
            dvec = top[-1] - top[0]
            if dvec[2] < -0.02 * k:
                t = (sh_z - top[0][2]) / dvec[2]
                ext = top[0] + dvec * t
                sh[0] = sx * float(np.clip(abs(ext[0]), abs(seed[0]) - 0.1 * k, abs(seed[0]) + 0.02 * k))
                sh[1] = float(np.clip(ext[1], seed[1] - 0.05 * k, seed[1] + 0.05 * k))
        sh[0] = sx * float(np.clip(abs(sh[0]), 0.13 * k, 0.4 * k))
        sx0, sy0 = abs(sh[0]), sh[1]
        arm = _arm(body, sx, sh, seed, k)
        hand = _hand(arm, sx, k)
        arms[s] = (arm, hand)
        J["uArm" + s] = sh
        J["fArm" + s] = arm["elbow"]
        J["hand" + s] = arm["wrist"]
        J["clav" + s] = np.array([sx * 0.03 * k, sy0 - 0.035 * k, sh_z + 0.015 * k])
        info["arm" + s] = dict(n=int(arm["n"]), fallback=arm.get("fallback", False), length=round(float(arm.get("length", 0)) / k, 3))
        # hand and fingers
        w, hd, nm, th = arm["wrist"], hand["dir"], hand["normal"], hand["thumb"]
        hl, wd = hand["len"], hand["width"]
        knuck = w + hd * 0.47 * hl
        J["handtip" + s] = knuck
        J["handdir" + s] = hd
        J["palm" + s] = nm
        J["thumbside" + s] = th
        fl = 0.53 * hl
        for name, base, d, ln in (
            ("index", knuck + th * 0.3 * wd, hd + th * 0.08, fl * 0.95),
            ("fingers", knuck - th * 0.12 * wd, hd - th * 0.04, fl * 1.02),
            ("thumb", w + hd * 0.13 * hl + th * 0.32 * wd + nm * 0.12 * wd, hd * 0.6 + th * 0.62 + nm * 0.38, 0.46 * hl),
        ):
            d = d / np.linalg.norm(d)
            seg = (0.4, 0.33, 0.27)
            p = base.copy()
            for i, f in enumerate(seg):
                J[f"{name}{i}{s}"] = p.copy()
                # a slight curl toward the palm: Rigify reads the bend direction from it
                q = p + d * ln * f + nm * 0.006 * k * (i + 1)
                p = q
            J[f"{name}tip{s}"] = p
        info["hand" + s] = dict(len=round(hl / k, 3), width=round(wd / k, 3), lean=round(hand["lean"] / k, 3))
    info["arms"] = arms
    info["feet"] = feet
    return J, info
