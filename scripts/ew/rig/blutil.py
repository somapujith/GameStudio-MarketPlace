# Eternal Wars (RIG): small Blender helpers shared by the rig scripts (import, selection, renders, contact sheets).
import os, math
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix


def select_only(*objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[-1]


def import_source(path):
    """Import a character glb; keep only its mesh (no armature, no actions), welded, custom normals dropped, smooth shaded."""
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    skinned = [o for o in meshes if any(m.type == "ARMATURE" for m in o.modifiers) or (o.parent and o.parent.type == "ARMATURE")]
    mesh = max(skinned or meshes, key=lambda o: len(o.data.vertices))
    mw = mesh.matrix_world.copy()
    for o in list(bpy.context.scene.objects):
        if o != mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    for arm in list(bpy.data.armatures):
        bpy.data.armatures.remove(arm)
    mesh.parent = None
    mesh.matrix_world = mw
    for m in list(mesh.modifiers):
        mesh.modifiers.remove(m)
    mesh.vertex_groups.clear()
    # bake the object transform into the mesh (the rig wants an identity object)
    mesh.data.transform(mw)
    mesh.matrix_world = Matrix.Identity(4)
    me = mesh.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    select_only(mesh)
    try:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception:
        pass
    for p in me.polygons:
        p.use_smooth = True
    me.update()
    mesh.name = "body"
    return mesh


def coords(obj):
    n = len(obj.data.vertices)
    co = np.empty(n * 3, np.float32)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    M = np.array(obj.matrix_world)
    return (M[:3, :3] @ co.T).T + M[:3, 3]


def evaluated_coords(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ob = obj.evaluated_get(dg)
    m = ob.to_mesh()
    c = np.empty(len(m.vertices) * 3, np.float32)
    m.vertices.foreach_get("co", c)
    ob.to_mesh_clear()
    c = c.reshape(-1, 3).astype(np.float64)
    M = np.array(obj.matrix_world)
    return (M[:3, :3] @ c.T).T + M[:3, 3]


def material(name, rgba, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = rgba
    if emit:
        b.inputs["Emission Color"].default_value = rgba
        b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = rgba
    return m


def tube(name, segs, radius, mat, coll=None):
    """A curve object of straight segments [(a, b), ...] with a round bevel (renders in Workbench / Eevee)."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 2
    for a, b in segs:
        sp = cu.splines.new("POLY")
        sp.points.add(1)
        sp.points[0].co = (*a, 1)
        sp.points[1].co = (*b, 1)
    ob = bpy.data.objects.new(name, cu)
    (coll or bpy.context.scene.collection).objects.link(ob)
    cu.materials.append(mat)
    return ob


def spheres(name, pts, radius, mat, coll=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    for p in pts:
        r = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius)
        bmesh.ops.translate(bm, vec=Vector(p), verts=r["verts"])
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    me.materials.append(mat)
    return ob


def setup_render(engine="BLENDER_WORKBENCH", w=480, h=640, bg=(0.16, 0.16, 0.19)):
    sc = bpy.context.scene
    sc.render.engine = engine
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    if engine == "BLENDER_WORKBENCH":
        sh = sc.display.shading
        sh.light = "STUDIO"
        sh.color_type = "MATERIAL"
        sh.show_object_outline = False
        sh.background_type = "VIEWPORT"
        sh.background_color = bg
    if not sc.world:
        sc.world = bpy.data.worlds.new("w")
    sc.world.color = bg
    return sc


def camera(H, yaw_deg=0.0, pitch=0.12, scale=1.2, target=None, name="cam"):
    sc = bpy.context.scene
    cam = sc.objects.get(name)
    if cam is None:
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = H * scale
    tgt = Vector(target) if target is not None else Vector((0, 0, H * 0.5))
    a = math.radians(yaw_deg)
    cam.location = tgt + Vector((math.sin(a) * H * 4, -math.cos(a) * H * 4, H * 4 * pitch))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = H * 20
    return cam


def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)
    return path


def sheet(files, out, cols, labels=None):
    """Lay rendered PNGs (same size) out in a grid; deletes the inputs."""
    imgs = [bpy.data.images.load(f) for f in files]
    w, h = imgs[0].size
    rows = (len(imgs) + cols - 1) // cols
    px = np.zeros((rows * h, cols * w, 4), np.float32)
    px[..., 3] = 1
    for i, im in enumerate(imgs):
        a = np.array(im.pixels[:], np.float32).reshape(h, w, 4)
        r, c = divmod(i, cols)
        px[(rows - 1 - r) * h:(rows - r) * h, c * w:(c + 1) * w] = a
    o = bpy.data.images.new(os.path.basename(out), cols * w, rows * h)
    o.pixels.foreach_set(px.ravel())
    o.filepath_raw = out
    o.file_format = "PNG"
    o.save()
    for im in imgs:
        bpy.data.images.remove(im)
    for f in files:
        try:
            os.remove(f)
        except OSError:
            pass
    return out


def triangles(obj):
    me = obj.data
    me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", t)
    return t.reshape(-1, 3)
