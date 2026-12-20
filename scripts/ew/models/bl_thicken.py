# Blender (headless): measure a normalised take and give it back the depth an image-to-3D model loses (one front image: the body comes
# out too thin seen from the side). Scales the depth axis (Blender Y = the model's front-back) about the body's centre line.
#   blender -b -P bl_thicken.py -- <in.glb> <out.glb|-> [depth factor, 1 = only measure]
import bpy, sys
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, DST = argv[0], argv[1]
F = float(argv[2]) if len(argv) > 2 else 1.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ob = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
me = ob.data
n = len(me.vertices)
co = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
co = (np.array(ob.matrix_world)[:3, :3] @ co.T).T + np.array(ob.matrix_world)[:3, 3]
H = co[:, 2].max() - co[:, 2].min()
torso = co[(co[:, 2] > 0.55 * H) & (co[:, 2] < 0.7 * H) & (np.abs(co[:, 0]) < 0.12 * H)]
print("MEASURE height", round(float(H), 3), "width", round(float(np.ptp(co[:, 0])), 3), "depth", round(float(np.ptp(co[:, 1])), 3),
      "torso depth/width", round(float(np.ptp(torso[:, 1]) / max(1e-6, np.ptp(co[(co[:, 2] > 0.55 * H) & (co[:, 2] < 0.7 * H)][:, 0]))), 3) if len(torso) else "-")
if DST != "-" and F != 1.0:
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mid = float(np.median(co[(co[:, 2] > 0.4 * H) & (co[:, 2] < 0.75 * H)][:, 1]))
    co2 = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co2); co2 = co2.reshape(-1, 3)
    co2[:, 1] = mid + (co2[:, 1] - mid) * F
    me.vertices.foreach_set("co", co2.ravel()); me.update()
    bpy.ops.export_scene.gltf(filepath=DST, export_format="GLB", export_image_format="WEBP", export_yup=True, export_apply=True)
    print("THICKENED", F, DST)
