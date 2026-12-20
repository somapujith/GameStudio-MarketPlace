# Eternal Wars (RIG): build one character's complete animation asset: mesh + game deform skeleton + Rigify control rig + every game
# clip as an editable action on the controls. Headless:
#   blender -b --factory-startup -P bl_build.py -- --kinds kinds.json --kind prince --src <dir with final/ final2/> --clips ew-clips.json
#           --out <kind>.blend [--paint <dir with <kind>-color.png>] [--stop fit|rig|weights|clips|retarget]
# 1. mesh: the take's mesh (no old rig), welded, decimated to the web budget, one material whose base colour image is swappable.
# 2. fit (fit.py): landmarks from the mesh -> joint positions (A-pose aware: arms tracked down from the armpits, hands' PCA frame).
# 3. a Rigify metarig (the bundled human metarig, face/palms/ring/pinky removed; weapons, hair and cloth chains added) is moved onto the
#    joints and generated: IK/FK limbs with snapping, foot roll, finger curl masters, a torso, a weapon control per hand with a parent
#    switch, FK hair / cloth chains.
# 4. the game skeleton ("skeleton", ~53 bones, rigdef.py) is copied from the generated ORG bones (same rest frames), each game bone
#    copies its ORG bone (the twist bones take half the hand's twist / minus half the upper arm's twist).
# 5. weights: heat diffusion on a welded voxel proxy with the twist bones split along their limb, transferred, held props rigid.
# 6. every clip of scripts/ew/bake-clips.mjs is keyed on a copy of the game skeleton (extra bones: the neck takes 40% of the head, a
#    mid spine half of the chest, the clavicles lift with raised arms, the feet level when near the floor, fingers grip on weapon
#    hands), then baked onto the Rigify controls (FK and IK, IK_FK = FK) as editable actions named by clip.
# 7. the retarget is checked (game skeleton driven by the controls vs the keyed copy) and the mesh's torn webbing removed.
import bpy, sys, os, json, math, time, addon_utils, bmesh
import numpy as np
from mathutils import Vector, Matrix, Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import blutil as U
import fit as F
import rigdef as RD

argv = sys.argv[sys.argv.index("--") + 1:]
A = {}
i = 0
while i < len(argv):
    A[argv[i].lstrip("-")] = argv[i + 1]
    i += 2
CFG = json.load(open(A["kinds"]))
KIND = A["kind"]
KC = CFG["kinds"][KIND]
STOP = A.get("stop", "")
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
addon_utils.enable("rigify", default_set=True)
from rigify.metarigs import human as rigify_human  # noqa: E402
from bpy_extras import anim_utils  # noqa: E402

SC = bpy.context.scene
SC.render.fps = 60
bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups next to the deliverables

# ------------------------------------------------------------------ 1. mesh
mesh = U.import_source(os.path.join(A["src"], KC["src"]))
mesh.name = KIND
mesh.data.name = KIND
co_full = U.coords(mesh)
tri_full = U.triangles(mesh)
J, INFO = F.fit(co_full, KC, tri_full)
k = INFO["k"]
P = F.sample_surface(co_full, tri_full, 250000)
log("FIT", KIND, {a: (round(b, 3) if isinstance(b, float) else b) for a, b in INFO.items() if a not in ("arms", "feet")})
J = {n: Vector(v) for n, v in J.items()}

target = int(KC.get("tris", CFG.get("tris", 0)))
tris0 = len(tri_full)
if target and tris0 > target * 1.05:
    dec = mesh.modifiers.new("dec", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = target / tris0
    U.select_only(mesh)
    bpy.ops.object.modifier_apply(modifier="dec")
me = mesh.data
log("MESH tris", tris0, "->", sum(len(p.vertices) - 2 for p in me.polygons), "verts", len(me.vertices))

# one material, the base colour image only (swappable: the node is named BaseColor)
mats = [m for m in me.materials if m]
base_img = None
for m in mats:
    nt = m.node_tree
    bsdf = next((nd for nd in nt.nodes if nd.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        continue
    if bsdf.inputs["Base Color"].links and base_img is None:
        nd = bsdf.inputs["Base Color"].links[0].from_node
        if nd.type == "TEX_IMAGE":
            base_img = nd.image
mat = bpy.data.materials.new(f"{KIND}-paint")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
bsdf.inputs["Metallic"].default_value = 0.0
bsdf.inputs["Roughness"].default_value = 1.0
tex = nt.nodes.new("ShaderNodeTexImage")
tex.name = tex.label = "BaseColor"
tex.location = (-420, 260)
paint = os.path.join(A.get("paint", ""), f"{KIND}-color.png") if A.get("paint") else ""
if paint and os.path.exists(paint):
    img = bpy.data.images.load(paint)
    img.name = f"{KIND}-color"
    log("TEXTURE painted", paint, tuple(img.size))
else:
    img = base_img
    if img:
        img.name = f"{KIND}-color-generated"
    log("TEXTURE generated", img and tuple(img.size))
if img:
    img.colorspace_settings.name = "sRGB"
    img.pack()
    tex.image = img
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
me.materials.clear()
me.materials.append(mat)
for p in me.polygons:
    p.material_index = 0
for m in mats:
    if m.users == 0:
        bpy.data.materials.remove(m)
co = U.coords(mesh)  # decimated vertices (rig space)

if STOP == "fit":
    bpy.ops.wm.save_as_mainfile(filepath=A["out"])
    sys.exit(0)

# ------------------------------------------------------------------ 2. metarig on the joints
md = bpy.data.armatures.new("metarig")
mo = bpy.data.objects.new("metarig", md)
SC.collection.objects.link(mo)
U.select_only(mo)
rigify_human.create(mo)
bpy.ops.object.mode_set(mode="EDIT")
eb = md.edit_bones


def kill(name):
    b = eb.get(name)
    if b is None:
        return
    for c in list(b.children):
        kill(c.name)
    eb.remove(b)


kill("face")
for s in RD.SIDES:
    for n in (f"breast.{s}", f"pelvis.{s}"):
        kill(n)
    for f in ("f_ring", "f_pinky"):
        kill(f"{f}.01.{s}")
    for n in ("thumb.01", "f_index.01", "f_middle.01"):
        b = eb[f"{n}.{s}"]
        b.use_connect = False
        b.parent = eb[f"hand.{s}"]
    for n in ("palm.01", "palm.02", "palm.03", "palm.04"):
        if eb.get(f"{n}.{s}"):
            eb.remove(eb[f"{n}.{s}"])
h = eb["spine.006"]
h.use_connect = False
h.parent = eb["spine.004"]
eb.remove(eb["spine.005"])
for b in eb:
    b.use_connect = False

hold = set(KC.get("hold", []))
grip = KC.get("grip", {})
long_hair = bool(KC.get("hair"))
cloth = KC.get("cloth")
cloth_parent = (cloth or {}).get("parent", "chest")
UP, FWD, BACK = Vector((0, 0, 1)), Vector((0, -1, 0)), Vector((0, 1, 0))


def place(name, head, tail, roll_to=None, parent=None):
    b = eb.get(name) or eb.new(name)
    b.head, b.tail = Vector(head), Vector(tail)
    if (b.tail - b.head).length < 1e-4:
        b.tail = b.head + Vector((0, 0, 0.02 * k))
    if roll_to is not None:
        b.align_roll(Vector(roll_to))
    if parent:
        b.parent = eb[parent]
    return b


def bend_axis(a, b, c):
    """The Z axis that makes X the bend axis of the chain a-b-c (X = the normal of the plane)."""
    u, f = (b - a).normalized(), (c - b).normalized()
    n = u.cross(f)
    if n.length < 1e-4:
        n = Vector((1, 0, 0))
    return n.normalized()


chain = [("spine", "hips", "spine"), ("spine.001", "spine", "spine1"), ("spine.002", "spine1", "chest"), ("spine.003", "chest", "neck"),
         ("spine.004", "neck", "head"), ("spine.006", "head", "headtop")]
for name, a, b in chain:
    place(name, J[a], J[b], FWD)
for s in RD.SIDES:
    place(f"shoulder.{s}", J["clav" + s], J["uArm" + s] - (J["uArm" + s] - J["clav" + s]) * 0.08, UP)
    n_arm = bend_axis(J["uArm" + s], J["fArm" + s], J["hand" + s])
    for name, a, b in ((f"upper_arm.{s}", "uArm" + s, "fArm" + s), (f"forearm.{s}", "fArm" + s, "hand" + s)):
        d = (J[b] - J[a]).normalized()
        place(name, J[a], J[b], n_arm.cross(d))
    place(f"hand.{s}", J["hand" + s], J["handtip" + s], J["palm" + s])
    for g, rg in (("thumb", "thumb"), ("index", "f_index"), ("fingers", "f_middle")):
        pts = [J[f"{g}0{s}"], J[f"{g}1{s}"], J[f"{g}2{s}"], J[f"{g}tip{s}"]]
        for i2 in range(3):
            place(f"{rg}.0{i2 + 1}.{s}", pts[i2], pts[i2 + 1], J["palm" + s])
    n_leg = bend_axis(J["thigh" + s], J["shin" + s], J["foot" + s])
    for name, a, b in ((f"thigh.{s}", "thigh" + s, "shin" + s), (f"shin.{s}", "shin" + s, "foot" + s)):
        d = (J[b] - J[a]).normalized()
        place(name, J[a], J[b], n_leg.cross(d))
    place(f"foot.{s}", J["foot" + s], J["toe" + s], UP)
    place(f"toe.{s}", J["toe" + s], J["toetip" + s], UP)
    hx = J["heel" + s]
    sx = 1 if s == "L" else -1
    place(f"heel.02.{s}", (hx.x - sx * 0.035 * k, hx.y, 0.0), (hx.x + sx * 0.035 * k, hx.y, 0.0), UP)

# weapons: the grip and the weapon's direction. A game weapon (held.js) sits in the hand socket of glb.js (7 cm down the hand from the
# wrist, along the stand-in's hand frame: the blade toward +z of three, the character's front); a sculpted prop (Vishasura's spear,
# Yama's mace) on its own axis through the fist.
_, per_prop = F.prop_mask(co, KC.get("props"), k)
WEAPON = {}
for s in RD.SIDES:
    fore = (J["hand" + s] - J["fArm" + s]).normalized()
    q = Vector((0, 0, -1)).rotation_difference(fore)
    blade = (q @ Vector((0, -1, 0))).normalized()
    head = J["hand" + s] + fore * 0.07 * k
    used = [pr for pr, sel in per_prop if pr.get("bone") == f"weapon_{s}"]
    if used:
        pr = used[0]
        palm = J["hand" + s] + (J["handtip" + s] - J["hand" + s]) * 0.6
        if "axis" in pr:
            ax, ay = pr["axis"]
            z0 = palm.z
            p0 = Vector((np.polyval(ax, z0), np.polyval(ay, z0), z0))
            d = Vector((ax[0], ay[0], 1.0)).normalized()
            head = p0 + d * (palm - p0).dot(d)
            blade = d
        else:
            head, blade = palm, Vector((0, 0, -1))
    length = float(KC.get("weapon", {}).get(s, 0.3)) * k
    WEAPON[s] = (head, blade, used[0]["name"] if used else grip.get(s, ""))
    place(f"weapon.{s}", head, head + blade * length, J["palm" + s], parent=f"hand.{s}")


def back_surface(z, xw=0.08):
    q = P[(np.abs(P[:, 2] - z) < 0.015 * k) & (np.abs(P[:, 0]) < xw * k)]
    return float(np.percentile(q[:, 1], 97)) if len(q) > 8 else None


def hanging_chain(start, length, inset):
    """Three points per bone down the back of a hanging mass (hair, a cape): inside its back surface by inset."""
    pts = [Vector(start)]
    for i3 in range(1, 4):
        z = start[2] - length * i3 / 3
        yb = back_surface(z)
        y = (yb - inset) if yb is not None else pts[-1].y
        pts.append(Vector((start[0], max(y, pts[-1].y - 0.02 * k), max(z, 0.05 * k))))
    return pts


# hair
if long_hair:
    hc = KC["hair"]
    if hc.get("from") == "top":
        st = Vector((0, J["head"].y + 0.06 * k, J["headtop"].z - 0.04 * k))
    else:
        st = Vector((0, J["head"].y + 0.07 * k, J["head"].z + 0.06 * k))
    yb = back_surface(st.z, 0.06)
    if yb is not None:
        st.y = max(st.y, yb - 0.07 * k)
    hp = hanging_chain(st, float(hc.get("len", 0.4)) * k, 0.045 * k)
    for i3, name in enumerate(("hair", "hair.001", "hair.002")):
        place(name, hp[i3], hp[i3 + 1], BACK, parent="spine.006" if i3 == 0 else ("hair" if i3 == 1 else "hair.001"))
else:
    hh = J["head"] + Vector((0, 0.07 * k, 0.12 * k))
    place("hair", hh, hh + Vector((0, 0.15 * k, 0)), UP, parent="spine.006")
# cloth (tail0-2): a cape / sash / back flap; without one the chain stays where the stand-in's is and deforms nothing
if cloth:
    if cloth_parent == "hips":
        st = Vector((0, 0, J["hips"].z + 0.03 * k))
    else:
        st = Vector((0, 0, J["chest"].z + 0.1 * k))
    yb = back_surface(st.z, 0.1)
    st.y = (yb - 0.035 * k) if yb is not None else J[cloth_parent].y + 0.12 * k
    cp = hanging_chain(st, float(cloth.get("len", 0.6)) * k, 0.035 * k)
else:
    st = J["chest"] + Vector((0, 0.15 * k, 0.12 * k))
    cp = [st + Vector((0, 0, -0.32 * k * i3)) for i3 in range(4)]
cpar = "spine" if cloth_parent == "hips" else "spine.003"
for i3, name in enumerate(("cloth", "cloth.001", "cloth.002")):
    place(name, cp[i3], cp[i3 + 1], BACK, parent=cpar if i3 == 0 else ("cloth" if i3 == 1 else "cloth.001"))

# connect the chains Rigify wants connected (each child's head is its parent's tail by construction)
for b in eb:
    if b.parent and (b.head - b.parent.tail).length < 1e-5 and not b.name.startswith(("shoulder", "upper_arm", "thigh", "heel", "weapon", "spine.004")):
        b.use_connect = True
bpy.ops.object.mode_set(mode="OBJECT")

# rig types and collections of the new bones
cols = {c.name: c for c in md.collections_all}


def coll(name, row, color):
    if name not in cols:
        c = md.collections.new(name)
        c.rigify_ui_row = row
        c.rigify_color_set_id = color
        cols[name] = c
    return cols[name]


coll("Weapons", 9, 3)
coll("Hair & Cloth", 6, 6)
coll("Hair & Cloth (Tweak)", 6, 4).rigify_ui_title = "(Tweak)"
for s in RD.SIDES:
    pb = mo.pose.bones[f"weapon.{s}"]
    pb.rigify_type = "basic.pivot"
    p = pb.rigify_parameters
    p.make_extra_control = True
    p.make_control = False
    p.make_parent_switch = True
    p.register_parent = False
    p.pivot_master_widget_type = "bone"
    cols["Weapons"].assign(pb)
for root in ("hair", "cloth"):
    pb = mo.pose.bones[root]
    if mo.pose.bones.get(root + ".001"):
        pb.rigify_type = "limbs.simple_tentacle"
        pb.rigify_parameters.copy_rotation_axes = (False, False, False)
        pb.rigify_parameters.tweak_coll_refs.add().set_collection(cols["Hair & Cloth (Tweak)"])
    else:
        pb.rigify_type = "basic.super_copy"
    for n in (root, root + ".001", root + ".002"):
        if mo.pose.bones.get(n):
            cols["Hair & Cloth"].assign(mo.pose.bones[n])
            mo.pose.bones[n].rotation_mode = "QUATERNION"
log("METARIG", len(md.bones), "bones")

# ------------------------------------------------------------------ 3. generate the control rig
U.select_only(mo)
for n in ("spine", "spine.001", "spine.002", "spine.003", "spine.004", "spine.006"):
    b = md.bones[n]
    log("  META", n, tuple(round(x, 3) for x in b.head_local), tuple(round(x, 3) for x in b.tail_local), b.use_connect, b.parent and b.parent.name,
        [c.name for c in b.children if c.use_connect])
try:
    bpy.ops.pose.rigify_generate()
except Exception:
    bpy.ops.wm.save_as_mainfile(filepath=A["out"])
    raise
rig = md.rigify_target_rig
rig.name = f"{KIND}_rig"
rig.data.name = f"{KIND}_rig"
log("RIGIFY", rig.name, len(rig.data.bones), "bones")
if STOP == "rig":
    bpy.ops.wm.save_as_mainfile(filepath=A["out"])
    sys.exit(0)

# ------------------------------------------------------------------ 4. the game skeleton (copied from the ORG bones)
GB = RD.game_bones(cloth_parent=cloth_parent, long_hair=long_hair)
gd = bpy.data.armatures.new("skeleton")
game = bpy.data.objects.new("skeleton", gd)
SC.collection.objects.link(game)
U.select_only(game)
bpy.ops.object.mode_set(mode="EDIT")
geb = gd.edit_bones
rb = rig.data.bones


def copy_rest(e, src):
    e.head, e.tail = src.head_local.copy(), src.tail_local.copy()
    e.roll = bpy.types.Bone.AxisRollFromMatrix(src.matrix_local.to_3x3(), axis=(src.tail_local - src.head_local).normalized())[1]


for name, parent, srcb in GB:
    e = geb.new(name)
    if srcb:
        copy_rest(e, rb[srcb])
for name, parent, srcb in GB:
    e = geb[name]
    if parent:
        e.parent = geb[parent]
    e.use_connect = False
    if name.endswith("_twist"):
        limb = geb[name[:-6]]
        mid = (limb.head + limb.tail) * 0.5
        r = limb.roll
        if name.startswith("uArm"):
            e.head, e.tail = limb.head.copy(), mid
        else:
            e.head, e.tail = mid, limb.tail.copy()
        e.roll = r
prop_bones = {pr.get("bone") for pr, sel in per_prop}
for e in geb:
    e.use_deform = not (e.name == "root" or (e.name.startswith("tail") and not cloth) or (e.name.startswith("hair") and not long_hair)
                        or (e.name.startswith("weapon_") and e.name not in prop_bones))
bpy.ops.object.mode_set(mode="OBJECT")
NAMES = [n for n, _, _ in GB]
log("SKELETON", len(gd.bones), "bones,", sum(b.use_deform for b in gd.bones), "deform")

# ------------------------------------------------------------------ 5. weights
wa = game.copy()
wa.data = game.data.copy()
wa.name = "weights"
SC.collection.objects.link(wa)
U.select_only(wa)
bpy.ops.object.mode_set(mode="EDIT")
web = wa.data.edit_bones
for s in RD.SIDES:
    # heat sees each twist bone as its own half of the limb
    u, f = web[f"uArm{s}"], web[f"fArm{s}"]
    u.head = (u.head + u.tail) * 0.5
    f.tail = (f.head + f.tail) * 0.5
for e in web:
    if e.name.startswith("weapon_"):
        e.use_deform = False
bpy.ops.object.mode_set(mode="OBJECT")

def coverage(obj):
    return sum(1 for v in obj.data.vertices if sum(g.weight for g in v.groups) > 1e-4) / max(1, len(obj.data.vertices))


def heat_proxy(voxel, min_island):
    """A welded voxel copy of the mesh (props left out), islands under min_island vertices dropped (min_island < 1: a fraction of
    the proxy), heat weights from the weight skeleton. Returns (proxy, coverage)."""
    pr = mesh.copy()
    pr.data = mesh.data.copy()
    pr.name = "proxy"
    SC.collection.objects.link(pr)
    pr.vertex_groups.clear()
    pm_mask, _ = F.prop_mask(U.coords(pr), KC.get("props"), k)
    U.select_only(pr)
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(pr.data)
    bm.verts.ensure_lookup_table()
    if pm_mask.any():
        # props are rigid on their weapon bone: they stay out of the heat solve (a spear through the fist would weld the arm to it)
        bmesh.ops.delete(bm, geom=[bm.verts[int(i3)] for i3 in np.nonzero(pm_mask)[0]], context="VERTS")
    bmesh.update_edit_mesh(pr.data)
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0008 * k)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    rm = pr.modifiers.new("rm", "REMESH")
    rm.mode = "VOXEL"
    rm.voxel_size = voxel * k
    U.select_only(pr)
    bpy.ops.object.modifier_apply(modifier="rm")
    # crumbs (hair strands, frayed cloth) come out of the remesh as tiny islands, and one of those can fail the whole heat solve:
    # drop them (their vertices still get weights: the transfer takes the nearest kept surface)
    bm = bmesh.new()
    bm.from_mesh(pr.data)
    bm.verts.ensure_lookup_table()
    limit = min_island if min_island >= 1 else min_island * len(bm.verts)
    seen = np.zeros(len(bm.verts), bool)
    crumbs = []
    for v in bm.verts:
        if seen[v.index]:
            continue
        stack, comp = [v], []
        seen[v.index] = True
        while stack:
            x = stack.pop()
            comp.append(x)
            for e in x.link_edges:
                o = e.other_vert(x)
                if not seen[o.index]:
                    seen[o.index] = True
                    stack.append(o)
        if len(comp) < limit:
            crumbs += comp
    if crumbs:
        bmesh.ops.delete(bm, geom=crumbs, context="VERTS")
        bm.to_mesh(pr.data)
    bm.free()
    U.select_only(pr, wa, active=wa)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    c = coverage(pr)
    log("WEIGHTS proxy voxel", voxel, "islands under", int(limit), "dropped", len(crumbs), "verts", len(pr.data.vertices), "heat coverage", round(c, 3))
    return pr, c


vox = float(A.get("voxel", 0.016))
for voxel, mi in ((vox, 30), (vox, 0.01), (vox * 0.8, 0.01), (vox * 1.3, 0.02), (vox, 0.04)):
    proxy, cov = heat_proxy(voxel, mi)
    if cov > 0.9:
        break
    bpy.data.objects.remove(proxy, do_unlink=True)
    proxy, cov = None, 0.0
if proxy is None:
    proxy, cov = heat_proxy(vox, 30)
cov = coverage(proxy)
log("WEIGHTS proxy verts", len(proxy.data.vertices), "heat coverage", round(cov, 3))
wmode = "heat"
if cov <= 0.9:
    wmode = "distance+smooth"
    proxy.vertex_groups.clear()
    pco = U.coords(proxy)
    segs = [(b.name, np.array(b.head_local), np.array(b.tail_local)) for b in wa.data.bones if b.use_deform]
    dist = []
    for nm, a, b in segs:
        ab = b - a
        t = np.clip(((pco - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
        dist.append(np.linalg.norm(a + t[:, None] * ab - pco, axis=1))
    dist = np.stack(dist, 1)
    w = 1 / (dist ** 6 + 1e-12)
    cut = np.sort(w, 1)[:, -3][:, None]
    w = np.where(w >= cut, w, 0)
    w /= w.sum(1, keepdims=True)
    for j, (nm, a, b) in enumerate(segs):
        vg = proxy.vertex_groups.new(name=nm)
        for i3 in np.nonzero(w[:, j] > 1e-3)[0]:
            vg.add([int(i3)], float(w[i3, j]), "REPLACE")
U.select_only(proxy)
bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=3 if wmode == "heat" else 12, expand=0.0)
bpy.ops.object.mode_set(mode="OBJECT")
mesh.vertex_groups.clear()
dt = mesh.modifiers.new("dt", "DATA_TRANSFER")
dt.object = proxy
dt.use_vert_data = True
dt.data_types_verts = {"VGROUP_WEIGHTS"}
dt.vert_mapping = "POLYINTERP_NEAREST"
dt.layers_vgroup_select_src = "ALL"
dt.layers_vgroup_select_dst = "NAME"
U.select_only(mesh)
bpy.ops.object.datalayout_transfer(modifier="dt")
bpy.ops.object.modifier_apply(modifier="dt")
bpy.data.objects.remove(proxy, do_unlink=True)
gi = {g.name: g for g in mesh.vertex_groups}


def set_weights(i3, wd):
    for g in list(me.vertices[i3].groups):
        mesh.vertex_groups[g.group].remove([i3])
    for nm, x in wd.items():
        vg = mesh.vertex_groups.get(nm) or mesh.vertex_groups.new(name=nm)
        vg.add([i3], x, "REPLACE")


# arms: heat leaks from a hanging hand into a skirt panel or a hair strand beside it (they then follow every swing as shards).
# Vertices farther from the arm's chain than the arm's own thickness there (measured on the tracked arm, fit.py) lose their arm weights.
ARMSET = {s: {f"uArm{s}", f"uArm{s}_twist", f"fArm{s}", f"fArm{s}_twist", f"hand{s}", f"weapon_{s}"}
          | {f"{g}{i3}{s}" for g in ("thumb", "index", "fingers") for i3 in range(3)} for s in RD.SIDES}
gname = {g.index: g.name for g in mesh.vertex_groups}
cleaned = 0
for s in RD.SIDES:
    chain = [np.array(J["uArm" + s]), np.array(J["fArm" + s]), np.array(J["hand" + s]), np.array(J["handtip" + s]), np.array(J["fingerstip" + s])]
    seglen = [np.linalg.norm(b - a) for a, b in zip(chain[:-1], chain[1:])]
    cum = np.concatenate([[0], np.cumsum(seglen)])

    def chain_dist(p):
        best = np.full(len(p), 1e9)
        arc = np.zeros(len(p))
        for i3, (a, b) in enumerate(zip(chain[:-1], chain[1:])):
            ab = b - a
            t = np.clip(((p - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
            d = np.linalg.norm(a + t[:, None] * ab - p, axis=1)
            m = d < best
            best[m] = d[m]
            arc[m] = cum[i3] + t[m] * seglen[i3]
        return best, arc

    apts = INFO["arms"][s][0]["pts"]
    nb = 12
    prof = np.full(nb, 0.1 * k)
    if len(apts) > 200:
        d, a = chain_dist(apts)
        bins = np.clip((a / cum[-1] * nb).astype(int), 0, nb - 1)
        for b3 in range(nb):
            m = d[bins == b3]
            if len(m) > 30:
                prof[b3] = np.percentile(m, 95)
    prof = np.maximum(prof, 0.035 * k)
    vidx = [v.index for v in me.vertices if any(gname[g.group] in ARMSET[s] and g.weight > 1e-4 for g in v.groups)]
    if not vidx:
        continue
    vco = co[vidx]
    d, a = chain_dist(vco)
    R = prof[np.clip((a / cum[-1] * nb).astype(int), 0, nb - 1)] * 1.2 + 0.02 * k
    near_sh = np.linalg.norm(vco - chain[0], axis=1) < 0.11 * k
    far = (d > R) & ~near_sh
    for j3 in np.nonzero(far)[0]:
        i3 = vidx[int(j3)]
        w = {gname[g.group]: g.weight for g in me.vertices[i3].groups if g.weight > 1e-5}
        rest = {n: x for n, x in w.items() if n not in ARMSET[s]}
        if sum(rest.values()) < 1e-3:
            p = Vector(co[i3])
            best, bd = "chest", 1e9
            for b in game.data.bones:
                if not b.use_deform or b.name in ARMSET[s] or b.name.startswith(("hair", "tail")):
                    continue
                aa, cc = b.head_local, b.tail_local
                ab = cc - aa
                t = max(0, min(1, (p - aa).dot(ab) / max(1e-9, ab.length_squared)))
                dd = (aa + ab * t - p).length
                if dd < bd:
                    best, bd = b.name, dd
            rest = {best: 1.0}
        tot = sum(rest.values())
        for g in list(me.vertices[i3].groups):
            mesh.vertex_groups[g.group].remove([i3])
        for n, x in rest.items():
            (mesh.vertex_groups.get(n) or mesh.vertex_groups.new(name=n)).add([i3], x / tot, "REPLACE")
        cleaned += 1
    gname = {g.index: g.name for g in mesh.vertex_groups}
log("ARMS cleaned", cleaned, "vertices of stray arm weights")
nprop = 0
for pr, sel in per_prop:
    for i3 in np.nonzero(sel)[0]:
        set_weights(int(i3), {pr["bone"]: 1.0})
        nprop += 1
deform = [b for b in game.data.bones if b.use_deform]
empty = [v.index for v in me.vertices if sum(g.weight for g in v.groups) < 1e-4]
for i3 in empty:
    p = Vector(co[i3])
    best, bd = "hips", 1e9
    for b in deform:
        a, c = b.head_local, b.tail_local
        ab = c - a
        t = max(0, min(1, (p - a).dot(ab) / max(1e-9, ab.length_squared)))
        dd = (a + ab * t - p).length
        if dd < bd:
            best, bd = b.name, dd
    set_weights(i3, {best: 1.0})
U.select_only(mesh)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
bpy.ops.object.vertex_group_clean(group_select_mode="ALL", limit=0.002)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
for g in list(mesh.vertex_groups):
    if g.name not in gd.bones or not gd.bones[g.name].use_deform:
        mesh.vertex_groups.remove(g)
bpy.data.objects.remove(wa, do_unlink=True)
mesh.parent = game
am = mesh.modifiers.new("skeleton", "ARMATURE")
am.object = game
log("WEIGHTS", wmode, "groups", len(mesh.vertex_groups), "props rigid", nprop, "filled", len(empty))
if STOP == "weights":
    bpy.ops.wm.save_as_mainfile(filepath=A["out"])
    sys.exit(0)

# ------------------------------------------------------------------ 6. the game clips on a keyed copy of the skeleton
CMAP = RD.control_map(set(rig.pose.bones.keys()), long_hair)
src = game.copy()
src.data = game.data.copy()
src.name = "SRC"
SC.collection.objects.link(src)
U.select_only(src)
bpy.ops.object.mode_set(mode="EDIT")
seb = src.data.edit_bones
for c, g in CMAP.items():
    # a helper at the control's rest frame, riding on the game bone: the control copies it (Copy Transforms, world)
    e = seb.new("H|" + c)
    copy_rest(e, rb[c])
    e.parent = seb[g]
    e.use_deform = False
bpy.ops.object.mode_set(mode="OBJECT")

CL = json.load(open(A["clips"]))
fam = KC.get("family", KIND)
clips = CL["families"][fam]
NB = len(CL["bones"])
assert CL["bones"] == RD.PROC, CL["bones"]
R_Y, R_Z, R_S, R_P, R_YAW, R_ROLL = NB * 3, NB * 3 + 1, NB * 3 + 2, NB * 3 + 3, NB * 3 + 4, NB * 3 + 5
C3 = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # three (x, y, z) -> Blender (x, -z, y)
C3T = C3.transposed()


def eul_yxz(x, y, z):
    return Matrix.Rotation(y, 3, "Y") @ Matrix.Rotation(x, 3, "X") @ Matrix.Rotation(z, 3, "Z")


gbo = game.data.bones
REST = {b.name: b.matrix_local.to_quaternion() for b in gbo}
HEAD = {b.name: b.head_local.copy() for b in gbo}
PARENT = {n: p for n, p, _ in GB}
# the stand-in's rest of an arm bone is hanging straight down: REST3 turns it onto this mesh's arm (per segment; the hand uses the
# forearm's direction, exactly as glb.js derives the hand socket)
REST3 = {}
for s in RD.SIDES:
    for nm, d in ((f"uArm{s}", J["fArm" + s] - J["uArm" + s]), (f"fArm{s}", J["hand" + s] - J["fArm" + s]), (f"hand{s}", J["hand" + s] - J["fArm" + s])):
        d3 = C3T @ d.normalized()
        REST3[nm] = Vector((0, -1, 0)).rotation_difference(d3).to_matrix()
QI = Quaternion()
GRIP = {"index": (0.85, 1.0, 0.7), "fingers": (0.95, 1.1, 0.75), "thumb": (0.25, 0.35, 0.3)}
RELAX = {"index": (0.12, 0.18, 0.1), "fingers": (0.2, 0.25, 0.15), "thumb": (0.05, 0.08, 0.05)}
CURL_AXIS = {}
for s in RD.SIDES:
    for g in ("thumb", "index", "fingers"):
        for i3 in range(3):
            nm = f"{g}{i3}{s}"
            d = (gbo[nm].tail_local - gbo[nm].head_local).normalized()
            ax = d.cross(J["palm" + s])
            CURL_AXIS[nm] = (REST[nm].inverted() @ ax.normalized()) if ax.length > 1e-4 else Vector((1, 0, 0))
U_REST = {s: (J["fArm" + s] - J["uArm" + s]).normalized() for s in RD.SIDES}
FOOT_H0 = {s: HEAD["foot" + s].z for s in RD.SIDES}


def pose_frame(o):
    """Per game bone: (local rotation quaternion, root location, root scale) for one baked pose array."""
    W = {"root": eul_yxz(o[R_P], o[R_YAW], o[R_ROLL])}
    for idx, nm in enumerate(RD.PROC):
        if idx == 0:
            continue
        W[nm] = W[RD.PROC_PARENT[nm]] @ eul_yxz(o[idx * 3], o[idx * 3 + 1], o[idx * 3 + 2])
    q = {nm: (C3 @ (W[nm] @ (REST3[nm].inverted() if nm in REST3 else Matrix.Identity(3))) @ C3T).to_quaternion() for nm in W}
    G = {"root": q["root"], "hips": q["hips"], "spine": q["spine"], "chest": q["chest"], "head": q["head"]}
    G["spine1"] = q["spine"] @ QI.slerp(q["spine"].inverted() @ q["chest"], 0.5)
    G["neck"] = q["chest"] @ QI.slerp(q["chest"].inverted() @ q["head"], 0.4)
    for s in RD.SIDES:
        if s in hold:
            G[f"clav{s}"] = G["chest"]
            G[f"uArm{s}"] = G[f"fArm{s}"] = G[f"hand{s}"] = G["chest"]
        else:
            a = q[f"uArm{s}"] @ U_REST[s]
            hng = G["chest"] @ Vector((0, 0, -1))
            elev = hng.angle(a, 0.0)
            sh = 0.2 * min(1.0, max(0.0, (elev - math.radians(60)) / math.radians(110)))
            G[f"clav{s}"] = QI.slerp(hng.rotation_difference(a), sh) @ G["chest"]
            G[f"uArm{s}"], G[f"fArm{s}"], G[f"hand{s}"] = q[f"uArm{s}"], q[f"fArm{s}"], q[f"hand{s}"]
        G[f"uArm{s}_twist"], G[f"fArm{s}_twist"] = G[f"uArm{s}"], G[f"fArm{s}"]
        G[f"thigh{s}"], G[f"shin{s}"] = q[f"thigh{s}"], q[f"shin{s}"]
    # positions (for the feet): pos[b] = pos[parent] + G[parent] . (head[b] - head[parent])
    T = Vector((0, -o[R_Z] * k, o[R_Y] * k))
    pos = {"root": T}
    for nm in ("hips", "thighL", "shinL", "footL", "thighR", "shinR", "footR"):
        pr = PARENT[nm]
        pos[nm] = pos[pr] + G[pr] @ (HEAD[nm] - HEAD[pr])
    for s in RD.SIDES:
        hgt = pos["foot" + s].z - FOOT_H0[s]
        w = min(1.0, max(0.0, 1.0 - hgt / (0.1 * k)))
        G[f"foot{s}"] = G[f"shin{s}"].slerp(G["root"], w)
        G[f"toe{s}"] = G[f"foot{s}"]
    loc = {}
    for nm in NAMES:
        if nm in G:
            continue
        G[nm] = None  # local identity unless set below
    L = {}
    for nm in NAMES:
        if G.get(nm) is None:
            L[nm] = QI.copy()
            G[nm] = G[PARENT[nm]] if PARENT[nm] else QI.copy()
            continue
        Gp = G[PARENT[nm]] if PARENT[nm] else QI
        L[nm] = REST[nm].inverted() @ Gp.inverted() @ G[nm] @ REST[nm]
    for s in RD.SIDES:
        table = None if s in hold else (GRIP if s in grip else RELAX)
        for g in ("thumb", "index", "fingers"):
            for i3 in range(3):
                nm = f"{g}{i3}{s}"
                L[nm] = Quaternion(CURL_AXIS[nm], table[g][i3]) if table else QI.copy()
    st = o[R_S] or 1.0
    rq = REST["root"]
    rloc = rq.inverted() @ T
    sw = Vector((1 / math.sqrt(st), st, 1 / math.sqrt(st)))
    rm3 = rq.to_matrix()
    rsc = Vector(tuple(abs(rm3.col[ax].x) * sw.x + abs(rm3.col[ax].y) * sw.y + abs(rm3.col[ax].z) * sw.z for ax in range(3)))
    return L, rloc, rsc


def write_action(obj, name, bones_keys, extra=None):
    """bones_keys: {bone: {'rotation_quaternion': [[w,x,y,z] per frame], 'location': [...], 'scale': [...]}} (frames 1..n)."""
    act = bpy.data.actions.new(name)
    obj.animation_data_create()
    obj.animation_data.action = act
    for bn, chans in bones_keys.items():
        for path, vals in chans.items():
            vals = np.asarray(vals, np.float64)
            for ci in range(vals.shape[1]):
                fc = act.fcurve_ensure_for_datablock(obj, f'pose.bones["{bn}"].{path}', index=ci, group_name=bn)
                n = vals.shape[0]
                fc.keyframe_points.add(n)
                cof = np.empty(n * 2)
                cof[0::2] = np.arange(1, n + 1)
                cof[1::2] = vals[:, ci]
                fc.keyframe_points.foreach_set("co", cof)
                fc.keyframe_points.foreach_set("interpolation", [1] * n)  # LINEAR
                fc.update()
    act.use_fake_user = False
    return act


SRC_ACTS = {}
order = [c for c in RD.CLIPS if c in clips] + [c for c in clips if c not in RD.CLIPS]
for cname in order:
    clip = clips[cname]
    frames = list(clip["frames"])
    if clip["loop"]:
        frames.append(frames[0])  # the wrap frame: a loop's last key equals its first (clean cycles in the editor and the game)
    keys = {nm: {"rotation_quaternion": []} for nm in NAMES}
    keys["root"]["location"] = []
    keys["root"]["scale"] = []
    prev = {}
    for o in frames:
        L, rloc, rsc = pose_frame(o)
        for nm in NAMES:
            qq = L[nm]
            if nm in prev and qq.dot(prev[nm]) < 0:
                qq = -qq
            prev[nm] = qq
            keys[nm]["rotation_quaternion"].append(list(qq))
        keys["root"]["location"].append(list(rloc))
        keys["root"]["scale"].append(list(rsc))
    act = write_action(src, f"src_{cname}", keys)
    SRC_ACTS[cname] = (act, len(frames), clip["loop"])
for pb in src.pose.bones:
    pb.rotation_mode = "QUATERNION"
log("CLIPS", fam, len(SRC_ACTS), "clips keyed on the copy")
if STOP == "clips":
    bpy.ops.wm.save_as_mainfile(filepath=A["out"])
    sys.exit(0)

# ------------------------------------------------------------------ 7. bake onto the Rigify controls
def root_scale_mute(act, mute):
    """The root's squash / stretch (its scale) is its own channel: the controls are baked without it (a squashed root would shear
    every control under it), then it is copied onto the rig's root; the export writes it on the game root after baking the rest."""
    for fc in anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves:
        if fc.data_path == 'pose.bones["root"].scale':
            fc.mute = mute


def root_scale_values(act):
    out = {}
    for fc in anim_utils.action_get_channelbag_for_slot(act, act.slots[0]).fcurves:
        if fc.data_path == 'pose.bones["root"].scale':
            v = np.empty(len(fc.keyframe_points) * 2)
            fc.keyframe_points.foreach_get("co", v)
            out[fc.array_index] = v
    return out


mesh.hide_viewport = True  # (no skinning while baking)
for c in CMAP:
    con = rig.pose.bones[c].constraints.new("COPY_TRANSFORMS")
    con.name = "RETARGET"
    con.target = src
    con.subtarget = "H|" + c
IKFK = [pb for pb in rig.pose.bones if "IK_FK" in pb.keys()]
rig.animation_data_create()
opts = anim_utils.BakeOptions(only_selected=True, do_pose=True, do_object=False, do_visual_keying=True, do_constraint_clear=False,
                              do_parents_clear=False, do_clean=False, do_location=True, do_rotation=True, do_scale=True, do_bbone=False,
                              do_custom_props=False)
for pb in rig.pose.bones:
    pb.select = pb.name in CMAP
RIG_ACTS = {}
for cname, (sact, n, loop) in SRC_ACTS.items():
    src.animation_data.action = sact
    try:
        src.animation_data.action_slot = sact.slots[0]
    except Exception:
        pass
    rig.animation_data.action = None
    ract = bpy.data.actions.new(cname)
    root_scale_mute(sact, True)
    anim_utils.bake_action_objects([(rig, ract)], frames=range(1, n + 1), bake_options=opts)
    squash = root_scale_values(sact)
    for fc in anim_utils.action_get_channelbag_for_slot(ract, ract.slots[0]).fcurves:
        if fc.data_path == 'pose.bones["root"].scale' and fc.array_index in squash:
            v = squash[fc.array_index]
            if len(v) == len(fc.keyframe_points) * 2:
                fc.keyframe_points.foreach_set("co", v)
                fc.update()
    for pb in IKFK:
        pb["IK_FK"] = 1.0
        pb.keyframe_insert('["IK_FK"]', frame=1, group=pb.name)
    ract.use_fake_user = True
    ract["ew_loop"] = bool(loop)
    ract["ew_clip"] = cname
    RIG_ACTS[cname] = ract
for c in CMAP:
    pb = rig.pose.bones[c]
    pb.constraints.remove(pb.constraints["RETARGET"])
for pb in rig.pose.bones:
    pb.select = False
log("RETARGET", len(RIG_ACTS), "actions baked on", len(CMAP), "controls;", len(IKFK), "IK/FK switches keyed FK")

# ------------------------------------------------------------------ 8. the game skeleton follows the rig
for name, parent, srcb in GB:
    pb = game.pose.bones[name]
    pb.rotation_mode = "QUATERNION"
    if srcb:
        con = pb.constraints.new("COPY_TRANSFORMS")
        con.name = "rig"
        con.target = rig
        con.subtarget = srcb
for s in RD.SIDES:
    for tw, tgt, f in ((f"fArm{s}_twist", f"hand{s}", 0.5), (f"uArm{s}_twist", f"uArm{s}", -0.5)):
        con = game.pose.bones[tw].constraints.new("TRANSFORM")
        con.name = "twist"
        con.target = game
        con.subtarget = tgt
        con.map_from = "ROTATION"
        con.from_rotation_mode = "SWING_TWIST_Y"
        con.from_min_y_rot, con.from_max_y_rot = -math.pi, math.pi
        con.map_to = "ROTATION"
        con.to_min_y_rot, con.to_max_y_rot = -math.pi * f, math.pi * f
        con.mix_mode_rot = "REPLACE"
        con.target_space = "LOCAL"
        con.owner_space = "LOCAL"

# ------------------------------------------------------------------ 9. check: the controls reproduce the keyed copy
ERR = {}
mesh.hide_viewport = True
for cname, (sact, n, loop) in SRC_ACTS.items():
    root_scale_mute(sact, True)
    root_scale_mute(RIG_ACTS[cname], True)
    src.animation_data.action = sact
    rig.animation_data.action = RIG_ACTS[cname]
    try:
        src.animation_data.action_slot = sact.slots[0]
        rig.animation_data.action_slot = RIG_ACTS[cname].slots[0]
    except Exception:
        pass
    ep = er = 0.0
    worst = ""
    for f in sorted(set(list(range(1, n + 1, max(1, n // 12))) + [n])):
        SC.frame_set(f)
        for name, parent, srcb in GB:
            if name.endswith("_twist"):
                continue
            a = game.pose.bones[name].matrix
            b = src.pose.bones[name].matrix
            dp = (a.translation - b.translation).length / k
            dr = math.degrees(a.to_quaternion().rotation_difference(b.to_quaternion()).angle)
            dr = min(dr, 360 - dr)
            if dp * 1000 > ep or dr > er:
                if dr > er:
                    worst = name
                ep, er = max(ep, dp * 1000), max(er, dr)
    ERR[cname] = (round(ep, 2), round(er, 3), worst)
    root_scale_mute(RIG_ACTS[cname], False)
log("CHECK max error per clip (mm of the 1.85 m skeleton, degrees, worst bone):", ERR)

bpy.data.objects.remove(src, do_unlink=True)
for a, *_ in SRC_ACTS.values():
    bpy.data.actions.remove(a)
mesh.hide_viewport = False

# ------------------------------------------------------------------ 10. webbing: faces torn apart by the clips go (bl_web.py's pass)
limit = float(KC.get("stretch", CFG.get("stretch", 3.0)))
removed = 0
if limit > 0:
    ev = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get("vertices", ev)
    ev = ev.reshape(-1, 2)
    rest = np.linalg.norm(co[ev[:, 0]] - co[ev[:, 1]], axis=1) + 1e-6
    worst = np.zeros(len(ev))
    for cname, ract in RIG_ACTS.items():
        rig.animation_data.action = ract
        f0, f1 = ract.frame_range
        for u in (0.0, 0.35, 0.7, 1.0):
            SC.frame_set(int(round(f0 + (f1 - f0) * u)))
            pc = U.evaluated_coords(mesh)
            worst = np.maximum(worst, np.linalg.norm(pc[ev[:, 0]] - pc[ev[:, 1]], axis=1) / rest)
    bad = (worst > limit) & (worst * rest > 0.04 * k)
    if bad.any():
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.edges.ensure_lookup_table()
        faces = {fc for i3 in np.nonzero(bad)[0] for fc in bm.edges[int(i3)].link_faces}
        bmesh.ops.delete(bm, geom=list(faces), context="FACES_ONLY")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.to_mesh(me)
        bm.free()
        me.update()
        removed = len(faces)
log("STRETCH removed", removed, "faces past", limit, "x")

# ------------------------------------------------------------------ 11. tidy and save
def into(name, objs, hide=False):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in SC.collection.children:
        SC.collection.children.link(c)
    for o in objs:
        for uc in list(o.users_collection):
            uc.objects.unlink(o)
        c.objects.link(o)
    if hide:
        for o in objs:
            o.hide_set(True)
    return c


into("Character", [mesh])
into("Control rig", [rig])
into("Game skeleton (driven, exported)", [game], hide=True)
mo.hide_set(True)
into("Metarig (reference)", [mo], hide=True)
game.data.display_type = "STICK"
rig.show_in_front = True
rig.animation_data.action = RIG_ACTS.get("idle") or next(iter(RIG_ACTS.values()))
try:
    rig.animation_data.action_slot = rig.animation_data.action.slots[0]
except Exception:
    pass
# an animator's own actions in the file being rebuilt (anything that is not a game clip) come along: they are keyed on the controls,
# whose names a rebuild keeps
KEPT = []
prev = os.path.abspath(A["out"])
if os.path.exists(prev):
    with bpy.data.libraries.load(prev, link=False) as (src_d, dst_d):
        dst_d.actions = [n for n in src_d.actions if n not in RIG_ACTS and not n.startswith(("src_", "__"))]
    for a in dst_d.actions:
        if a is None:
            continue
        a.use_fake_user = True
        KEPT.append(a.name)
log("KEPT animator actions from the previous file:", KEPT)
f0, f1 = rig.animation_data.action.frame_range
SC.frame_start, SC.frame_end = int(f0), int(f1)
SC.frame_set(1)
SC["ew_kind"] = KIND
SC["ew_family"] = fam
SC["ew_k"] = k
SC["ew_weapons"] = json.dumps({s: [list(WEAPON[s][0]), list(WEAPON[s][1]), WEAPON[s][2]] for s in RD.SIDES})
SC["ew_check"] = json.dumps(ERR)
report = {
    "kind": KIND, "k": round(k, 4), "skeleton_bones": len(gd.bones), "deform_bones": sum(b.use_deform for b in gd.bones),
    "rig_bones": len(rig.data.bones), "controls": len([b for b in rig.data.bones if not b.name.startswith(("ORG-", "DEF-", "MCH-"))]),
    "tris": sum(len(p.vertices) - 2 for p in me.polygons), "weights": wmode, "clips": list(RIG_ACTS), "check": ERR,
    "stretch_removed": removed, "kept_actions": KEPT, "fit": {a: (round(b, 3) if isinstance(b, float) else b) for a, b in INFO.items() if a not in ("arms", "feet")},
}
SC["ew_report"] = json.dumps(report)
os.makedirs(os.path.dirname(os.path.abspath(A["out"])), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(A["out"]), compress=True)
log("SAVED", A["out"])
print("REPORT " + json.dumps(report))
