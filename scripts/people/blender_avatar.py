"""Blender (5.3, background) step of the avatar build: Rocketbox FBX -> normalised, untextured GLB (hi + lo) + info JSON.

  blender -b --factory-startup --python scripts/people/blender_avatar.py -- --fbx X.fbx --out-hi a.raw.glb --out-lo a.lo.raw.glb
          --info a.json [--lo-tris 2500] [--lo-drop-alpha]

What it does
- imports the FBX (no animation), bakes the import transform (0.01 scale, -90 deg Z turn, the Bip01 offset) into the armature and
  the mesh, so the armature object is identity, units are metres, Z up, the person faces -Y (= +Z in glTF), feet at z = 0;
- keeps the 80 `Bip01 *` bones and their names; the armature object (glTF root node) is named `Bip01`;
- drops vertex colours and extra UV sets, replaces the materials by plain Principled BSDF (textures are attached afterwards by
  post_avatar.py, which owns the texture tiers);
- lo: Decimate (collapse) to ~lo-tris triangles; the skin weights survive (vertex groups are interpolated); face and finger
  vertices get a lower collapse priority so the face and the hands still deform.
"""
import bpy, bmesh, sys, os, json, math, argparse
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--fbx', required=True)
ap.add_argument('--out-hi', required=True)
ap.add_argument('--out-lo')
ap.add_argument('--info', required=True)
ap.add_argument('--lo-tris', type=int, default=2500)
ap.add_argument('--lo-drop-alpha', action='store_true', help='drop the alpha-tested (lashes / fringe) primitive in lo')
ap.add_argument('--lo-face-keep', type=float, default=0.7, help='collapse protection of face / hand vertices (0..0.95)')
ap.add_argument('--lo-mouth-keep', type=float, default=0.9, help='collapse protection of mouth vertices (jaw / lip / mouth bones)')
ap.add_argument('--lo-seam-keep', type=float, default=0.0, help='collapse protection of UV-seam vertices (island borders; off: it starves the face of triangles), so no '
                'face ends up spanning two islands and sampling the texture gutter')
ap.add_argument('--blend', help='optional: save the normalised hi scene as .blend (QA renders)')
ap.add_argument('--hands', action='store_true', help='first-person hands: keep both forearms + hands (cut at the elbow), only the '
                'UpperArm / Forearm / Hand / Finger bones, UVs cropped to the kept islands (info.uvCrop)')
a = ap.parse_args(argv)

FACE_KEYS = ('Eye', 'Jaw', 'Lip', 'lip', 'Tongue', 'Mouth', 'Masseter', 'Caninus', 'Cheek', 'brow', 'Nose', 'Head')


def log(*x):
    print('[avatar]', *x, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=a.fbx, use_anim=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
assert len(meshes) == 1, [m.name for m in meshes]
mesh = meshes[0]
for o in list(bpy.data.objects):
    if o not in (arm, mesh):
        bpy.data.objects.remove(o, do_unlink=True)

# ---- one skeleton for everybody: the Rocketbox children are rigged as `Bip02 *`; rename bones + vertex groups to `Bip01 *`
for b in arm.data.bones:
    if b.name.startswith('Bip02'):
        b.name = 'Bip01' + b.name[5:]
for g in mesh.vertex_groups:
    if g.name.startswith('Bip02'):
        g.name = 'Bip01' + g.name[5:]

# ---- material -> texture files, as authored in the FBX --------------------------------------------------------------
mat_info = []
for m in mesh.data.materials:
    tex = {}
    for n in m.node_tree.nodes:
        if n.type != 'TEX_IMAGE' or not n.image:
            continue
        f = os.path.basename(n.image.filepath)
        for l in n.outputs['Color'].links:
            if l.to_socket.name == 'Base Color': tex['color'] = f
            if l.to_node.type == 'NORMAL_MAP': tex['normal'] = f
        for l in n.outputs['Alpha'].links:
            if l.to_socket.name == 'Alpha': tex['alpha'] = f
    mat_info.append({'name': m.name, 'tex': tex})

# ---- bake the import transform ---------------------------------------------------------------------------------------
mw_mesh = mesh.matrix_world.copy()
mesh.parent = None
mesh.matrix_world = mw_mesh
for o in (arm, mesh):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
mesh.parent = arm
mesh.matrix_parent_inverse = Matrix.Identity(4)
for md in mesh.modifiers:
    if md.type == 'ARMATURE':
        md.object = arm
arm.name = 'Bip01'
arm.data.name = 'Bip01'
arm.data.pose_position = 'REST'
mesh.name = 'body'
bpy.context.view_layer.update()

# ---- clean attributes and materials ---------------------------------------------------------------------------------
me = mesh.data
for ca in list(me.color_attributes):
    me.color_attributes.remove(ca)
while len(me.uv_layers) > 1:
    me.uv_layers.remove(me.uv_layers[-1])
for i, m in enumerate(me.materials):
    name = m.name
    m.name = name + '__fbx'
    nm = bpy.data.materials.new(name)
    nm.use_nodes = True
    bsdf = nm.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 0.7
    bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
    me.materials[i] = nm

def make_hands():
    """cut the mesh to both forearms + hands, prune bones and vertex groups, crop the UVs to the kept islands."""
    keep_bones = {f'Bip01 {s} {b}' for s in 'LR' for b in ('UpperArm', 'Forearm', 'Hand')}
    keep_bones |= {b.name for b in arm.data.bones if ' Finger' in b.name}
    lower = {n for n in keep_bones if 'UpperArm' not in n}
    gname = {g.index: g.name for g in mesh.vertex_groups}
    me = mesh.data
    armw = [sum(g.weight for g in v.groups if gname.get(g.group) in lower) for v in me.vertices]
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    dead = [f for f in bm.faces if any(armw[v.index] < 0.5 for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me); bm.free()
    for g in list(mesh.vertex_groups):
        if g.name not in keep_bones:
            mesh.vertex_groups.remove(g)
    for v in me.vertices:   # renormalise the remaining weights
        s = sum(g.weight for g in v.groups)
        if s > 0:
            for g in v.groups:
                g.weight /= s
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for eb in list(arm.data.edit_bones):
        if eb.name not in keep_bones:
            arm.data.edit_bones.remove(eb)
    bpy.ops.object.mode_set(mode='OBJECT')
    # drop materials no face uses any more
    used = sorted({p.material_index for p in me.polygons})
    crop = {}
    uv = me.uv_layers.active.data
    for mi in used:
        us = [uv[li].uv for p in me.polygons if p.material_index == mi for li in p.loop_indices]
        u0, u1 = min(c.x for c in us), max(c.x for c in us)
        v0, v1 = min(c.y for c in us), max(c.y for c in us)
        pad = 8 / 2048
        u0, v0, u1, v1 = max(0, u0 - pad), max(0, v0 - pad), min(1, u1 + pad), min(1, v1 + pad)
        for p in me.polygons:
            if p.material_index == mi:
                for li in p.loop_indices:
                    c = uv[li].uv
                    uv[li].uv = ((c.x - u0) / (u1 - u0), (c.y - v0) / (v1 - v0))
        # image space (top-left origin) for avatar_post.py
        crop[me.materials[mi].name] = [u0, 1 - v1, u1, 1 - v0]
    for i in reversed(range(len(me.materials))):
        if i not in used:
            me.materials.pop(index=i)
    return crop, sorted(keep_bones)


if a.hands:
    crop, kept = make_hands()
    me = mesh.data
    me.calc_loop_triangles()
    mesh.name = 'hands'
    info = {'fbx': os.path.basename(a.fbx), 'bones': kept, 'materials': [m for m in mat_info if m['name'] in crop],
            'uvCrop': crop, 'tris': {'hi': len(me.loop_triangles)}, 'verts': len(me.vertices)}
    log('hands: tris', info['tris']['hi'], 'verts', info['verts'], 'bones', len(kept), 'crop', crop)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); mesh.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=a.out_hi, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_animations=False, export_morph=False, export_skins=True, export_influence_nb=4, export_tangents=False,
        export_vertex_color='NONE', export_all_vertex_colors=False, export_attributes=False, export_image_format='NONE',
        export_materials='EXPORT', export_def_bones=False, export_rest_position_armature=True, export_extras=False)
    json.dump(info, open(a.info, 'w'), indent=1)
    sys.exit(0)

# ---- measurements ---------------------------------------------------------------------------------------------------
bones = arm.data.bones
co = [v.co for v in me.vertices]
zmin, zmax = min(c.z for c in co), max(c.z for c in co)
head = bones['Bip01 Head'].head_local
nose = bones['Bip01 MNose'].head_local
pelvis = bones['Bip01 Pelvis'].head_local
me.calc_loop_triangles()
info = {
    'fbx': os.path.basename(a.fbx), 'bones': [b.name for b in bones], 'materials': mat_info,
    'height': round(zmax - zmin, 4), 'zmin': round(zmin, 4), 'hip': round(pelvis.z, 4),
    'faces_minus_y': nose.y < head.y, 'tris': {'hi': len(me.loop_triangles)},
}
log('height', info['height'], 'zmin', info['zmin'], 'hip', info['hip'], 'tris', info['tris']['hi'], 'faces -Y', info['faces_minus_y'])
assert info['faces_minus_y'], 'avatar does not face -Y after the import transform'
assert len(bones) == 80, len(bones)


def export(path):
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True); mesh.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_animations=False, export_morph=False, export_skins=True, export_influence_nb=4,
        export_tangents=False, export_vertex_color='NONE', export_all_vertex_colors=False, export_attributes=False,
        export_image_format='NONE', export_materials='EXPORT', export_texcoords=True, export_normals=True,
        export_def_bones=False, export_rest_position_armature=True, export_extras=False, export_cameras=False,
        export_lights=False)


if a.blend:
    bpy.ops.wm.save_as_mainfile(filepath=a.blend)
export(a.out_hi)
log('hi ->', a.out_hi, os.path.getsize(a.out_hi))

if a.out_lo:
    if a.lo_drop_alpha:
        alpha_idx = [i for i, mi in enumerate(mat_info) if 'alpha' in mi['tex']]
        if alpha_idx:
            bm = bmesh.new(); bm.from_mesh(me)
            dead = [f for f in bm.faces if f.material_index in alpha_idx]
            bmesh.ops.delete(bm, geom=dead, context='FACES')
            bm.to_mesh(me); bm.free()
            for i in sorted(alpha_idx, reverse=True):
                me.materials.pop(index=i)
            info['loDroppedAlpha'] = True
    me.calc_loop_triangles()
    cur = len(me.loop_triangles)
    # collapse priority: face + finger vertices are kept longer
    keep = mesh.vertex_groups.new(name='keep')
    uvl = me.uv_layers.active.data
    vuv = {}
    for lp in me.loops:
        vuv.setdefault(lp.vertex_index, set()).add((round(uvl[lp.index].uv.x, 5), round(uvl[lp.index].uv.y, 5)))
    seam = {vi for vi, uvs in vuv.items() if len(uvs) > 1}
    # island borders that are also open mesh borders (hems, sleeves, collars) count too
    edge_faces = {}
    for poly in me.polygons:
        for ek in poly.edge_keys:
            edge_faces[ek] = edge_faces.get(ek, 0) + 1
    seam |= {v for ek, n in edge_faces.items() if n == 1 for v in ek}
    log('lo: uv-seam / border vertices', len(seam), 'of', len(me.vertices))
    gidx = {g.index: g.name for g in mesh.vertex_groups}
    for v in me.vertices:
        w = 0.0
        for g in v.groups:
            n = gidx.get(g.group, '')
            if any(k in n for k in FACE_KEYS) or 'Finger' in n or 'Hand' in n:
                w = max(w, g.weight)
        mouth = any(any(k in gidx.get(g.group, '') for k in ('Jaw', 'Lip', 'lip', 'Mouth', 'Tongue')) and g.weight > 0.05 for g in v.groups)
        kw = a.lo_mouth_keep if mouth else a.lo_face_keep * min(1.0, w)
        if v.index in seam:
            kw = max(kw, a.lo_seam_keep)
        keep.add([v.index], kw, "REPLACE")
    hi_copy = mesh.copy()
    hi_copy.data = mesh.data.copy()
    hi_copy.modifiers.clear()
    bpy.context.scene.collection.objects.link(hi_copy)
    hi_copy.hide_render = True
    arm_mod = [(md.name, md.object) for md in mesh.modifiers if md.type == 'ARMATURE']
    for md in list(mesh.modifiers):
        mesh.modifiers.remove(md)
    dec = mesh.modifiers.new('dec', 'DECIMATE')
    dec.decimate_type = 'COLLAPSE'
    dec.use_collapse_triangulate = True
    dec.vertex_group = 'keep'
    dec.invert_vertex_group = True     # inverted: face / hand vertices (weight 0.7) get a 0.3 collapse factor, never 0
    dec.vertex_group_factor = 1.0
    target = a.lo_tris
    ratio = target / cur
    for it in range(6):
        dec.ratio = ratio
        dg = bpy.context.evaluated_depsgraph_get()
        ev = mesh.evaluated_get(dg).to_mesh()
        ev.calc_loop_triangles()
        got = len(ev.loop_triangles)
        mesh.evaluated_get(dg).to_mesh_clear()
        log('decimate ratio', round(ratio, 4), '->', got)
        if abs(got - target) < target * 0.03:
            break
        ratio *= target / max(got, 1)
    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    with bpy.context.temp_override(object=mesh, active_object=mesh):
        bpy.ops.object.modifier_apply(modifier='dec')
    # normals: smooth normals of the decimated surface go wrong where the collapse merged two layers (kurta hems, collars:
    # they tilt down and shade dark), so the lo mesh takes the hi mesh's normals (nearest corner, best-matching face normal)
    # ... but not on the head: near the lips the nearest hi corners belong to the mouth cavity, and the face's own smooth normals
    # are fine (no layered cloth there)
    nrm = mesh.vertex_groups.new(name='nrm')
    gname = {g.index: g.name for g in mesh.vertex_groups}
    for v in mesh.data.vertices:
        wf = sum(g.weight for g in v.groups if any(k in gname.get(g.group, '') for k in FACE_KEYS))
        nrm.add([v.index], max(0.0, 1.0 - min(1.0, 2.0 * wf)), 'REPLACE')
    dt = mesh.modifiers.new('nrm', 'DATA_TRANSFER')
    dt.vertex_group = 'nrm'
    dt.object = hi_copy
    dt.use_loop_data = True
    dt.data_types_loops = {'CUSTOM_NORMAL'}
    dt.loop_mapping = 'NEAREST_POLYNOR'
    with bpy.context.temp_override(object=mesh, active_object=mesh):
        bpy.ops.object.modifier_apply(modifier='nrm')
    bpy.data.objects.remove(hi_copy, do_unlink=True)
    mesh.vertex_groups.remove(mesh.vertex_groups['nrm'])
    mesh.vertex_groups.remove(mesh.vertex_groups['keep'])
    for name, obj in arm_mod:
        md = mesh.modifiers.new(name, 'ARMATURE'); md.object = obj
    me = mesh.data
    me.calc_loop_triangles()
    info['tris']['lo'] = len(me.loop_triangles)
    export(a.out_lo)
    log('lo ->', a.out_lo, os.path.getsize(a.out_lo), 'tris', info['tris']['lo'])

json.dump(info, open(a.info, 'w'), indent=1)
