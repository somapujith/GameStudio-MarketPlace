# Contact sheet of a motion-cap.mjs clip: frames named NNNN_<ms>ms.jpg -> one sheet, each frame labelled with its ms.
#   python motion-sheet.py <frames dir> <out.jpg> [cols] [crop json [x,y,w,h] | null]
import glob, json, os, re, sys
from PIL import Image, ImageDraw

src, out = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 6
crop = json.loads(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4] != 'null' else None
files = sorted(glob.glob(os.path.join(src, '*.jpg')))
if not files:
    sys.exit(0)
if len(files) > cols * 6:  # at most 6 rows: spread the picks evenly
    n = cols * 6
    files = [files[round(i * (len(files) - 1) / (n - 1))] for i in range(n)]
ims = []
for f in files:
    im = Image.open(f).convert('RGB')
    if crop:
        x, y, w, h = crop
        im = im.crop((x, y, x + w, y + h))
    ims.append((f, im))
tw = 1920 // cols
th = int(tw * ims[0][1].height / ims[0][1].width)
rows = (len(ims) + cols - 1) // cols
S = Image.new('RGB', (cols * tw, rows * (th + 20)), (16, 16, 16))
d = ImageDraw.Draw(S)
for i, (f, im) in enumerate(ims):
    x, y = (i % cols) * tw, (i // cols) * (th + 20)
    S.paste(im.resize((tw, th)), (x, y + 20))
    m = re.search(r'_(-?\d+)ms', os.path.basename(f))
    d.text((x + 5, y + 4), f"{m.group(1) if m else '?'} ms", fill=(255, 230, 0))
S.save(out, quality=82)
print('sheet', out, S.size)
