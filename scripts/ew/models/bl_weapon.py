# Blender (headless): a weapon mesh from weapon_mesh.py (OBJ in socket space, its painted crop as the texture) -> a game GLB.
#   blender -b -P bl_weapon.py -- <dir with <id>.obj/.png> <id> <out.glb> <tris> [preview.png]
# Welds, decimates to the triangle budget (the contour and the painted UVs survive: collapse keeps the UV seams), smooth normals,
# one unlit-friendly material (base colour = the crop), WEBP texture. The game reads only the colour map (render/actors/toon.js).
import bpy, sys, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, WID, DST, TRIS = argv[0], argv[1], argv[2], int(argv[3])
PNG = argv[4] if len(argv) > 4 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=os.path.join(SRC, f"{WID}.obj"), forward_axis="Y", up_axis="Z")
ob = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
ob.name = WID
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.object.mode_set(mode="OBJECT")
n0 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
if n0 > TRIS:
    m = ob.modifiers.new("dec", "DECIMATE"); m.ratio = TRIS / n0; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="dec")
bpy.ops.object.shade_smooth()
n1 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
# the material: the painted crop
mat = bpy.data.materials.new(WID); mat.use_nodes = True
nt = mat.node_tree; bsdf = nt.nodes["Principled BSDF"]
img = bpy.data.images.load(os.path.join(SRC, f"{WID}.png"))
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = img
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 1.0
bsdf.inputs["Metallic"].default_value = 0.0
ob.data.materials.clear(); ob.data.materials.append(mat)
bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
print("WEAPON", WID, "tris", n0, "->", n1, "bbox", [round(min(v[i] for v in bb), 3) for i in range(3)], [round(max(v[i] for v in bb), 3) for i in range(3)])
bpy.ops.export_scene.gltf(filepath=DST, export_format="GLB", export_image_format="WEBP", export_image_quality=88, export_yup=True,
                          export_apply=True, export_texcoords=True, export_normals=True, export_materials="EXPORT")
print("EXPORTED", DST)
if PNG:
    sc = bpy.context.scene; sc.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 640, 640
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.5, 0.52, 1)
    l = bpy.data.lights.new("key", "SUN"); l.energy = 3; lo = bpy.data.objects.new("key", l); lo.rotation_euler = (0.9, 0.2, -0.6); sc.collection.objects.link(lo)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    size = max((max(v[i] for v in bb) - min(v[i] for v in bb)) for i in range(3))
    c = sum(bb, Vector()) / 8
    cam.data.type = "ORTHO"; cam.data.ortho_scale = size * 1.15
    cam.location = c + Vector((size * 1.2, -size * 1.6, size * 1.0))
    cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = PNG; bpy.ops.render.render(write_still=True)
