# A local copy of the TRELLIS.2-4B pipeline whose background remover is the MIT-licensed BiRefNet (not the non-commercial RMBG-2.0).
import json, os
from huggingface_hub import snapshot_download
src = snapshot_download("microsoft/TRELLIS.2-4B")
dst = "/workspace/trellis2-4b"
for name in os.listdir(src):
    if name != "pipeline.json" and not os.path.exists(os.path.join(dst, name)):
        os.symlink(os.path.join(src, name), os.path.join(dst, name))
cfg = json.load(open(os.path.join(src, "pipeline.json")))
cfg["args"]["rembg_model"]["args"]["model_name"] = "ZhengPeng7/BiRefNet"
json.dump(cfg, open(os.path.join(dst, "pipeline.json"), "w"), indent=1)
print("local model at", dst, os.listdir(dst))
