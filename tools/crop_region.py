"""裁剪卫星图指定区域并叠加围栏/建筑/道路，用于目视确定边界。

用法：python crop_region.py <x0> <x1> <y0> <y1> <scale> <out>
坐标为项目数据坐标（米，原点=图书馆中心）
"""
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

Image.MAX_IMAGE_PIXELS = None

Z, T, R = 18, 256, 6
N = 2 ** Z
LAT0, LON0 = 23.0655, 113.3927
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

d = json.load(open("campus.json", encoding="utf-8"))
LATo, LONo = d["meta"]["originLatLon"]
LIB_C = ((LONo - LON0) * M_LON, (LATo - LAT0) * M_LAT)


def ll2data(lat, lon):
    return (lon - LON0) * M_LON - LIB_C[0], (lat - LAT0) * M_LAT - LIB_C[1]


def tc(lat, lon):
    cx = int((lon + 180) / 360 * N)
    r = math.radians(lat)
    cy = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N)
    return cx, cy


CX, CY = tc(LAT0, LON0)


def local2sat(x, y):
    lat = LAT0 + (y + LIB_C[1]) / M_LAT
    lon = LON0 + (x + LIB_C[0]) / M_LON
    wx = (lon + 180) / 360 * N * T
    r = math.radians(lat)
    wy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * T
    return wx - (CX - R) * T, wy - (CY - R) * T


def font(size):
    for p in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            pass
    return ImageFont.load_default()


X0, X1, Y0, Y1 = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
SCALE = float(sys.argv[5])
OUT = sys.argv[6]

px0, py1 = local2sat(X0, Y0)
px1, py0 = local2sat(X1, Y1)
box = (int(px0), int(py0), int(px1), int(py1))
W, H = int((box[2] - box[0]) * SCALE), int((box[3] - box[1]) * SCALE)
im = Image.open("gdufs_sat.png").convert("RGB").crop(box).resize((W, H), Image.LANCZOS)
dr = ImageDraw.Draw(im)


def P(x, y):
    px, py = local2sat(x, y)
    return ((px - box[0]) * SCALE, (py - box[1]) * SCALE)


def line(poly, col, w=1, close=False):
    pts = [P(*p) for p in poly]
    if close:
        pts.append(pts[0])
    dr.line(pts, fill=col, width=w)


def inbox(x, y):
    return X0 - 30 <= x <= X1 + 30 and Y0 - 30 <= y <= Y1 + 30


# 道路
ROAD_COL = {
    "motorway": (255, 0, 255), "primary": (255, 120, 0), "secondary": (255, 170, 0),
    "tertiary": (255, 220, 0), "unclassified": (210, 210, 210), "service": (120, 255, 120),
    "footway": (120, 200, 255), "path": (120, 200, 255), "cycleway": (160, 120, 255),
    "steps": (255, 120, 255),
}
for r in d["roads"]:
    t = r["type"]
    if t in ("motorway", "primary", "secondary", "tertiary", "primary_link", "secondary_link", "motorway_link"):
        line(r["pts"], ROAD_COL.get(t, (255, 255, 255)), 3)
    elif t in ("service", "unclassified"):
        line(r["pts"], ROAD_COL.get(t, (210, 210, 210)), 2)
    else:
        line(r["pts"], ROAD_COL.get(t, (120, 200, 255)), 1)

# 建筑 + 名称
f = font(15)
for b in d["buildings"]:
    if not inbox(*b["center"]):
        continue
    line(b["poly"], (255, 60, 60) if b.get("isLib") else (255, 210, 60), 2, close=True)
    if b.get("name"):
        sx, sy = P(*b["center"])
        tw = dr.textlength(b["name"], font=f)
        dr.rectangle([sx - tw / 2 - 2, sy - 9, sx + tw / 2 + 2, sy + 9], fill=(0, 0, 0))
        dr.text((sx - tw / 2, sy - 9), b["name"], fill=(255, 255, 0), font=f)

for w in d["waters"]:
    line(w["poly"], (60, 160, 255), 2, close=True)

# OSM 校园多边形
cp = json.load(open("campus_poly.json", encoding="utf-8"))
COLS = {"gdufs": (0, 255, 255), "sysu": (255, 0, 255), "gzucm": (255, 255, 0)}
for k, col in COLS.items():
    if k in cp:
        for p in cp[k]["polys"]:
            line(p["outer"], col, 3, close=True)

# 围栏
FENCE_COL = {"fence": (255, 0, 0), "wall": (255, 255, 0), "gate": (0, 255, 0), "cycle_barrier": (255, 128, 0), "block": (255, 128, 0)}
for e in json.load(open("osm3/barrier.json", encoding="utf-8"))["elements"]:
    t = e.get("tags", {})
    if t.get("barrier") not in FENCE_COL:
        continue
    g = e.get("geometry") or []
    if len(g) < 2:
        continue
    pts = [ll2data(p["lat"], p["lon"]) for p in g]
    if not any(inbox(*p) for p in pts):
        continue
    line(pts, FENCE_COL[t["barrier"]], 4)

# 校门
f2 = font(17)
for g in json.load(open("gates.json", encoding="utf-8")):
    if not inbox(*g["pos"]):
        continue
    sx, sy = P(*g["pos"])
    dr.ellipse([sx - 8, sy - 8, sx + 8, sy + 8], fill=(0, 255, 0), outline=(0, 0, 0), width=2)
    nm = g["name"] or ("主入口" if g["entrance"] == "main" else "入口")
    tw = dr.textlength(nm, font=f2)
    dr.rectangle([sx + 10, sy - 11, sx + 14 + tw, sy + 11], fill=(0, 0, 0))
    dr.text((sx + 12, sy - 11), nm, fill=(0, 255, 0), font=f2)

# 道路穿越校园边界点（品红色菱形 + 编号）
try:
    crossings = json.load(open("crossings.json", encoding="utf-8"))
except Exception:
    crossings = []
f4 = font(16)
for i, c in enumerate(crossings):
    if not inbox(*c["pt"]):
        continue
    sx, sy = P(*c["pt"])
    dr.polygon([sx, sy - 9, sx + 9, sy, sx, sy + 9, sx - 9, sy], fill=(255, 0, 255), outline=(255, 255, 255))
    dr.text((sx + 11, sy - 9), f"#{i}", fill=(255, 0, 255), font=f4)

# 刻度
f3 = font(14)
step = 50 if (X1 - X0) <= 400 else 100
for gx in range(int(X0 // step * step), int(X1) + 1, step):
    sx, _ = P(gx, 0)
    dr.line([sx, 0, sx, H], fill=(255, 255, 255), width=1)
    dr.text((sx + 2, 2), str(gx), fill=(255, 255, 255), font=f3)
for gy in range(int(Y0 // step * step), int(Y1) + 1, step):
    _, sy = P(0, gy)
    dr.line([0, sy, W, sy], fill=(255, 255, 255), width=1)
    dr.text((2, sy + 2), str(gy), fill=(255, 255, 255), font=f3)

im.save(OUT, quality=92)
print("saved", OUT, im.size)
