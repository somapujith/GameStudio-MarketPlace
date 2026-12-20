# Eternal Wars (RIG): proof renders of a character rig (.blend from bl_build.py). Headless:
#   blender -b --factory-startup -P bl_render.py -- <kind>.blend <out dir> [sheets: skeleton,controls,weights,poses,clips]
# <kind>-skeleton.png  the game deform skeleton over the mesh (front, side, back, a hand close-up)
# <kind>-controls.png  the Rigify control rig's widgets over the mesh (IK, FK, torso, fingers, weapons, hair / cloth)
# <kind>-weights.png   the skin weights (a colour per bone, blended by weight)
# <kind>-poses.png     extreme poses through the controls: deep squat, arms overhead, 90 degree elbows and knee, twist
# <kind>-clips.png     game clips played by the control rig (idle, run, strike, cast, death)
import bpy, sys, os, json, math, colorsys, addon_utils
import numpy as np
from mathutils import Vector, Matrix, Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import blutil as U

argv = sys.argv[sys.argv.index("--") + 1:]
BLEND, OUT = argv[0], argv[1]
WANT = set((argv[2] if len(argv) > 2 else "skeleton,controls,weights,poses,clips").split(","))
addon_utils.enable("rigify", default_set=True)
bpy.ops.wm.open_mainfile(filepath=BLEND)
SC = bpy.context.scene
KIND = SC["ew_kind"]
k = float(SC["ew_k"])
rig = bpy.data.objects[f"{KIND}_rig"]
game = bpy.data.objects["skeleton"]
mesh = bpy.data.objects[KIND]
for o in (rig, game, mesh):
    o.hide_set(False)
os.makedirs(OUT, exist_ok=True)
H = max((v.co.z for v in mesh.data.vertices)) + 0.02
W, HH = 520, 680
TMP = os.path.join(OUT, "_tmp")
os.makedirs(TMP, exist_ok=True)
rig.data.pose_position = "POSE"
for mo in bpy.data.objects:
    if mo.name.startswith("metarig"):
        mo.hide_render = True
for o in SC.objects:
    if o.type == "ARMATURE":
        o.hide_render = True
    if o.name.startswith("WGT"):
        o.hide_render = True


def set_action(name):
    act = bpy.data.actions.get(name) if name else None
    rig.animation_data.action = act
    if act is not None:
        try:
            rig.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
    return act


def rest_pose():
    set_action(None)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
        for key in ("IK_FK",):
            if key in pb.keys():
                pb[key] = 1.0
    bpy.context.view_layer.update()


def shoot(name, yaw, pitch=0.05, scale=1.12, target=None, h=None):
    U.camera(h or H, yaw, pitch=pitch, scale=scale, target=target)
    return U.render_to(os.path.join(TMP, name + ".png"))


def over(base_png, top_png, out_png, dim=0.55):
    """Composite a transparent top layer over a dimmed base (bones drawn on top of the mesh)."""
    a = bpy.data.images.load(base_png)
    b = bpy.data.images.load(top_png)
    w, h = a.size
    pa = np.array(a.pixels[:], np.float32).reshape(h, w, 4)
    pb = np.array(b.pixels[:], np.float32).reshape(h, w, 4)
    pa[..., :3] = pa[..., :3] * dim + (1 - dim) * np.array([0.13, 0.13, 0.16])
    al = pb[..., 3:4]
    pa[..., :3] = pa[..., :3] * (1 - al) + pb[..., :3] * al
    pa[..., 3] = 1
    o = bpy.data.images.new("ov", w, h)
    o.pixels.foreach_set(pa.ravel())
    o.filepath_raw = out_png
    o.file_format = "PNG"
    o.save()
    for im in (a, b, o):
        bpy.data.images.remove(im)
    os.remove(base_png)
    os.remove(top_png)
    return out_png


def bone_glyphs(arm, name, color_of, radius_scale=0.1):
    """Octahedral bone shapes (Blender's own bone display) at the evaluated pose of an armature, as one mesh."""
    import bmesh
    bm = bmesh.new()
    cols = []
    for pb in arm.pose.bones:
        c = color_of(pb)
        if c is None:
            continue
        M = arm.matrix_world @ pb.matrix
        L = pb.bone.length
        r = min(L * radius_scale, 0.025 * k)
        pts = [Vector((0, 0, 0)), Vector((r, r * 1.0, 0)), Vector((0, r, r)), Vector((-r, r, 0)), Vector((0, r, -r)), Vector((0, L, 0))]
        vs = [bm.verts.new(M @ p) for p in pts]
        for a, b, cc in ((0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1), (5, 2, 1), (5, 3, 2), (5, 4, 3), (5, 1, 4)):
            bm.faces.new((vs[a], vs[b], vs[cc]))
            cols.append(c)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ca = me.color_attributes.new("col", "FLOAT_COLOR", "CORNER")
    data = np.repeat(np.array(cols, np.float32), 3, axis=0)
    ca.data.foreach_set("color", data.ravel())
    ob = bpy.data.objects.new(name, me)
    SC.collection.objects.link(ob)
    return ob


def region_color(n):
    if n.startswith(("thumb", "index", "fingers")):
        return (1.0, 0.85, 0.2, 1)
    if n.startswith("weapon"):
        return (1.0, 1.0, 1.0, 1)
    if n.endswith("_twist"):
        return (0.2, 1.0, 0.6, 1)
    if n.startswith(("tail", "hair")):
        return (0.85, 0.4, 1.0, 1)
    if n[-1:] == "L" and not n.startswith("spine"):
        return (0.25, 0.75, 1.0, 1)
    if n[-1:] == "R" and not n.startswith("chest"):
        return (1.0, 0.35, 0.3, 1)
    return (1.0, 0.6, 0.15, 1)


def layered(prefix, yaw, glyph_obj, pitch=0.05, scale=1.12, target=None, h=None):
    """Mesh pass + glyph pass (transparent), composited: the glyphs read on top of the mesh."""
    glyph_obj.hide_render = True
    mesh.hide_render = False
    SC.render.film_transparent = False
    base = shoot(prefix + "_m", yaw, pitch, scale, target, h)
    glyph_obj.hide_render = False
    mesh.hide_render = True
    SC.render.film_transparent = True
    top = shoot(prefix + "_g", yaw, pitch, scale, target, h)
    SC.render.film_transparent = False
    mesh.hide_render = False
    return over(base, top, os.path.join(TMP, prefix + ".png"))


def textured():
    sh = SC.display.shading
    sh.light = "STUDIO"
    sh.color_type = "TEXTURE"


U.setup_render(w=W, h=HH)
textured()
SC.display.shading.show_cavity = True
SC.display.shading.cavity_type = "WORLD"
rest_pose()
sheets = []

# ------------------------------------------------------------------ skeleton
if "skeleton" in WANT:
    g = bone_glyphs(game, "glyph_game", lambda pb: None if pb.name == "root" else region_color(pb.name), 0.12)
    gm = U.material("glyph", (1, 1, 1, 1))
    g.data.materials.append(gm)
    files = []
    for i, yaw in enumerate((0, 90, 180)):
        SC.display.shading.color_type = "TEXTURE"
        mesh.hide_render = False
        g.hide_render = True
        SC.render.film_transparent = False
        base = shoot(f"sk{i}m", yaw, 0.03)
        g.hide_render = False
        mesh.hide_render = True
        SC.render.film_transparent = True
        SC.display.shading.color_type = "VERTEX"
        top = shoot(f"sk{i}g", yaw, 0.03)
        files.append(over(base, top, os.path.join(TMP, f"sk{i}.png")))
    # the right hand, close
    hand = game.pose.bones["handR"]
    tgt = game.matrix_world @ (hand.head + (hand.tail - hand.head) * 1.4)
    SC.display.shading.color_type = "TEXTURE"
    mesh.hide_render = False
    g.hide_render = True
    SC.render.film_transparent = False
    base = shoot("sk3m", 300, 0.15, 1.0, tgt, 0.42 * k)
    g.hide_render = False
    mesh.hide_render = True
    SC.render.film_transparent = True
    SC.display.shading.color_type = "VERTEX"
    top = shoot("sk3g", 300, 0.15, 1.0, tgt, 0.42 * k)
    files.append(over(base, top, os.path.join(TMP, "sk3.png"), dim=0.4))
    SC.render.film_transparent = False
    mesh.hide_render = False
    bpy.data.objects.remove(g, do_unlink=True)
    textured()
    sheets.append(U.sheet(files, os.path.join(OUT, f"{KIND}-skeleton.png"), 4))

# ------------------------------------------------------------------ controls (Rigify widgets as tubes)
def widget_curves(arm, keep):
    objs = []
    for pb in arm.pose.bones:
        if not pb.custom_shape or not keep(pb):
            continue
        src = pb.custom_shape
        ref = pb.custom_shape_transform or pb
        M = arm.matrix_world @ ref.matrix
        sc = Vector(pb.custom_shape_scale_xyz)
        if pb.use_custom_shape_bone_size:
            sc *= pb.bone.length
        M = M @ Matrix.Translation(pb.custom_shape_translation) @ pb.custom_shape_rotation_euler.to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
        me = src.data.copy()
        me.transform(M)
        ob = bpy.data.objects.new("vis_" + pb.name, me)
        SC.collection.objects.link(ob)
        col = None
        if pb.color.palette == "CUSTOM":
            col = tuple(pb.color.custom.normal)
        elif pb.bone.color.palette == "CUSTOM":
            col = tuple(pb.bone.color.custom.normal)
        if col is None:
            col = (0.9, 0.9, 0.3)
        ob["col"] = list(col)
        objs.append(ob)
    # edges -> curves with a round bevel (Workbench draws no loose edges)
    U.select_only(*objs)
    bpy.ops.object.convert(target="CURVE")
    for ob in objs:
        if ob.type == "CURVE":
            ob.data.bevel_depth = 0.0045 * k
            ob.data.bevel_resolution = 1
            m = U.material("w%.2f%.2f%.2f" % tuple(ob["col"]), (*ob["col"], 1))
            ob.data.materials.clear()
            ob.data.materials.append(m)
    return objs


if "controls" in WANT:
    rest_pose()
    hidden = {"DEF", "MCH", "ORG"}
    keep = lambda pb: not any(c.name in hidden for c in pb.bone.collections) and not any("Tweak" in c.name for c in pb.bone.collections)
    vis = widget_curves(rig, keep)
    SC.display.shading.color_type = "MATERIAL"
    mesh_mats = list(mesh.data.materials)
    files = []
    for i, yaw in enumerate((0, 35, 90)):
        for ob in vis:
            ob.hide_render = True
        mesh.hide_render = False
        SC.display.shading.color_type = "TEXTURE"
        SC.render.film_transparent = False
        base = shoot(f"ct{i}m", yaw, 0.08)
        for ob in vis:
            ob.hide_render = False
        mesh.hide_render = True
        SC.display.shading.color_type = "MATERIAL"
        SC.render.film_transparent = True
        top = shoot(f"ct{i}g", yaw, 0.08)
        files.append(over(base, top, os.path.join(TMP, f"ct{i}.png"), dim=0.5))
    SC.render.film_transparent = False
    mesh.hide_render = False
    for ob in vis:
        bpy.data.objects.remove(ob, do_unlink=True)
    textured()
    sheets.append(U.sheet(files, os.path.join(OUT, f"{KIND}-controls.png"), 3))

# ------------------------------------------------------------------ weights
if "weights" in WANT:
    rest_pose()
    me = mesh.data
    names = [g.name for g in mesh.vertex_groups]
    rng = np.random.default_rng(3)
    hues = {n: colorsys.hsv_to_rgb((i * 0.618) % 1.0, 0.75, 1.0) for i, n in enumerate(names)}
    col = np.zeros((len(me.vertices), 4), np.float32)
    col[:, 3] = 1
    for v in me.vertices:
        for gg in v.groups:
            col[v.index, :3] += np.array(hues[names[gg.group]]) * gg.weight
    ca = me.color_attributes.new("weights", "FLOAT_COLOR", "POINT")
    ca.data.foreach_set("color", col.ravel())
    me.color_attributes.active_color = ca
    SC.display.shading.color_type = "VERTEX"
    SC.display.shading.light = "FLAT"
    SC.view_settings.view_transform = "Standard"
    files = [shoot(f"wt{i}", yaw, 0.05) for i, yaw in enumerate((0, 90, 180))]
    SC.view_settings.view_transform = "AgX"
    me.color_attributes.remove(ca)
    textured()
    sheets.append(U.sheet(files, os.path.join(OUT, f"{KIND}-weights.png"), 3))

# ------------------------------------------------------------------ extreme poses through the controls
P = rig.pose.bones


def upd():
    bpy.context.view_layer.update()


def turn_world(name, R):
    """Rotate a control about its head by a world rotation R (3x3), keeping its parents."""
    pb = P[name]
    M = pb.matrix.copy()
    hd = M.translation.copy()
    pb.matrix = Matrix.Translation(hd) @ R.to_4x4() @ Matrix.Translation(-hd) @ M
    upd()


def aim(name, d):
    """Swing a control so its bone points along world direction d (shortest arc)."""
    pb = P[name]
    cur = (pb.matrix.to_3x3() @ Vector((0, 1, 0))).normalized()
    turn_world(name, cur.rotation_difference(Vector(d).normalized()).to_matrix())


def twist(name, deg):
    pb = P[name]
    ax = (pb.matrix.to_3x3() @ Vector((0, 1, 0))).normalized()
    turn_world(name, Matrix.Rotation(math.radians(deg), 3, ax))


def ground_feet():
    """Lower the torso until the lower foot touches the floor (FK legs)."""
    upd()
    z = min((game.matrix_world @ game.pose.bones[f"foot{s}"].head).z for s in "LR")
    z0 = min(game.data.bones[f"foot{s}"].head_local.z for s in "LR")
    P["torso"].location.z = 0
    upd()
    tm = P["torso"].matrix.copy()
    tm.translation.z -= (z - z0)
    P["torso"].matrix = tm
    upd()


def pose_squat():
    rest_pose()
    for s in "LR":
        sx = 1 if s == "L" else -1
        aim(f"thigh_fk.{s}", (0.18 * sx, -0.93, -0.32))
        aim(f"shin_fk.{s}", (0.06 * sx, 0.42, -0.9))
        aim(f"foot_fk.{s}", (0.05 * sx, -0.97, -0.25))
        aim(f"upper_arm_fk.{s}", (0.3 * sx, -0.9, -0.2))
        aim(f"forearm_fk.{s}", (0.1 * sx, -0.95, 0.2))
    turn_world("spine_fk.001", Matrix.Rotation(math.radians(-14), 3, "X"))
    turn_world("spine_fk.002", Matrix.Rotation(math.radians(-10), 3, "X"))
    ground_feet()


def pose_overhead():
    rest_pose()
    for s in "LR":
        sx = 1 if s == "L" else -1
        aim(f"upper_arm_fk.{s}", (0.18 * sx, -0.05, 0.98))
        aim(f"forearm_fk.{s}", (0.1 * sx, -0.08, 0.99))
        aim(f"hand_fk.{s}", (0.05 * sx, -0.08, 0.99))


def pose_ninety():
    rest_pose()
    aim("upper_arm_fk.L", (0.05, -0.99, 0.0))
    aim("forearm_fk.L", (0.0, -0.05, 0.99))
    aim("upper_arm_fk.R", (-0.99, 0.0, 0.05))
    aim("forearm_fk.R", (-0.05, -0.99, 0.0))
    aim("thigh_fk.L", (0.05, -0.99, -0.05))
    aim("shin_fk.L", (0.0, 0.05, -0.99))
    aim("foot_fk.L", (0.0, -0.99, -0.1))


def pose_twist():
    rest_pose()
    for n, d in (("spine_fk.001", 15), ("spine_fk.002", 15), ("spine_fk.003", 15)):
        turn_world(n, Matrix.Rotation(math.radians(d), 3, "Z"))
    turn_world("head", Matrix.Rotation(math.radians(-35), 3, "Z"))
    aim("upper_arm_fk.L", (0.85, -0.5, -0.1))
    twist("upper_arm_fk.L", 60)
    aim("forearm_fk.L", (0.5, -0.86, 0.0))
    twist("hand_fk.L", 90)
    aim("upper_arm_fk.R", (-0.4, 0.2, -0.9))
    twist("hand_fk.R", -90)
    aim("thigh_fk.R", (-0.25, 0.1, -0.96))


if "poses" in WANT:
    rest_pose()
    files = []
    for nm, fn in (("squat", pose_squat), ("overhead", pose_overhead), ("ninety", pose_ninety), ("twist", pose_twist)):
        fn()
        for yaw in (25, 100):
            files.append(shoot(f"po_{nm}{yaw}", yaw, 0.12))
    # close-ups: the shoulder overhead, the knee in the squat, the twisted forearm
    pose_overhead()
    sh = game.matrix_world @ game.pose.bones["uArmL"].head
    files.append(shoot("po_c1", 60, 0.1, 1.0, sh, 0.6 * k))
    pose_squat()
    kn = game.matrix_world @ game.pose.bones["shinL"].head
    files.append(shoot("po_c2", 70, 0.1, 1.0, kn, 0.7 * k))
    pose_twist()
    fa = game.matrix_world @ game.pose.bones["fArmL"].head
    files.append(shoot("po_c3", 20, 0.1, 1.0, fa, 0.6 * k))
    pose_ninety()
    el = game.matrix_world @ game.pose.bones["fArmR"].head
    files.append(shoot("po_c4", 330, 0.2, 1.0, el, 0.6 * k))
    rest_pose()
    sheets.append(U.sheet(files, os.path.join(OUT, f"{KIND}-poses.png"), 4))

# ------------------------------------------------------------------ clips through the controls
if "clips" in WANT:
    files = []
    picks = [("idle", 0.0), ("run", 0.25), ("strike2", 0.55), ("cast", 0.6), ("special", 0.5), ("death", 1.0)]
    if bpy.data.actions.get("windup"):
        picks = [("idle", 0.0), ("run", 0.25), ("windup", 0.9), ("attack", 0.6), ("block", 0.5), ("death", 1.0)]
    if bpy.data.actions.get("taunt"):
        picks.append(("taunt", 0.5))
    for cn, u in picks:
        act = set_action(cn)
        if act is None:
            continue
        f0, f1 = act.frame_range
        SC.frame_set(int(round(f0 + (f1 - f0) * u)))
        pc = U.evaluated_coords(mesh)
        lo, hi = pc.min(0), pc.max(0)
        c = (lo + hi) / 2
        files.append(shoot(f"cl_{cn}", 30, 0.1, 1.12, (c[0], c[1], max(c[2], H * 0.5 if cn != "death" else c[2])), max(H, (hi - lo).max())))
    sheets.append(U.sheet(files, os.path.join(OUT, f"{KIND}-clips.png"), len(files)))

try:
    os.rmdir(TMP)
except OSError:
    pass
print("SHEETS", sheets)
