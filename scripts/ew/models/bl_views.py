# Blender (headless): the views of a character for the hand-painted texture pass (scripts/ew/models/paint-views.mjs).
#   blender -b -P bl_views.py -- <normalised.glb (feet at z 0, front -Y)> <out dir> [tex size=2048] [view res=1024x1536]
# Writes, in <out dir>:
#   view-<name>.png       the model's own colour texture, unlit (flat albedo), orthographic, on a plain light grey (Codex repaints it)
#   view-<name>-pos.npy   the object-space point seen at every pixel (H x W x 4: xyz + coverage) for the visibility test
#   tex-pos.npy, tex-nrm.npy   every texel's object-space position and normal (S x S x 4: xyz + coverage), from a Cycles bake
#   tex-orig.png          the original colour texture;  cams.json  every view's camera (for the projection back, paint_project.py)
import bpy, sys, json, math, os
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
S = int(argv[2]) if len(argv) > 2 else 2048
VW, VH = (int(v) for v in (argv[3] if len(argv) > 3 else "1024x1536").split("x"))
os.makedirs(OUT, exist_ok=True)
GREY = (0.78, 0.78, 0.78)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
base_img = None
for m in me.materials:  # the image feeding the Base Color (not the metallic-roughness or normal maps)
    if not m or not m.use_nodes: continue
    bsdf = next((nd for nd in m.node_tree.nodes if nd.type == "BSDF_PRINCIPLED"), None)
    if bsdf and bsdf.inputs["Base Color"].links:
        nd = bsdf.inputs["Base Color"].links[0].from_node
        while nd and nd.type != "TEX_IMAGE" and nd.inputs and any(i.links for i in nd.inputs):
            nd = next(i.links[0].from_node for i in nd.inputs if i.links)
        if nd and nd.type == "TEX_IMAGE": base_img = nd.image
assert base_img, "no colour texture"
base_img.filepath_raw = os.path.join(OUT, "tex-orig.png"); base_img.file_format = "PNG"; base_img.save()
bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
lo = Vector([min(v[i] for v in bb) for i in range(3)]); hi = Vector([max(v[i] for v in bb) for i in range(3)])
H = hi.z - lo.z
print("MODEL", ob.name, "tris", sum(len(p.vertices) - 2 for p in me.polygons), "height", round(H, 3), "tex", tuple(base_img.size))

# ---- one material with switchable output: albedo | position | normal
mat = bpy.data.materials.new("views"); mat.use_nodes = True
nt = mat.node_tree; nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputMaterial")
emi = nt.nodes.new("ShaderNodeEmission")
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = base_img; tex.interpolation = "Linear"
geo = nt.nodes.new("ShaderNodeNewGeometry")
nt.links.new(emi.outputs["Emission"], out.inputs["Surface"])
def feed(what):
    for l in list(emi.inputs["Color"].links): nt.links.remove(l)
    src = {"albedo": tex.outputs["Color"], "pos": geo.outputs["Position"], "nrm": geo.outputs["Normal"]}[what]
    nt.links.new(src, emi.inputs["Color"])
me.materials.clear(); me.materials.append(mat)

sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.use_denoising = False
sc.view_settings.view_transform = "Standard"
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes["Background"]; bg.inputs[1].default_value = 1.0

# ---- 1. texel maps (bake)
def bake(what, name):
    feed(what)
    img = bpy.data.images.new(name, S, S, float_buffer=True, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = img; nt.nodes.active = tn
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    sc.cycles.samples = 1
    sc.render.bake.margin = 0
    sc.render.bake.use_clear = True
    bpy.ops.object.bake(type="EMIT")
    a = np.array(img.pixels[:], np.float32).reshape(S, S, 4)
    nt.nodes.remove(tn)
    return a
# coverage: bake a constant white first? The bake leaves untouched texels at alpha 0 with use_clear: use alpha as coverage
pos = bake("pos", "tex-pos"); nrm = bake("nrm", "tex-nrm")
np.save(os.path.join(OUT, "tex-pos.npy"), pos); np.save(os.path.join(OUT, "tex-nrm.npy"), nrm)
print("BAKED", S, "coverage", round(float((pos[..., 3] > 0.5).mean()), 3))

# ---- 2. the views
VIEWS = [  # name, azimuth (deg, 0 = the model's front), elevation (deg)
    ("front", 0, 0), ("back", 180, 0), ("left", 90, 0), ("right", -90, 0), ("front-high", 30, 32), ("back-high", 210, 32),
]
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = "ORTHO"
sc.render.resolution_x, sc.render.resolution_y = VW, VH
sc.render.resolution_percentage = 100
# frame: Blender's ortho_scale spans the LARGER image side: for a portrait frame that is the height (the model's height + margin)
cam.data.ortho_scale = H * 1.12 if VH >= VW else H * 1.12 * VW / VH
cen = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2))
cams = {}
for name, az, el in VIEWS:
    a, e = math.radians(az), math.radians(el)
    d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))  # from the centre toward the camera
    cam.location = cen + d * (H * 4)
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    # albedo on a plain light grey
    feed("albedo"); bg.inputs[0].default_value = (*[c ** 2.2 for c in GREY], 1)
    sc.cycles.samples = 16; sc.cycles.filter_width = 1.0
    sc.view_settings.view_transform = "Standard"
    sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGB"
    sc.render.film_transparent = False
    sc.render.filepath = os.path.join(OUT, f"view-{name}.png"); bpy.ops.render.render(write_still=True)
    # position (raw floats, no pixel filter so an edge pixel is one surface point), coverage in alpha
    feed("pos"); sc.cycles.samples = 1; sc.cycles.filter_width = 0.01
    sc.view_settings.view_transform = "Raw" if "Raw" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Standard"
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_mode = "RGBA"; sc.render.image_settings.color_depth = "32"
    f = os.path.join(OUT, f"view-{name}-pos.exr"); sc.render.filepath = f; bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(f); img.colorspace_settings.name = "Non-Color"
    a_ = np.array(img.pixels[:], np.float32).reshape(VH, VW, 4)[::-1]  # top row first, like the PNG
    np.save(os.path.join(OUT, f"view-{name}-pos.npy"), a_); bpy.data.images.remove(img); os.remove(f)
    sc.render.film_transparent = False
    m = cam.matrix_world
    cams[name] = {"az": az, "el": el, "matrix": [list(r) for r in m], "ortho": cam.data.ortho_scale, "w": VW, "h": VH, "dir": list(-d)}
    print("VIEW", name, "coverage", round(float((a_[..., 3] > 0.5).mean()), 3))
json.dump({"views": cams, "tex": S, "height": H}, open(os.path.join(OUT, "cams.json"), "w"), indent=1)
print("VIEWS_DONE", OUT)
