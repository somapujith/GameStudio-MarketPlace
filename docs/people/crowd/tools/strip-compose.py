# Compose the planted-feet proof: the same fixed crop of every frame side by side, a red line where each planted foot stands.
import json, sys
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src + '.json'))
scr = d['screen']
n = len(scr)
ims = [Image.open(f'{src}/f{k}.png').convert('RGB') for k in range(n)]
W, H = ims[0].size
xs = [p[s][0] for p in scr for s in ('left', 'right')]
ys = [p[s][1] for p in scr for s in ('left', 'right')]
x0 = max(0, int(min(xs)) - 50); x1 = min(W, int(max(xs)) + 50)
y0 = max(0, int(max(ys)) - 230); y1 = min(H, int(max(ys)) + 25)
# planted = the foot's centroid within 3.5 cm of the ground in this frame
panels = []
for k in range(n):
    im = ims[k].crop((x0, y0, x1, y1))
    dr = ImageDraw.Draw(im)
    for s, col in (('left', (230, 40, 40)), ('right', (40, 120, 255))):
        y = scr[k]['ly' if s == 'left' else 'ry']
        if y < 0.035:
            fx = scr[k][s][0] - x0
            dr.line([(fx, 0), (fx, im.height)], fill=col, width=1)
    dr.rectangle([0, 0, 34, 14], fill=(0, 0, 0))
    dr.text((3, 1), f'{k * 0.1:.1f}s', fill=(255, 255, 255))
    panels.append(im)
pw, ph = panels[0].size
cols = (n + 1) // 2
sheet = Image.new('RGB', (pw * cols + 2 * (cols - 1), ph * 2 + 2), (255, 255, 255))
for k, p in enumerate(panels):
    sheet.paste(p, ((k % cols) * (pw + 2), (k // cols) * (ph + 2)))
if sheet.width > 2000:
    sheet = sheet.resize((2000, int(sheet.height * 2000 / sheet.width)))
sheet.save(out, quality=82)
print(out, sheet.size, 'crop', x0, x1)
