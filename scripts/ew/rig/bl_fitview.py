# Eternal Wars (RIG, debug): the fitted landmarks of one or more characters drawn over their mesh (front and side, X-ray).
#   blender -b -P bl_fitview.py -- <out.png> <kinds.json> <src dir> <kind> [kind ...]
import bpy, sys, os, json
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blutil as U
import fit as F

argv = sys.argv[sys.argv.index("--") + 1:]
OUT, CFG, SRC = argv[0], json.load(open(argv[1])), argv[2]
LINKS = [("hips", "spine"), ("spine", "spine1"), ("spine1", "chest"), ("chest", "neck"), ("neck", "head"), ("head", "headtop")]
for s in "LR":
    LINKS += [(f"clav{s}", f"uArm{s}"), (f"uArm{s}", f"fArm{s}"), (f"fArm{s}", f"hand{s}"), (f"hand{s}", f"handtip{s}"),
              (f"thigh{s}", f"shin{s}"), (f"shin{s}", f"foot{s}"), (f"foot{s}", f"toe{s}"), (f"toe{s}", f"toetip{s}"), ("hips", f"thigh{s}")]
    for f in ("thumb", "index", "fingers"):
        LINKS += [(f"{f}0{s}", f"{f}1{s}"), (f"{f}1{s}", f"{f}2{s}"), (f"{f}2{s}", f"{f}tip{s}")]
files = []
for kind in argv[3:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kc = CFG["kinds"][kind]
    mesh = U.import_source(os.path.join(SRC, kc["src"]))
    co = U.coords(mesh)
    J, info = F.fit(co, kc)
    print("FIT", kind, {k: (round(v, 3) if isinstance(v, float) else v) for k, v in info.items() if k not in ("arms", "feet")})
    U.setup_render(w=420, h=560)
    sc = bpy.context.scene
    sc.display.shading.show_xray = True
    sc.display.shading.xray_alpha = 0.12
    mat = U.material("bone", (1.0, 0.45, 0.05, 1))
    jm = U.material("joint", (0.2, 0.9, 1.0, 1))
    segs = [(J[a], J[b]) for a, b in LINKS if a in J and b in J]
    k = info["k"]
    U.tube("bones", segs, 0.012 * k, mat)
    U.spheres("joints", [J[n] for n in J if not n.startswith(("handdir", "palm", "thumbside"))], 0.02 * k, jm)
    for o in sc.objects:
        if o.type == "MESH" and o.name == "body":
            o.data.materials.clear()
            o.data.materials.append(U.material("skin", (0.75, 0.72, 0.7, 1)))
    H = info["H"]
    for yaw in (0, 90):
        U.camera(H, yaw, pitch=0.0, scale=1.08)
        files.append(U.render_to(os.path.join(os.path.dirname(OUT), f"_fit_{kind}_{yaw}.png")))
    # a close-up of the left hand
    hl = J["handL"]
    U.camera(0.5 * k, 60, pitch=0.0, scale=0.9, target=hl + (J["handtipL"] - hl) * 0.8)
    files.append(U.render_to(os.path.join(os.path.dirname(OUT), f"_fit_{kind}_hand.png")))
U.sheet(files, OUT, 6)
print("SHEET", OUT)
