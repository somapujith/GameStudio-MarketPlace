# Queue worker: image-to-3D for every PNG dropped in /workspace/inputs (claimed by atomic rename), several seeds per image.
# Per image id: out/<id>/<id>-s<seed>.glb (game resolution, baked texture), <id>-s<seed>-hi.glb (archive), <id>-s<seed>.png (4-view preview).
import os, sys, time, glob, json, traceback
os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import numpy as np, torch, cv2, imageio
from PIL import Image
sys.path.insert(0, "/workspace/TRELLIS.2")
from trellis2.pipelines import Trellis2ImageTo3DPipeline
from trellis2.utils import render_utils
from trellis2.renderers import EnvMap
import o_voxel

W = sys.argv[1] if len(sys.argv) > 1 else "w0"
IN, OUT = "/workspace/inputs", "/workspace/out"
CLAIM = f"{IN}/claimed-{W}"; os.makedirs(CLAIM, exist_ok=True)
def plan(i):
    # (seeds, faces for the game mesh, texture size)
    if i[:1] == "r" and i[1:2].isdigit(): return ([1, 2, 3], 30000 if i.startswith("r01") else 24000, 2048)
    if i.startswith("w-"): return ([1, 2], 4000, 1024)
    return ([1, 2], 9000, 1024)
envmap = EnvMap(torch.tensor(cv2.cvtColor(cv2.imread("/workspace/TRELLIS.2/assets/hdri/forest.exr", cv2.IMREAD_UNCHANGED), cv2.COLOR_BGR2RGB), dtype=torch.float32, device="cuda"))
pipe = Trellis2ImageTo3DPipeline.from_pretrained("/workspace/trellis2-4b"); pipe.cuda()
print(W, "ready", flush=True)
def export(mesh, path, faces, tex):
    glb = o_voxel.postprocess.to_glb(vertices=mesh.vertices, faces=mesh.faces, attr_volume=mesh.attrs, coords=mesh.coords, attr_layout=mesh.layout,
        voxel_size=mesh.voxel_size, aabb=[[-0.5] * 3, [0.5] * 3], decimation_target=faces, texture_size=tex, remesh=True, remesh_band=1, remesh_project=0, verbose=False)
    glb.export(path, extension_webp=True)
while True:
    todo = sorted(glob.glob(f"{IN}/*.png"))
    if not todo:
        if os.path.exists(f"{IN}/STOP"): break
        time.sleep(5); continue
    src = todo[0]; i = os.path.basename(src)[:-4]
    try: os.rename(src, f"{CLAIM}/{i}.png")
    except OSError: continue
    seeds, faces, tex = plan(i); d = f"{OUT}/{i}"; os.makedirs(d, exist_ok=True)
    img = Image.open(f"{CLAIM}/{i}.png")
    for s in seeds:
        t0 = time.time()
        try:
            mesh = pipe.run(img, seed=s, pipeline_type="1024_cascade")[0]
            mesh.simplify(16777216)
            try:
                fr = render_utils.make_pbr_vis_frames(render_utils.render_video(mesh, envmap=envmap, num_frames=8, resolution=512), resolution=512)
                imageio.imwrite(f"{d}/{i}-s{s}.png", np.concatenate([fr[0], fr[1], fr[2], fr[4], fr[6]], axis=1))
            except Exception as e: print(W, i, s, "preview failed", e, flush=True)
            export(mesh, f"{d}/{i}-s{s}.glb", faces, tex)
            export(mesh, f"{d}/{i}-s{s}-hi.glb", 200000, 2048)
            print(W, i, "seed", s, "ok", round(time.time() - t0, 1), "s", flush=True)
            del mesh; torch.cuda.empty_cache()
        except Exception:
            print(W, i, "seed", s, "FAILED", flush=True); traceback.print_exc()
print(W, "done", flush=True)
