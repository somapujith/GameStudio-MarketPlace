# Blender (headless): list the loose parts of a rigged character GLB (size, bounds, main bone) to find held props baked into the body.
#   blender -b -P bl_inspect.py -- <rigged.glb>
import bpy, sys, bmesh
import numpy as np
argv = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=argv[0])
for o in bpy.context.scene.objects: print("OBJ", o.type, o.name, tuple(round(v, 3) for v in o.location), tuple(round(v, 3) for v in o.rotation_euler), tuple(round(v, 3) for v in o.scale), o.parent and o.parent.name)
mesh = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
me = mesh.data
print("MESH verts", len(me.vertices), "tris", sum(len(p.vertices) - 2 for p in me.polygons), "mats", [m.name for m in me.materials])
for m in me.materials:
    if m and m.use_nodes:
        for nd in m.node_tree.nodes:
            if nd.type == "TEX_IMAGE" and nd.image: print("  TEX", nd.image.name, nd.image.size[:], [l.to_socket.name for l in nd.outputs[0].links])
arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]
print("ACTIONS", [(a.name, tuple(a.frame_range)) for a in bpy.data.actions])
mw = np.array(mesh.matrix_world)
co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
co = (mw[:3, :3] @ co.T).T + mw[:3, 3]
print("BOUNDS", co.min(0).round(3), co.max(0).round(3))
names = [g.name for g in mesh.vertex_groups]
main = np.zeros(len(me.vertices), int)
for v in me.vertices:
    if v.groups:
        g = max(v.groups, key=lambda g: g.weight); main[v.index] = g.group
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.verts.ensure_lookup_table()
co = np.array([(mw[:3, :3] @ np.array(v.co)) + mw[:3, 3] for v in bm.verts]); dl = bm.verts.layers.deform.active
main = np.array([max(v[dl].items(), key=lambda t: t[1])[0] if v[dl] else 0 for v in bm.verts])
print("WELDED verts", len(bm.verts))
seen = np.zeros(len(bm.verts), bool); parts = []
for v in bm.verts:
    if seen[v.index]: continue
    stack = [v]; seen[v.index] = True; idx = []
    while stack:
        u = stack.pop(); idx.append(u.index)
        for e in u.link_edges:
            w = e.other_vert(u)
            if not seen[w.index]: seen[w.index] = True; stack.append(w)
    parts.append(np.array(idx))
parts.sort(key=len, reverse=True)
print("PARTS", len(parts), "sizes", [len(p) for p in parts[:12]])
for p in parts[:25]:
    c = co[p]; bones = np.bincount(main[p], minlength=len(names))
    top = [(names[i], int(bones[i])) for i in np.argsort(-bones)[:3] if bones[i]]
    print(" part", len(p), "lo", c.min(0).round(2), "hi", c.max(0).round(2), top)
# horizontal slices: clusters of x (and their y span) every 5% of the height
H = co[:, 2].max()
for f in np.arange(0.02, 1.0, 0.05):
    z = f * H; sl = co[np.abs(co[:, 2] - z) < 0.01 * H]
    if len(sl) == 0: continue
    xs = np.sort(np.unique(np.round(sl[:, 0] / 0.02).astype(int)))
    runs = []; s0 = xs[0]; prev = xs[0]
    for x in xs[1:]:
        if x - prev > 1: runs.append((s0, prev)); s0 = x
        prev = x
    runs.append((s0, prev))
    desc = []
    for a, b in runs:
        q = sl[(sl[:, 0] >= a * 0.02 - 0.011) & (sl[:, 0] <= b * 0.02 + 0.011)]
        desc.append(f"x[{a*0.02:+.2f},{b*0.02:+.2f}] y[{q[:,1].min():+.2f},{q[:,1].max():+.2f}]")
    print(f"SLICE z={z:.2f}", "  ".join(desc))
