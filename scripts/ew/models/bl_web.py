# Blender (headless, local or the pod): turn a rigged character from the GPU pod (<kind>-s<n>-rigged.glb, scripts/ew/pod/bl_rig.py) into the
# web model the game loads (public/models/eternal-wars/<kind>.glb).
#   blender -b -P bl_web.py -- <rigged.glb> <out.glb> <config.json> <kind> [debug-dir]
# 1. Weld the triangle soup (every triangle has its own vertices), drop custom normals and shade smooth: toon bands and the ink hull
#    want one smooth normal per position (no cracks along UV seams).
# 2. Arm cleanup (armClean, for distance-weighted v1 rigs): below the wrists, vertices more than R from the arm chain lose their arm weights (the distance / heat solve lets a hanging
#    hand grab the scabbard, the dhoti and the cape; they followed every swing). What is left is renormalised; nothing left -> hips.
# 3. Held props (config): a spear, a mace, a noose, ... become rigid on one bone (the holding hand), so they stop bending with the body.
#    A prop is a "column" (a line fitted through the slices of a rough cylinder: shaft radius r, head radius headR above headZ), a "line"
#    (a capsule between two points) or a box.
# 4. One material, the colour texture only: 1024 px, a light unsharp mask and a saturation lift (TRELLIS bakes are soft and greyish),
#    exported as WEBP. Clips are kept as they are (60 fps samples). With a painted texture (the hand-painted pass, same UVs) it
#    replaces the generated one before that step (models.json "texture" settings per kind: a painted map wants no sharpening).
# 5. debug-dir: <kind>-sel.png (red = rigid prop, cyan = arm weights removed) and <kind>-pose.png (idle, run, strike2, cast, hurt).
import bpy, sys, json, math, os, bmesh
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, DST, CFG, KIND = argv[0], argv[1], argv[2], argv[3]
DBG = argv[4] if len(argv) > 4 and argv[4] != "-" else None
PAINT = argv[5] if len(argv) > 5 else None  # the hand-painted colour texture (paint_project.py) that replaces the generated one
cfg_all = json.load(open(CFG))
cfg = cfg_all["kinds"][KIND]
tex_cfg = {**cfg_all.get("texture", {}), **cfg.get("texture", {})}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 60
bpy.ops.import_scene.gltf(filepath=SRC)
arm = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"][0]
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
mesh = next(o for o in meshes if o.parent == arm or any(m.type == "ARMATURE" for m in o.modifiers))
for o in meshes:
    if o != mesh: bpy.data.objects.remove(o, do_unlink=True)  # the importer's bone-shape icosphere
assert np.allclose(np.array(mesh.matrix_world), np.eye(4), atol=1e-5) and np.allclose(np.array(arm.matrix_world), np.eye(4), atol=1e-5)

def select_only(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o

# ---- 1. weld + smooth normals
me = mesh.data
v0 = len(me.vertices)
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(me); bm.free()
select_only(mesh)
try:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
except Exception as e:
    print("no custom normals", e)
for p in me.polygons: p.use_smooth = True
me.update()
tris = sum(len(p.vertices) - 2 for p in me.polygons)
print("WELD", v0, "->", len(me.vertices), "tris", tris)
target = int(cfg.get("tris", cfg_all.get("tris", 0)))
if target and tris > target * 1.05:
    # collapse decimation before the skin (weights and UVs are interpolated); first in the stack so it runs on the bind-pose mesh
    dec = mesh.modifiers.new("dec", "DECIMATE"); dec.decimate_type = "COLLAPSE"; dec.ratio = target / tris
    select_only(mesh); bpy.ops.object.modifier_move_to_index(modifier="dec", index=0); bpy.ops.object.modifier_apply(modifier="dec")
    print("DECIMATE", tris, "->", sum(len(p.vertices) - 2 for p in me.polygons))
n = len(me.vertices)
co = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
H = float(co[:, 2].max())

bones = arm.data.bones
k = bones["hips"].head_local.z / 0.98  # the rig scale (bl_rig.py: hips at 0.98 m on the 1.85 m skeleton)
gi = {g.name: g.index for g in mesh.vertex_groups}
gname = {g.index: g.name for g in mesh.vertex_groups}
ARM = {s: ["uArm" + s, "fArm" + s, "hand" + s] for s in ("L", "R")}
ARM_ALL = set(ARM["L"] + ARM["R"])
DEFORM = [b.name for b in bones if b.use_deform]

def seg_dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
    return np.linalg.norm(a + t[:, None] * ab - p, axis=1)

def weights_of(v):
    return {gname[g.group]: g.weight for g in v.groups if g.weight > 1e-5}

def set_weights(i, w):
    for g in list(me.vertices[i].groups):
        mesh.vertex_groups[g.group].remove([i])
    tot = sum(w.values())
    for nm, x in w.items():
        if x / tot > 1e-4:
            vg = mesh.vertex_groups.get(nm) or mesh.vertex_groups.new(name=nm)
            vg.add([i], x / tot, "REPLACE")

def weight_colors():
    """Per vertex: red = arm weights, green = legs, blue = trunk and head (the debug render of the weights)."""
    col = np.zeros((n, 4), np.float32); col[:, 3] = 1
    for v in me.vertices:
        for g in v.groups:
            nm = gname[g.group]
            c = 0 if nm in ARM_ALL else 1 if nm.startswith(("thigh", "shin")) else 2
            col[v.index, c] += g.weight
    return col
col_before = weight_colors() if DBG else None

# ---- 3a. props: which vertices (decided before the cleanup so it leaves them alone)
prop_bone = np.full(n, "", dtype=object)  # "" or the weights {bone: w} a prop vertex gets
for pr in cfg.get("props", []):
    if "line" in pr:
        # a straight prop between two points (a scabbard): radius ra at the first end, r at the second
        a, b = np.array(pr["line"][0], np.float32), np.array(pr["line"][1], np.float32)
        ab = b - a; t = np.clip(((co - a) @ ab) / float(ab @ ab), 0, 1)
        d = np.linalg.norm(a + t[:, None] * ab - co, axis=1)
        sel = d < (pr.get("ra", pr["r"]) * (1 - t) + pr["r"] * t)
    elif "box" in pr:
        lo, hi = np.array(pr["box"][0]), np.array(pr["box"][1])
        sel = np.all((co >= lo) & (co <= hi), axis=1)
    else:
        x0, y0, r = pr["x"], pr["y"], pr["r"]
        z0, z1 = pr.get("z", [0, H])
        hz, hr = pr.get("headZ", H * 2), pr.get("headR", r)
        # fit the axis: centroids of the rough shaft (2.5 r) in slices below the head
        rough = (np.hypot(co[:, 0] - x0, co[:, 1] - y0) < 2.5 * r) & (co[:, 2] > z0) & (co[:, 2] < min(z1, hz))
        cz, cx, cy = [], [], []
        for zz in np.linspace(z0, min(z1, hz), 16):
            q = co[rough & (np.abs(co[:, 2] - zz) < 0.04 * k)]
            if len(q) > 6: cz.append(zz); cx.append(np.median(q[:, 0])); cy.append(np.median(q[:, 1]))
        if len(cz) >= 4:
            ax = np.polyfit(cz, cx, 1); ay = np.polyfit(cz, cy, 1)
        else:
            ax = np.array([0, x0]); ay = np.array([0, y0])
        px = np.polyval(ax, co[:, 2]); py = np.polyval(ay, co[:, 2])
        d = np.hypot(co[:, 0] - px, co[:, 1] - py)
        rad = np.where(co[:, 2] >= hz, hr, r)
        sel = (d < rad) & (co[:, 2] >= z0) & (co[:, 2] <= z1)
        print("PROP", pr.get("name"), "axis x", np.round(ax, 3), "y", np.round(ay, 3))
    for ex in pr.get("exclude", []):
        lo, hi = np.array(ex[0]), np.array(ex[1])
        sel &= ~np.all((co >= lo) & (co <= hi), axis=1)
    if "grip" in pr:
        # follow the holding hand's own skin: the mean weights of the hand's vertices inside the grip box (a fitted arm bone may sit
        # far from a raised fist, so the hand bone alone would tear the prop out of the hand)
        lo, hi = np.array(pr["grip"][0]), np.array(pr["grip"][1])
        gsel = np.all((co >= lo) & (co <= hi), axis=1) & ~sel & (prop_bone == "")
        acc = {}
        for i in np.nonzero(gsel)[0]:
            for nm, x in weights_of(me.vertices[int(i)]).items(): acc[nm] = acc.get(nm, 0) + x
        tot = sum(acc.values()) or 1
        w = {nm: x / tot for nm, x in sorted(acc.items(), key=lambda t: -t[1])[:4]}
        print("PROP", pr.get("name"), "grip", int(gsel.sum()), "verts", {nm: round(x, 2) for nm, x in w.items()})
    else:
        w = {pr["bone"]: 1.0}
    for i in np.nonzero(sel & (prop_bone == ""))[0]: prop_bone[i] = w
    print("PROP", pr.get("name"), "->", list(w), int(sel.sum()), "verts")

# ---- 2. arm cleanup
cleaned = np.zeros(n, bool)
if cfg.get("armClean", False):
    R = cfg.get("armR", 0.11) * k
    for s in ("L", "R"):
        names = ARM[s]
        segs = [(np.array(bones[nm].head_local), np.array(bones[nm].tail_local)) for nm in names]
        # only below the wrist: above it the heat weights of the shoulder and the upper arm are right and must stay
        wrist = bones[names[2]].head_local.z
        d = np.min(np.stack([seg_dist(co, a, b) for a, b in segs], 1), 1)
        far = (d > R) & (co[:, 2] < wrist) & (prop_bone == "")
        for i in np.nonzero(far)[0]:
            w = weights_of(me.vertices[i])
            if not any(nm in w for nm in names): continue
            rest = {nm: x for nm, x in w.items() if nm not in names}
            if sum(rest.values()) < 1e-3:
                # the nearest deforming bone that is not this arm
                best, bd = "hips", 1e9
                for b in bones:
                    if not b.use_deform or b.name in names: continue
                    dd = seg_dist(co[i:i + 1], np.array(b.head_local), np.array(b.tail_local))[0]
                    if dd < bd: best, bd = b.name, dd
                rest = {best: 1.0}
            set_weights(int(i), rest)
            cleaned[i] = True
        print("CLEAN", s, int(cleaned.sum()), "verts so far")

# ---- 3b. props rigid
for i in np.nonzero(prop_bone != "")[0]:
    set_weights(int(i), dict(prop_bone[i]))
select_only(mesh)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)

# ---- 3c. webbing: the generator joins a held prop to the arm or a cape to the legs with thin sheets of faces that tear into long
# shards once the parts move apart. Pose the mesh through the clips: faces whose edges stretch past `stretch` x their rest length go.
def posed_coords():
    dg = bpy.context.evaluated_depsgraph_get(); ob = mesh.evaluated_get(dg); m2 = ob.to_mesh()
    c = np.empty(len(m2.vertices) * 3, np.float32); m2.vertices.foreach_get("co", c); ob.to_mesh_clear(); return c.reshape(-1, 3)
limit = float(cfg.get("stretch", cfg_all.get("stretch", 3.0)))
if limit > 0 and arm.animation_data:
    ev = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get("vertices", ev); ev = ev.reshape(-1, 2)
    rest = np.linalg.norm(co[ev[:, 0]] - co[ev[:, 1]], axis=1) + 1e-6
    worst = np.zeros(len(ev), np.float32)
    keep_act = arm.animation_data.action
    for cn in ("idle", "run", "strike1", "strike2", "strike3", "cast", "dash", "hurt", "talk", "special", "attack", "windup", "death"):
        act = bpy.data.actions.get(cn)
        if not act: continue
        arm.animation_data.action = act
        try:
            arm.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        f0, f1 = act.frame_range
        for u in (0.0, 0.35, 0.7, 1.0):
            bpy.context.scene.frame_set(int(round(f0 + (f1 - f0) * u)))
            pc = posed_coords()
            worst = np.maximum(worst, np.linalg.norm(pc[ev[:, 0]] - pc[ev[:, 1]], axis=1) / rest)
    arm.animation_data.action = keep_act
    bad_e = (worst > limit) & (worst * rest > 0.04 * k)
    if bad_e.any():
        bad_v = np.zeros(n, bool); bad_v[ev[bad_e].ravel()] = True
        bm = bmesh.new(); bm.from_mesh(me); bm.edges.ensure_lookup_table()
        faces = {f for i in np.nonzero(bad_e)[0] for f in bm.edges[int(i)].link_faces}
        bmesh.ops.delete(bm, geom=list(faces), context="FACES_ONLY")
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
        bm.to_mesh(me); bm.free(); me.update()
        print("STRETCH removed", len(faces), "faces (edges past", limit, "x)", "left", len(me.polygons))
    else:
        print("STRETCH none past", limit, "x")
    bpy.context.scene.frame_set(1)

# ---- 4. one material, the colour texture only
mats = [m for m in me.materials if m]
base_img = None
for m in mats:
    nt = m.node_tree
    bsdf = next((nd for nd in nt.nodes if nd.type == "BSDF_PRINCIPLED"), None)
    if not bsdf: continue
    for sock in ("Normal", "Metallic", "Roughness", "Emission Color", "Alpha"):
        s = bsdf.inputs.get(sock)
        if s:
            for l in list(s.links): nt.links.remove(l)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 1.0
    if bsdf.inputs["Base Color"].links:
        nd = bsdf.inputs["Base Color"].links[0].from_node
        if nd.type == "TEX_IMAGE": base_img = nd.image
    for nd in list(nt.nodes):
        if nd.type == "TEX_IMAGE" and nd.image is not base_img: nt.nodes.remove(nd)
while len(me.materials) > 1: me.materials.pop()
if base_img and PAINT:
    pimg = bpy.data.images.load(PAINT)
    pimg.colorspace_settings.name = base_img.colorspace_settings.name
    for m in mats:
        for nd in m.node_tree.nodes:
            if nd.type == "TEX_IMAGE" and nd.image is base_img: nd.image = pimg
    base_img = pimg
    print("PAINTED texture", PAINT, tuple(pimg.size))
if base_img:
    size = int(tex_cfg.get("size", 1024))
    if base_img.size[0] != size: base_img.scale(size, size)
    px = np.array(base_img.pixels[:], np.float32).reshape(size, size, 4)
    rgb = px[..., :3]
    sig = float(tex_cfg.get("sigma", 1.2)); amt = float(tex_cfg.get("sharpen", 0.6))
    if amt > 0:
        rad = int(math.ceil(sig * 3)); ker = np.exp(-0.5 * (np.arange(-rad, rad + 1) / sig) ** 2); ker /= ker.sum()
        blur = sum(w * np.roll(rgb, o, axis=0) for o, w in zip(range(-rad, rad + 1), ker))
        blur = sum(w * np.roll(blur, o, axis=1) for o, w in zip(range(-rad, rad + 1), ker))
        rgb = rgb + amt * (rgb - blur)
    sat = float(tex_cfg.get("saturation", 1.12))
    lum = (rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    rgb = lum + (rgb - lum) * sat
    gain = float(tex_cfg.get("gain", 1.0)); rgb = rgb * gain
    levels = float(tex_cfg.get("posterize", 0))
    if levels > 0:
        mixp = float(tex_cfg.get("posterizeMix", 0.35))
        rgb = rgb * (1 - mixp) + np.round(rgb * levels) / levels * mixp
    px[..., :3] = np.clip(rgb, 0, 1); px[..., 3] = 1.0
    base_img.pixels.foreach_set(px.ravel()); base_img.update(); base_img.pack()
    base_img.name = f"{KIND}-color"
    print("TEXTURE", base_img.size[:], "sharpen", amt, "sat", sat)
    if DBG:
        base_img.save(filepath=os.path.join(DBG, f"{KIND}-tex.png"))  # (needs a filepath; the pack keeps the pixels)
        base_img.pack()
for m in mats[:1]:
    m.name = f"{KIND}-paint"

# ---- export
bpy.ops.object.select_all(action="DESELECT"); arm.select_set(True); mesh.select_set(True)
opts = dict(filepath=DST, export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=int(tex_cfg.get("quality", 86)),
            export_yup=True, export_skins=True, export_def_bones=False, export_animations=True, export_animation_mode="ACTIONS",
            export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True, export_apply=False, export_tangents=False,
            export_cameras=False, export_lights=False, export_extras=False, export_morph=False)
try:
    bpy.ops.export_scene.gltf(**opts)
except TypeError as e:
    print("EXPORT option dropped:", e); opts.pop("export_image_quality", None); bpy.ops.export_scene.gltf(**opts)
print("EXPORTED", DST, os.path.getsize(DST), "bytes")

# ---- 5. debug renders (Workbench: quick, no GPU kernels)
if DBG:
    os.makedirs(DBG, exist_ok=True)
    sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"; sc.display.shading.show_object_outline = False
    W, Hh = 360, 480
    sc.render.resolution_x, sc.render.resolution_y = W, Hh; sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new("w") if not sc.world else sc.world
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = H * 1.25
    tgt = Vector((0, 0, H * 0.5))
    def shoot(angle, f):
        a = math.radians(angle); cam.location = (math.sin(a) * H * 4, -math.cos(a) * H * 4, H * 0.75)
        cam.rotation_euler = (tgt - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f; bpy.ops.render.render(write_still=True); return f
    def strip(files, out):
        imgs = [bpy.data.images.load(f) for f in files]
        img = bpy.data.images.new("strip", W * len(imgs), Hh); pxs = np.zeros((Hh, W * len(imgs), 4), np.float32)
        for j, im in enumerate(imgs): pxs[:, j * W:(j + 1) * W] = np.array(im.pixels[:], np.float32).reshape(Hh, W, 4)
        img.pixels.foreach_set(pxs.ravel()); img.filepath_raw = out; img.file_format = "PNG"; img.save()
        for f in files: os.remove(f)
    # selection: red props, cyan cleaned; then the weights before and after (red arms, green legs, blue trunk)
    if len(me.vertices) != n: col_before = None  # (the stretch cleanup removed vertices: the before / after maps no longer line up)
    n = len(me.vertices)
    col = np.ones((n, 4), np.float32)
    if len(prop_bone) == n: col[prop_bone != ""] = (1, 0.1, 0.1, 1); col[cleaned] = (0.1, 0.9, 1, 1)
    ca = me.color_attributes.new("dbg", "FLOAT_COLOR", "POINT")
    sc.display.shading.color_type = "VERTEX"
    me.color_attributes.active_color = ca
    arm.animation_data.action = None
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    files = []
    for tag, c in (("sel", col), ("wb", col_before), ("wa", weight_colors())):
        if c is None: continue
        ca.data.foreach_set("color", c.ravel())
        files += [shoot(a, os.path.join(DBG, f"_{tag}{a}.png")) for a in (0, 180)]
    strip(files, os.path.join(DBG, f"{KIND}-sel.png"))
    sc.display.shading.color_type = "TEXTURE"
    files = []
    for cn, u in (("idle", 0.0), ("run", 0.25), ("strike2", 0.55), ("cast", 0.6), ("hurt", 0.5)):
        act = bpy.data.actions.get(cn)
        if not act: continue
        arm.animation_data.action = act
        try:
            arm.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        f0, f1 = act.frame_range; sc.frame_set(int(round(f0 + (f1 - f0) * u)))
        files.append(shoot(30, os.path.join(DBG, f"_p{cn}.png")))
    strip(files, os.path.join(DBG, f"{KIND}-pose.png"))
    print("DEBUG", DBG)
