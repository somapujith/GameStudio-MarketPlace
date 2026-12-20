# Eternal Wars (RIG): a custom action made with the control rig, the way an animator would block it: key poses on the FK / torso /
# head controls, Bezier in-betweens. The prince's taunt: a dip, the sword arm sweeps up overhead, chest out and chin up, the free fist
# to the heart, a hold, and back to his guard. Saved into the rig file as the action "taunt" (export it like any clip; in the game
# under a clip name it already plays: node scripts/ew/rig/export.mjs --map taunt=special prince).
#   blender -b --factory-startup -P bl_taunt.py -- <kind>.blend [frames=90]
import bpy, sys, math, addon_utils
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
BLEND = argv[0]
N = int(argv[1]) if len(argv) > 1 else 90
addon_utils.enable("rigify", default_set=True)
bpy.ops.wm.open_mainfile(filepath=BLEND, load_ui=False, use_scripts=True)
SC = bpy.context.scene
bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups next to the deliverables
KIND = SC["ew_kind"]
k = float(SC["ew_k"])
rig = bpy.data.objects[f"{KIND}_rig"]
P = rig.pose.bones
for o in bpy.data.objects:
    o.hide_set(False)


def upd():
    bpy.context.view_layer.update()


# the base: the first frame of idle (his guard: the sword hand closed on the grip)
idle = bpy.data.actions["idle"]
rig.animation_data.action = idle
rig.animation_data.action_slot = idle.slots[0]
SC.frame_set(1)
BASE = {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy(), pb.rotation_euler.copy(), pb.scale.copy()) for pb in P}
rig.animation_data.action = None
old = bpy.data.actions.get("taunt")
if old:
    bpy.data.actions.remove(old)
act = bpy.data.actions.new("taunt")
rig.animation_data.action = act


def base():
    for pb in P:
        l, q, e, s = BASE[pb.name]
        pb.location, pb.rotation_quaternion, pb.rotation_euler, pb.scale = l, q, e, s
        if "IK_FK" in pb.keys():
            pb["IK_FK"] = 1.0
    upd()


def turn_world(name, R):
    pb = P[name]
    M = pb.matrix.copy()
    hd = M.translation.copy()
    pb.matrix = Matrix.Translation(hd) @ R.to_4x4() @ Matrix.Translation(-hd) @ M
    upd()


def aim(name, d):
    pb = P[name]
    cur = (pb.matrix.to_3x3() @ Vector((0, 1, 0))).normalized()
    turn_world(name, cur.rotation_difference(Vector(d).normalized()).to_matrix())


def rot(name, deg, axis):
    turn_world(name, Matrix.Rotation(math.radians(deg), 3, axis))


TOUCH = ["torso", "hips", "spine_fk.001", "spine_fk.002", "spine_fk.003", "neck", "head",
         "shoulder.L", "shoulder.R", "upper_arm_fk.L", "forearm_fk.L", "hand_fk.L", "upper_arm_fk.R", "forearm_fk.R", "hand_fk.R",
         "thigh_fk.L", "shin_fk.L", "foot_fk.L", "thigh_fk.R", "shin_fk.R", "foot_fk.R"]
for s in "LR":
    for f in ("thumb", "f_index", "f_middle"):
        TOUCH += [f"{f}.0{i}.{s}" for i in (1, 2, 3)]
TOUCH = [n for n in TOUCH if n in P]


def key(frame):
    for n in TOUCH:
        pb = P[n]
        pb.keyframe_insert("location", frame=frame, group=n)
        if pb.rotation_mode == "QUATERNION":
            pb.keyframe_insert("rotation_quaternion", frame=frame, group=n)
        else:
            pb.keyframe_insert("rotation_euler", frame=frame, group=n)
    for pb in P:
        if "IK_FK" in pb.keys():
            pb.keyframe_insert('["IK_FK"]', frame=frame, group=pb.name)


def dip():
    """Anticipation: sink, curl in, the sword arm drawn down and back, chin down."""
    P["torso"].location.z -= 0.035 * k
    upd()
    for n in ("spine_fk.001", "spine_fk.002"):
        rot(n, 7, "X")  # (+X tips a bone that points up toward the front, -Y)
    rot("head", 12, "X")
    aim("upper_arm_fk.R", (-0.35, 0.45, -0.82))
    aim("forearm_fk.R", (-0.2, 0.2, -0.96))
    aim("upper_arm_fk.L", (0.4, -0.2, -0.9))
    for s, sx in (("L", 1), ("R", -1)):
        aim(f"thigh_fk.{s}", (0.12 * sx, -0.2, -0.97))
        aim(f"shin_fk.{s}", (0.05 * sx, 0.15, -0.99))


def raised(extra=0.0):
    """The sword up: arm straight overhead, chest arched, chin up, the left fist on the heart."""
    P["torso"].location.z += 0.012 * k
    upd()
    for n in ("spine_fk.001", "spine_fk.002", "spine_fk.003"):
        rot(n, -(6 + extra), "X")
    rot("spine_fk.003", 10, "Z")
    rot("head", -(14 + extra), "X")
    rot("head", -10, "Z")
    aim("upper_arm_fk.R", (-0.22, 0.05, 0.97))
    aim("forearm_fk.R", (-0.12, -0.05, 0.99))
    aim("hand_fk.R", (-0.05, -0.25, 0.97))
    aim("upper_arm_fk.L", (0.35, -0.55, -0.75))
    aim("forearm_fk.L", (-0.85, -0.45, 0.25))
    aim("hand_fk.L", (-0.9, -0.1, 0.4))
    for f in ("thumb", "f_index", "f_middle"):
        for i in (1, 2, 3):
            n = f"{f}.0{i}.L"
            if n in P:
                pb = P[n]
                ax = pb.matrix.to_3x3() @ Vector((1, 0, 0))
                turn_world(n, Matrix.Rotation(math.radians(55 if f != "thumb" else 25), 3, ax))
    for s, sx in (("L", 1), ("R", -1)):
        aim(f"thigh_fk.{s}", (0.16 * sx, 0.02, -0.99))


frames = [1, round(N * 0.22), round(N * 0.45), round(N * 0.75), round(N * 0.9), N]
base()
key(frames[0])
base()
dip()
key(frames[1])
base()
raised()
key(frames[2])
base()
raised(extra=3)
key(frames[3])
base()
dip()
for n in ("spine_fk.001", "spine_fk.002"):
    rot(n, -4, "X")
key(frames[4])
base()
key(frames[5])
act.use_fake_user = True
act["ew_clip"] = "taunt"
act["ew_loop"] = False
rig.animation_data.action = act
rig.animation_data.action_slot = act.slots[0]
SC.frame_start, SC.frame_end = 1, N
bpy.ops.wm.save_mainfile(filepath=BLEND, compress=True)
print("TAUNT", KIND, N, "frames, keys at", frames, "on", len(TOUCH), "controls")
