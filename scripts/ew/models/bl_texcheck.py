# Blender (headless): a quick look at a character with a replacement colour texture (the painted pass): unlit albedo from
# front, three-quarter, back and the game's angle (30 degrees down), side by side. One row per texture given.
#   blender -b -P bl_texcheck.py -- <model.glb> <out.png> <tex.png> [<tex2.png> ...]
import bpy, sys, math, os
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, TEXS = argv[0], argv[1], argv[2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in meshes:
    if o.parent and o.parent.type == "ARMATURE": pass
img_node = None
for o in meshes:
    for m in o.data.materials:
        if not m or not m.use_nodes: continue
        bsdf = next((nd for nd in m.node_tree.nodes if nd.type == "BSDF_PRINCIPLED"), None)
        if bsdf and bsdf.inputs["Base Color"].links: img_node = bsdf.inputs["Base Color"].links[0].from_node
bb = []
for o in meshes:
    bb += [o.matrix_world @ Vector(c) for c in o.bound_box]
lo = Vector([min(v[i] for v in bb) for i in range(3)]); hi = Vector([max(v[i] for v in bb) for i in range(3)])
H = hi.z - lo.z; cen = (lo + hi) / 2
sc = bpy.context.scene
sc.render.engine = "BLENDER_WORKBENCH"
sc.display.shading.light = "FLAT"; sc.display.shading.color_type = "TEXTURE"
sc.view_settings.view_transform = "Standard"
sc.render.resolution_x, sc.render.resolution_y = 400, 560
w = bpy.data.worlds.new("w"); sc.world = w; w.color = (0.36, 0.3, 0.4)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = "ORTHO"; cam.data.ortho_scale = H * 1.1
shots = [(0, 0), (35, 10), (180, 0), (-45, 30), (135, 30)]
rows = []
for tex in TEXS:
    if img_node is not None: img_node.image = bpy.data.images.load(tex)
    files = []
    for k, (az, el) in enumerate(shots):
        a, e = math.radians(az), math.radians(el)
        d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        cam.location = cen + d * H * 4; cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        f = os.path.join(os.path.dirname(OUT), f"_tc{k}.png"); sc.render.filepath = f; bpy.ops.render.render(write_still=True); files.append(f)
    rows.append([np.array(bpy.data.images.load(f).pixels[:], np.float32).reshape(560, 400, 4) for f in files])
    for f in files: os.remove(f)
Hh, Ww = 560, 400
img = bpy.data.images.new("strip", Ww * len(shots), Hh * len(rows))
px = np.zeros((Hh * len(rows), Ww * len(shots), 4), np.float32)
for r, row in enumerate(rows[::-1]):
    for c, p in enumerate(row): px[r * Hh:(r + 1) * Hh, c * Ww:(c + 1) * Ww] = p
img.pixels = px.ravel().tolist(); img.filepath_raw = OUT; img.file_format = "PNG"; img.save()
print("TEXCHECK", OUT)
