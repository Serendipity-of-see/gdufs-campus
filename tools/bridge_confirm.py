"""把检测到的桥候选画到卫星图上，人工目视确认。"""
import json, sys
from pathlib import Path
from tempfile import gettempdir
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, ".")
from satview import data2sat
from find_bridges import px2data

CANDS = [
    (319.7, -193.4, 48.3, 17.1, -143.2, "P?"),
    (281.2, -141.2, 51.5, 8.8, -143.5, "B3"),
    (241.1, -85.2, 38.6, 8.2, -143.2, "B2"),
    (185.6, -11.5, 25.1, 5.8, -143.2, "B1"),
]

x0, y0, x1, y1 = 110, -320, 420, 80
scale = 3.2
sx0, sy1 = data2sat(x0, y0)
sx1, sy0 = data2sat(x1, y1)
box = (int(sx0), int(sy0), int(sx1), int(sy1))
im = Image.open("campus_sat2.jpg").convert("RGB").crop(box)
W, H = im.size
im = im.resize((int(W * scale), int(H * scale)), Image.LANCZOS)
d = ImageDraw.Draw(im, "RGBA")

def px(x, y):
    a, b = data2sat(x, y)
    return (a - box[0]) * scale, (b - box[1]) * scale

# 网格
for gx in range(150, 401, 50):
    a, b = px(gx, y0), px(gx, y1)
    d.line([a, b], fill=(255, 255, 255, 110), width=1)
    d.text((a[0] + 3, 4), str(gx), fill=(255, 255, 0, 255))
for gy in range(-300, 81, 50):
    a, b = px(x0, gy), px(x1, gy)
    d.line([a, b], fill=(255, 255, 255, 110), width=1)
    d.text((4, a[1] + 3), str(gy), fill=(0, 255, 255, 255))

D = json.load(open("../public/data/campus.json", encoding="utf-8"))
for w in D["waters"]:
    d.line([px(x, y) for x, y in w["poly"]] + [px(*w["poly"][0])], fill=(0, 220, 255, 255), width=3)
for b in D["buildings"]:
    d.line([px(x, y) for x, y in b["poly"]] + [px(*b["poly"][0])], fill=(255, 60, 60, 255), width=2)

for (cx, cy, L, Wd, ang, tag) in CANDS:
    a = np.radians(ang)
    ux, uy = np.cos(a), np.sin(a)
    vx, vy = -uy, ux
    p0 = (cx - ux * L / 2, cy - uy * L / 2)
    p1 = (cx + ux * L / 2, cy + uy * L / 2)
    q0 = (cx - vx * Wd / 2, cy - vy * Wd / 2)
    q1 = (cx + vx * Wd / 2, cy + vy * Wd / 2)
    d.line([px(*p0), px(*p1)], fill=(255, 0, 255, 255), width=4)
    d.line([px(*q0), px(*q1)], fill=(255, 0, 255, 255), width=4)
    c = px(cx, cy)
    d.ellipse([c[0] - 7, c[1] - 7, c[0] + 7, c[1] + 7], outline=(255, 0, 255, 255), width=3)
    d.text((c[0] + 10, c[1] - 18), "%s (%.0f,%.0f) L%.0f W%.0f" % (tag, cx, cy, L, Wd),
           fill=(255, 255, 255, 255))

im.save(Path(gettempdir()) / "bridge_confirm.jpg", quality=92)
print("saved", im.size)
