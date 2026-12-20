# Blender (headless, the GPU pod): rig a generated character with the game's 19-bone skeleton and key the game's own animation on it.
#   blender -b -P bl_rig.py -- <in.glb (normalised: feet at z 0, front -Y)> <clips.json> <family> <out.glb> [preview.png]
# 1. Landmarks: the armpit height (the highest slice where arms and torso separate) sets the skeleton scale k (the 1.85 m rig has its
#    armpits at 1.38 m); each arm's direction is fitted to the arm's slices (A-pose).
# 2. The skeleton of render/actors/rig.js (BASE x k, arms along the fitted directions), heat-diffusion weights (14 deforming bones).
# 3. Every clip of scripts/ew/bake-clips.mjs: per frame the three.js world rotations (identity rests, arms hanging down) are turned into
#    Blender pose rotations: L = Rb^-1 . D(parent)^-1 . D(bone) . Rb with D = W . Rest^-1 (Rest = the A-pose arm turn), in Blender axes.
# The model faces +z in three (-Y here) and its left is +x in both.
import bpy, sys, json, math
import numpy as np
from mathutils import Matrix, Vector, Quaternion

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, CLIPS, FAM, DST = argv[0], argv[1], argv[2], argv[3]
PNG = argv[4] if len(argv) > 4 else None

PARENT = {"hips": "root", "spine": "hips", "chest": "spine", "head": "chest", "uArmL": "chest", "fArmL": "uArmL", "handL": "fArmL",
          "uArmR": "chest", "fArmR": "uArmR", "handR": "fArmR", "thighL": "hips", "shinL": "thighL", "thighR": "hips", "shinR": "thighR",
          "tail0": "chest", "tail1": "tail0", "tail2": "tail1", "hair": "head"}
DEFORM = {"hips", "spine", "chest", "head", "uArmL", "fArmL", "handL", "uArmR", "fArmR", "handR", "thighL", "shinL", "thighR", "shinR"}
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # three (x, y, z) -> Blender (x, -z, y)
CT = C.transposed()

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
n = len(mesh.data.vertices)
co = np.empty(n * 3, np.float32); mesh.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
co = (np.array(mesh.matrix_world)[:3, :3] @ co.T).T + np.array(mesh.matrix_world)[:3, 3]
H = float(co[:, 2].max())

# ---- 1. landmarks
def intervals(xs, step):
    if len(xs) == 0: return []
    b = np.unique(np.floor(xs / step).astype(int))
    runs, s = [], b[0]
    for a, c in zip(b[:-1], b[1:]):
        if c - a > 2: runs.append((s * step, (a + 1) * step)); s = c
    runs.append((s * step, (b[-1] + 1) * step))
    return runs
armpit = None
for z in np.arange(0.86 * H, 0.45 * H, -0.004 * H):
    sl = co[np.abs(co[:, 2] - z) < 0.004 * H]
    r = intervals(sl[:, 0], 0.01 * H)
    if len(r) >= 3 and r[0][1] < -0.04 * H and r[-1][0] > 0.04 * H:
        armpit = float(z); break
k = armpit / 1.38 if armpit else H / 1.85
print("LANDMARKS H", round(H, 3), "armpit", armpit and round(armpit, 3), "k", round(k, 3))

def T(x, y, z):  # three offset (x k) -> Blender
    return Vector((x * k, -z * k, y * k))
J = {"root": Vector((0, 0, 0))}
J["hips"] = J["root"] + T(0, 0.98, 0); J["spine"] = J["hips"] + T(0, 0.12, 0); J["chest"] = J["spine"] + T(0, 0.22, 0)
J["head"] = J["chest"] + T(0, 0.27, 0)
for s, sx in (("L", 1), ("R", -1)):
    J["thigh" + s] = J["hips"] + T(0.11 * sx, -0.04, 0); J["shin" + s] = J["thigh" + s] + T(0, -0.45, 0)
J["tail0"] = J["chest"] + T(0, 0.12, -0.15); J["tail1"] = J["tail0"] + T(0, -0.32, 0); J["tail2"] = J["tail1"] + T(0, -0.32, 0)
J["hair"] = J["head"] + T(0, 0.12, -0.07)
shoulder_z = J["chest"].z + 0.15 * k
arm_dir = {}
for s, sx in (("L", 1), ("R", -1)):
    pts = co[(co[:, 0] * sx > 0.2 * k) & (co[:, 2] < (armpit or shoulder_z) - 0.02 * k) & (co[:, 2] > J["hips"].z - 0.1 * k)]
    d = Vector((0.5 * sx, 0, -0.87))
    sx0 = 0.25 * k
    if len(pts) > 50:
        cen = []
        for z in np.linspace(pts[:, 2].min(), pts[:, 2].max(), 12):
            q = pts[np.abs(pts[:, 2] - z) < 0.03 * k]
            if len(q) > 5:
                # the arm is the outermost blob of the slice
                q = q[q[:, 0] * sx > np.percentile(q[:, 0] * sx, 40)]
                cen.append(q.mean(axis=0))
        if len(cen) >= 4:
            cen = np.array(cen); m = cen.mean(axis=0)
            u = np.linalg.svd(cen - m)[2][0]
            if u[2] > 0: u = -u
            d = Vector(u).normalized()
            if d.z > -0.5: d = Vector((0.5 * sx, 0, -0.87))  # not an arm hanging down: fall back to a 30 degree A-pose
            t = (shoulder_z - m[2]) / d.z
            sx0 = max(0.15 * k, min(0.35 * k, abs(m[0] + d.x * t)))
    arm_dir[s] = d
    J["uArm" + s] = Vector((sx0 * sx, 0, shoulder_z)); J["fArm" + s] = J["uArm" + s] + d * 0.30 * k; J["hand" + s] = J["fArm" + s] + d * 0.26 * k
    print("ARM", s, "angle from down", round(math.degrees(math.acos(max(-1, min(1, -d.z)))), 1))
TIP = {"head": J["head"] + Vector((0, 0, 0.22 * k)), "handL": J["handL"] + arm_dir["L"] * 0.14 * k, "handR": J["handR"] + arm_dir["R"] * 0.14 * k,
       "shinL": J["shinL"] + T(0, -0.41, 0), "shinR": J["shinR"] + T(0, -0.41, 0), "tail2": J["tail2"] + T(0, -0.3, 0), "hair": J["hair"] + T(0, 0, -0.15),
       "root": Vector((0, 0, 0.12 * k))}
CHILD = {"hips": "spine", "spine": "chest", "chest": "head", "uArmL": "fArmL", "fArmL": "handL", "uArmR": "fArmR", "fArmR": "handR",
         "thighL": "shinL", "thighR": "shinR", "tail0": "tail1", "tail1": "tail2"}

# ---- 2. armature + weights
arm_data = bpy.data.armatures.new("rig"); arm = bpy.data.objects.new("rig", arm_data); bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="EDIT")
order = ["root", "hips", "spine", "chest", "head", "uArmL", "fArmL", "handL", "uArmR", "fArmR", "handR", "thighL", "shinL", "thighR", "shinR", "tail0", "tail1", "tail2", "hair"]
for name in order:
    eb = arm_data.edit_bones.new(name); eb.head = J[name]
    eb.tail = J[CHILD[name]] if name in CHILD else TIP[name]
    if (eb.tail - eb.head).length < 1e-3: eb.tail = eb.head + Vector((0, 0, 0.05 * k))
    eb.roll = 0; eb.use_deform = name in DEFORM
    if name in PARENT: eb.parent = arm_data.edit_bones[PARENT[name]]
bpy.ops.object.mode_set(mode="OBJECT")

def select_only(*objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[-1]

def coverage(obj):
    return sum(1 for v in obj.data.vertices if sum(g.weight for g in v.groups) > 1e-4) / max(1, len(obj.data.vertices))

# heat weights on a watertight voxel proxy (generated meshes have open seams and islands the heat solve rejects), then transferred
proxy = mesh.copy(); proxy.data = mesh.data.copy(); proxy.name = "proxy"; bpy.context.scene.collection.objects.link(proxy)
proxy.vertex_groups.clear()
# weld first: some generators export every triangle with its own vertices, which the voxel remesh cannot close
select_only(proxy); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=0.0008 * k); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode="OBJECT")
rm = proxy.modifiers.new("rm", "REMESH"); rm.mode = "VOXEL"; rm.voxel_size = 0.018 * k; rm.use_smooth_shade = False
select_only(proxy); bpy.ops.object.modifier_apply(modifier="rm")
select_only(proxy, arm, active=arm); bpy.ops.object.parent_set(type="ARMATURE_AUTO")
cov = coverage(proxy)
print("PROXY verts", len(proxy.data.vertices), "heat coverage", round(cov, 3))
mode = "heat"
if cov <= 0.9:
    # the heat solve failed (it does on some generated meshes): distance weights on the connected proxy (3 nearest deforming bone
    # segments, w ~ 1 / d^6), smoothed across its surface so joints blend, then transferred like the heat weights
    mode = "distance+smooth"
    proxy.vertex_groups.clear()
    pn = len(proxy.data.vertices); pco = np.empty(pn * 3, np.float32); proxy.data.vertices.foreach_get("co", pco); pco = pco.reshape(-1, 3)
    pco = (np.array(proxy.matrix_world)[:3, :3] @ pco.T).T + np.array(proxy.matrix_world)[:3, 3]
    segs = [(b.name, np.array(b.head_local), np.array(b.tail_local)) for b in arm_data.bones if b.use_deform]
    dist = []
    for nm, a, b in segs:
        ab = b - a; t = np.clip(((pco - a) @ ab) / max(1e-9, ab @ ab), 0, 1); dist.append(np.linalg.norm(a + t[:, None] * ab - pco, axis=1))
    dist = np.stack(dist, 1); w = 1 / (dist ** 6 + 1e-9)
    cut = np.sort(w, 1)[:, -3][:, None]; w = np.where(w >= cut, w, 0); w /= w.sum(1, keepdims=True)
    for j, (nm, a, b) in enumerate(segs):
        vg = proxy.vertex_groups.new(name=nm)
        for i in np.nonzero(w[:, j] > 1e-3)[0]: vg.add([int(i)], float(w[i, j]), "REPLACE")
    select_only(proxy); bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=12, expand=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
dt = mesh.modifiers.new("dt", "DATA_TRANSFER"); dt.object = proxy; dt.use_vert_data = True; dt.data_types_verts = {"VGROUP_WEIGHTS"}
dt.vert_mapping = "POLYINTERP_NEAREST"; dt.layers_vgroup_select_src = "ALL"; dt.layers_vgroup_select_dst = "NAME"
select_only(mesh); bpy.ops.object.datalayout_transfer(modifier="dt"); bpy.ops.object.modifier_apply(modifier="dt")
bpy.data.objects.remove(proxy, do_unlink=True)
# anything still empty goes to the nearest deforming bone
empty = [v.index for v in mesh.data.vertices if sum(g.weight for g in v.groups) < 1e-4]
if empty:
    segs = [(b.name, Vector(b.head_local), Vector(b.tail_local)) for b in arm_data.bones if b.use_deform]
    for i in empty:
        p = Vector(co[i]); best, bd = None, 1e9
        for nm, a, b in segs:
            ab = b - a; t = max(0, min(1, (p - a).dot(ab) / max(1e-9, ab.length_squared))); dd = (a + ab * t - p).length
            if dd < bd: best, bd = nm, dd
        vg = mesh.vertex_groups.get(best) or mesh.vertex_groups.new(name=best); vg.add([i], 1.0, "REPLACE")
select_only(mesh, arm, active=arm); bpy.ops.object.parent_set(type="ARMATURE")
print("WEIGHTS mode", mode, "groups", len(mesh.vertex_groups), "empty after", len(empty), "of", n)
bpy.context.view_layer.objects.active = mesh
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)

# ---- 3. animation
data = json.load(open(CLIPS)); fps = data["fps"]; bones = data["bones"]; PL = data["pl"]; NB = len(bones)
R_Y, R_Z, R_S, R_P, R_YAW, R_ROLL = NB * 3, NB * 3 + 1, NB * 3 + 2, NB * 3 + 3, NB * 3 + 4, NB * 3 + 5
clips = data["families"][FAM]
bpy.context.scene.render.fps = fps
def eul_yxz(x, y, z):  # three.js Euler order 'YXZ' -> matrix Ry Rx Rz
    return Matrix.Rotation(y, 3, "Y") @ Matrix.Rotation(x, 3, "X") @ Matrix.Rotation(z, 3, "Z")
down3 = Vector((0, -1, 0))
REST3 = {nm: Matrix.Identity(3) for nm in order}
for s in ("L", "R"):
    d3 = CT @ arm_dir[s]  # Blender -> three
    q = down3.rotation_difference(d3).to_matrix()
    for nm in ("uArm" + s, "fArm" + s, "hand" + s): REST3[nm] = q
RB = {b.name: (arm.matrix_world.to_3x3() @ b.matrix_local.to_3x3()).normalized() for b in arm_data.bones}
idx = {nm: i for i, nm in enumerate(bones)}
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="POSE")
for pb in arm.pose.bones: pb.rotation_mode = "QUATERNION"
arm.animation_data_create()
for cname, clip in clips.items():
    act = bpy.data.actions.new(cname); act.use_fake_user = True; arm.animation_data.action = act
    prevq = {}
    for fi, o in enumerate(clip["frames"]):
        W = {"root": eul_yxz(o[R_P], o[R_YAW], o[R_ROLL])}
        for nm in order[1:]:
            i = idx[nm]; W[nm] = W[PARENT[nm]] @ eul_yxz(o[i * 3], o[i * 3 + 1], o[i * 3 + 2])
        D = {nm: C @ (W[nm] @ REST3[nm].inverted()) @ CT for nm in order}
        for nm in order:
            pb = arm.pose.bones[nm]; rb = RB[nm]
            L = rb.inverted() @ (D[nm] if nm == "root" else D[PARENT[nm]].inverted() @ D[nm]) @ rb
            q = L.to_quaternion()
            if nm in prevq and q.dot(prevq[nm]) < 0: q.negate()
            prevq[nm] = q; pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=fi + 1)
            if nm == "root":
                st = o[R_S] or 1
                pb.location = rb.inverted() @ Vector((0, -o[R_Z] * k, o[R_Y] * k))
                sb = Vector((1 / math.sqrt(st), st, 1 / math.sqrt(st)))  # Blender x, y (the facing axis), z
                pb.scale = Vector(tuple(abs(rb.col[a].x) * sb.x + abs(rb.col[a].y) * sb.y + abs(rb.col[a].z) * sb.z for a in range(3)))
                pb.keyframe_insert("location", frame=fi + 1); pb.keyframe_insert("scale", frame=fi + 1)
    print("CLIP", cname, len(clip["frames"]), "frames", "loop" if clip["loop"] else "once")
arm.animation_data.action = bpy.data.actions["idle"]
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.export_scene.gltf(filepath=DST, export_format="GLB", export_image_format="WEBP", export_yup=True, export_skins=True, export_def_bones=False,
                          export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True, export_frame_step=1,
                          export_optimize_animation_size=True, export_apply=False)
print("EXPORTED", DST)

# ---- 4. a preview strip: idle, run, strike2, cast, death (3/4 front, Cycles on the GPU)
if PNG:
    sc = bpy.context.scene; sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for dt in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = dt; prefs.get_devices()
            if any(d.type == dt for d in prefs.devices): break
        except Exception: pass
    for d in prefs.devices: d.use = d.type != "CPU"
    sc.cycles.device = "GPU"; sc.cycles.samples = 32; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 420, 560
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.42, 0.4, 0.44, 1)
    for nm, rot, e in (("key", (0.95, 0, -0.6), 3.5), ("rim", (1.0, 0, 2.9), 2.0)):
        l = bpy.data.lights.new(nm, "SUN"); l.energy = e; lo = bpy.data.objects.new(nm, l); lo.rotation_euler = rot; sc.collection.objects.link(lo)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = H * 1.35
    tgt = Vector((0, 0, H * 0.5)); a = math.radians(30); cam.location = (math.sin(a) * H * 4, -math.cos(a) * H * 4, H * 1.2)
    cam.rotation_euler = (tgt - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
    shots = [("idle", 0.0), ("run", 0.25), ("strike2", 0.6), ("cast", 0.6), ("death", 1.0)]
    files = []
    for cn, u in shots:
        if cn not in bpy.data.actions: continue
        act = bpy.data.actions[cn]; arm.animation_data.action = act
        f0, f1 = act.frame_range; sc.frame_set(int(round(f0 + (f1 - f0) * u)))
        f = f"/tmp/rig_{FAM}_{cn}.png"; sc.render.filepath = f; bpy.ops.render.render(write_still=True); files.append(f)
    imgs = [bpy.data.images.load(f) for f in files]; Wd, Hd = 420, 560
    out = bpy.data.images.new("strip", Wd * len(imgs), Hd); px = np.zeros((Hd, Wd * len(imgs), 4), np.float32)
    for j, im in enumerate(imgs): px[:, j * Wd:(j + 1) * Wd] = np.array(im.pixels[:], np.float32).reshape(Hd, Wd, 4)
    out.pixels = px.ravel().tolist(); out.filepath_raw = PNG; out.file_format = "PNG"; out.save(); print("PREVIEW", PNG)
