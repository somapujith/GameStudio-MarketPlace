# Blender (headless) on the GPU pod (scripts/ew/pod/): normalise a generated GLB for the game and render a 4-view turntable with Cycles on the GPU.
# blender -b -P bl_process.py -- <in.glb> <out.glb|-> <out.png> <height m> [flip]
import bpy, sys, math, mathutils
argv = sys.argv[sys.argv.index("--") + 1:]
src, dst, png, size = argv[0], argv[1], argv[2], argv[3]; flip = len(argv) > 4 and argv[4] == "flip"
# size: "<m>" or "h<m>" = height, "m<m>" = the largest dimension (wide props, weapons lying down)
by_max = size.startswith("m"); target = float(size.lstrip("hm"))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o != ob: bpy.data.objects.remove(o, do_unlink=True)
bb = [ob.matrix_world @ mathutils.Vector(c) for c in ob.bound_box]
lo = mathutils.Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
hi = mathutils.Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
s = target / max(1e-6, max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) if by_max else hi.z - lo.z)
height = (hi.z - lo.z) * s
frame = max(height, (hi.x - lo.x) * s, (hi.y - lo.y) * s)
ob.location = (-(lo.x + hi.x) / 2 * s, -(lo.y + hi.y) / 2 * s, -lo.z * s)
ob.scale = (s, s, s)
if flip: ob.rotation_euler.z = math.pi
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
print("STATS", ob.name, "tris", sum(len(p.vertices) - 2 for p in me.polygons), "verts", len(me.vertices), "height", round(height, 3))
if dst != "-":
    bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=False, export_image_format="WEBP", export_yup=True, export_apply=True)
# ---- turntable: front (-Y in Blender = the model front after glTF import), 3/4, side, back
sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for dev_type in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = dev_type; prefs.get_devices()
        if any(d.type == dev_type for d in prefs.devices): break
    except Exception: pass
for d in prefs.devices: d.use = d.type != "CPU"
sc.cycles.device = "GPU"; sc.cycles.samples = 48; sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 640, 640
sc.render.film_transparent = False
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.42, 0.40, 0.44, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.6
for name, rot, energy in (("key", (math.radians(55), 0, math.radians(-35)), 3.5), ("fill", (math.radians(65), 0, math.radians(60)), 1.2), ("rim", (math.radians(60), 0, math.radians(170)), 2.5)):
    l = bpy.data.lights.new(name, "SUN"); l.energy = energy; lo_ = bpy.data.objects.new(name, l); lo_.rotation_euler = rot; sc.collection.objects.link(lo_)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = "ORTHO"; cam.data.ortho_scale = frame * 1.2
tgt = mathutils.Vector((0, 0, height * 0.5))
import os
frames = []
for i, a in enumerate((0, 45, 90, 180)):
    r = math.radians(a); d = frame * 3
    cam.location = (math.sin(r) * d, -math.cos(r) * d, height * 0.55)
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    f = f"/tmp/tt_{os.getpid()}_{i}.png"; sc.render.filepath = f; bpy.ops.render.render(write_still=True); frames.append(f)
imgs = [bpy.data.images.load(f) for f in frames]
W, H = 640, 640
out = bpy.data.images.new("strip", W * 4, H)
px = [0.0] * (W * 4 * H * 4)
for k, im in enumerate(imgs):
    p = list(im.pixels)
    for y in range(H):
        row = p[y * W * 4:(y + 1) * W * 4]
        px[(y * W * 4 + k * W) * 4:(y * W * 4 + k * W) * 4 + W * 4] = row
out.pixels = px; out.filepath_raw = png; out.file_format = "PNG"; out.save()
print("RENDERED", png)
