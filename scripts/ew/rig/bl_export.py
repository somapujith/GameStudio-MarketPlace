# Eternal Wars (RIG): a character rig (.blend, bl_build.py + any actions an animator added or edited) -> the game's GLB (before
# meshopt; export.mjs runs this and then compresses). Headless:
#   blender -b --factory-startup -P bl_export.py -- <kind>.blend <out.glb> [--kinds kinds.json] [--paint <dir>] [--map taunt=special,...]
#           [--only idle,run,...] [--skip a,b]
# What goes in: the game skeleton ("skeleton", deform bones + root, tail0-2, hair*, weapons) and the mesh; one material with the base
# colour only (WEBP; the painted texture <paint>/<kind>-color.png wins when it exists); every action of the control rig whose name
# does not start with "_" (WIP), each baked onto the skeleton at 60 fps and named after the action (--map renames: an action tried
# in the game under a clip name it already plays). The control rig, its widgets and the metarig stay out.
# The root's scale is the squash / stretch channel: baked separately (the rig's other controls without it) and written on the root.
import bpy, sys, os, json, math, addon_utils
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:]
BLEND, DST = argv[0], argv[1]
A = {}
i = 2
while i < len(argv):
    A[argv[i].lstrip("-")] = argv[i + 1]
    i += 2
addon_utils.enable("rigify", default_set=True)
bpy.ops.wm.open_mainfile(filepath=BLEND, load_ui=False, use_scripts=True)
from bpy_extras import anim_utils  # noqa: E402

SC = bpy.context.scene
KIND = SC["ew_kind"]
rig = bpy.data.objects[f"{KIND}_rig"]
game = bpy.data.objects["skeleton"]
mesh = bpy.data.objects[KIND]
for o in (rig, game, mesh):
    o.hide_set(False)
    o.hide_viewport = False
SC.render.fps = 60
MAP = dict(kv.split("=") for kv in A["map"].split(",")) if A.get("map") else {}
ONLY = set(A["only"].split(",")) if A.get("only") else None
SKIP = set(A["skip"].split(",")) if A.get("skip") else set()


def slot_bag(act):
    try:
        return anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
    except Exception:
        return None


def is_rig_action(act):
    bag = slot_bag(act)
    if bag is None or not len(bag.fcurves):
        return False
    return any(fc.data_path.startswith("pose.bones[") and fc.data_path.split('"')[1] in rig.pose.bones for fc in bag.fcurves)


acts = [a for a in bpy.data.actions if is_rig_action(a) and not a.name.startswith("_") and (ONLY is None or a.name in ONLY) and a.name not in SKIP]
if not acts:
    raise SystemExit("no actions to export")
rig.animation_data_create()
game.animation_data_create()
mesh.hide_viewport = True
opts = anim_utils.BakeOptions(only_selected=False, do_pose=True, do_object=False, do_visual_keying=True, do_constraint_clear=False,
                              do_parents_clear=False, do_clean=False, do_location=True, do_rotation=True, do_scale=True, do_bbone=False,
                              do_custom_props=False)
baked = []
for act in acts:
    rig.animation_data.action = act
    rig.animation_data.action_slot = act.slots[0]
    bag = slot_bag(act)
    squash = {}
    for fc in bag.fcurves:
        if fc.data_path == 'pose.bones["root"].scale':
            squash[fc.array_index] = fc
            fc.mute = True
    f0, f1 = (int(math.floor(act.frame_range[0])), int(math.ceil(act.frame_range[1])))
    if act.use_frame_range:
        f0, f1 = int(act.frame_start), int(act.frame_end)
    name = MAP.get(act.name, act.name)
    game.animation_data.action = None
    out = bpy.data.actions.new("__bake_" + name)
    anim_utils.bake_action_objects([(game, out)], frames=range(f0, f1 + 1), bake_options=opts)
    for fc in squash.values():
        fc.mute = False
    # the squash: the rig root's scale, per frame, on the game root (same rest frame)
    obag = slot_bag(out)
    for fc in obag.fcurves:
        if fc.data_path == 'pose.bones["root"].scale' and fc.array_index in squash:
            src = squash[fc.array_index]
            n = len(fc.keyframe_points)
            co = np.empty(n * 2)
            fc.keyframe_points.foreach_get("co", co)
            co[1::2] = [src.evaluate(f) for f in co[0::2]]
            fc.keyframe_points.foreach_set("co", co)
            fc.update()
    baked.append((name, out, f1 - f0 + 1, act.name))
    print("BAKED", act.name, "->", name, f1 - f0 + 1, "frames")

# only the baked clips leave; the skeleton loses its constraints (the exporter samples the scene: the baked actions must drive it)
keep = {b[1] for b in baked}
for a in list(bpy.data.actions):
    if a not in keep:
        bpy.data.actions.remove(a)
for name, out, n, src in baked:
    out.name = name
    out.use_fake_user = True
for pb in game.pose.bones:
    for c in list(pb.constraints):
        pb.constraints.remove(c)
game.animation_data.action = bpy.data.actions[baked[0][0]] if baked else None
rig.animation_data.action = None
mesh.hide_viewport = False

# texture: the painted map when it exists (same UVs), sized and treated per kinds.json
cfg = json.load(open(A.get("kinds", os.path.join(HERE, "kinds.json"))))
kc = cfg["kinds"].get(KIND, {})
mat = mesh.data.materials[0]
tex = mat.node_tree.nodes.get("BaseColor")
paint_dir = A.get("paint", "A:/Coding/Projects/GameHub/assets-source/eternal-wars/characters/painted")
paint = os.path.join(paint_dir, f"{KIND}-color.png")
painted = os.path.exists(paint) and A.get("paint") != "-"
if painted:
    img = bpy.data.images.load(paint)
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    tc = {**cfg.get("texture", {}), **(kc.get("painted") or {})}
else:
    img = tex.image
    tc = {**cfg.get("texture", {}), "size": (kc.get("painted") or {}).get("size", cfg.get("texture", {}).get("size", 1024))}
size = int(tc.get("size", 1024))
if img.size[0] != size:
    img.scale(size, size)
px = np.array(img.pixels[:], np.float32).reshape(size, size, 4)
rgb = px[..., :3]
amt, sig = float(tc.get("sharpen", 0.0)), float(tc.get("sigma", 1.2))
if amt > 0:
    rad = int(math.ceil(sig * 3))
    ker = np.exp(-0.5 * (np.arange(-rad, rad + 1) / sig) ** 2)
    ker /= ker.sum()
    blur = sum(w * np.roll(rgb, o, axis=0) for o, w in zip(range(-rad, rad + 1), ker))
    blur = sum(w * np.roll(blur, o, axis=1) for o, w in zip(range(-rad, rad + 1), ker))
    rgb = rgb + amt * (rgb - blur)
sat = float(tc.get("saturation", 1.0))
lum = (rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
rgb = lum + (rgb - lum) * sat
px[..., :3] = np.clip(rgb, 0, 1)
px[..., 3] = 1
img.pixels.foreach_set(px.ravel())
img.update()
img.pack()
img.name = f"{KIND}-color"
mat.name = f"{KIND}-paint"
print("TEXTURE", "painted" if painted else "generated", size, "sharpen", amt, "sat", sat)

bpy.ops.object.select_all(action="DESELECT")
game.select_set(True)
mesh.select_set(True)
bpy.context.view_layer.objects.active = game
o = dict(filepath=os.path.abspath(DST), export_format="GLB", use_selection=True, export_image_format="WEBP",
         export_image_quality=int(tc.get("quality", 86)), export_yup=True, export_skins=True, export_def_bones=False,
         export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True, export_frame_step=1,
         export_optimize_animation_size=True, export_apply=False, export_tangents=False, export_cameras=False, export_lights=False,
         export_extras=False, export_morph=False)
bpy.ops.export_scene.gltf(**o)
print("EXPORTED", DST, os.path.getsize(DST), "bytes;", len(baked), "clips:", ", ".join(f"{n}({c})" for n, _, c, _ in baked))
print("SKELETON", len(game.data.bones), "bones:", " ".join(b.name for b in game.data.bones))
