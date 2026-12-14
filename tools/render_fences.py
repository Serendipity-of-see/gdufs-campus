"""把 OSM 围栏/围墙线、landuse 关系叠加到卫星图，用于确定真实校园边界。"""
import json
import math
from pathlib import Path
from tempfile import gettempdir

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.ops import linemerge, polygonize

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


# ---------- 收集围栏线 ----------
fences = []
for e in json.load(open("osm3/barrier.json", encoding="utf-8"))["elements"]:
    t = e.get("tags", {})
    if t.get("barrier") not in ("fence", "wall", "gate", "cycle_barrier", "block"):
        continue
    g = e.get("geometry") or []
    if len(g) < 2:
        continue
    pts = [ll2data(p["lat"], p["lon"]) for p in g]
    fences.append({"kind": t["barrier"], "name": t.get("name", ""), "pts": pts})

print(f"围栏/围墙线 {len(fences)} 条：")
kind_n = {}
for f in fences:
    kind_n[f["kind"]] = kind_n.get(f["kind"], 0) + 1
print("  ", kind_n)
for f in fences:
    xs = [p[0] for p in f["pts"]]
    ys = [p[1] for p in f["pts"]]
    L = sum(math.hypot(f["pts"][i + 1][0] - f["pts"][i][0], f["pts"][i + 1][1] - f["pts"][i][1]) for i in range(len(f["pts"]) - 1))
    if L > 120:
        print(f"   {f['kind']:<6} {f['name'] or '':<10} {len(f['pts']):3d}点 {L:6.0f}m  x[{min(xs):.0f},{max(xs):.0f}] y[{min(ys):.0f},{max(ys):.0f}]")

# ---------- landuse 关系 ----------
land = []
for e in json.load(open("osm2/landuse.json", encoding="utf-8"))["elements"]:
    t = e.get("tags", {})
    g = e.get("geometry") or []
    if len(g) < 3:
        continue
    pts = [ll2data(p["lat"], p["lon"]) for p in g]
    land.append({"kind": t.get("landuse"), "name": t.get("name", ""), "pts": pts, "type": e["type"]})
print(f"\nlanduse 要素 {len(land)} 个")
for l in land:
    if l["kind"] == "residential" or l["name"]:
        xs = [p[0] for p in l["pts"]]
        ys = [p[1] for p in l["pts"]]
        print(f"   {l['type']:<9} {l['kind']:<16} {l['name']:<12} {len(l['pts']):3d}点 x[{min(xs):.0f},{max(xs):.0f}] y[{min(ys):.0f},{max(ys):.0f}]")

# ---------- 渲染 ----------
X0, X1, Y0, Y1 = -760, 900, -1250, 850
SCALE = 0.55
px0, py1 = local2sat(X0, Y0)
px1, py0 = local2sat(X1, Y1)
box = (max(0, int(px0)), max(0, int(py0)), min(3328, int(px1)), min(3328, int(py1)))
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


for b in d["buildings"]:
    line(b["poly"], (255, 210, 60), 1, close=True)
for w in d["waters"]:
    line(w["poly"], (60, 160, 255), 2, close=True)

# landuse
LAND_COL = {"residential": (255, 0, 255), "grass": (0, 200, 0), "recreation_ground": (0, 200, 200), "forest": (0, 120, 0), "retail": (255, 128, 0), "farmland": (160, 120, 60)}
for l in land:
    col = LAND_COL.get(l["kind"], (150, 150, 150))
    line(l["pts"], col, 2, close=True)

# 广外 OSM 多边形
cp = json.load(open("campus_poly.json", encoding="utf-8"))
if "gdufs" in cp:
    line(cp["gdufs"]["polys"][0]["outer"], (0, 255, 255), 3, close=True)

# 围栏
FENCE_COL = {"fence": (255, 0, 0), "wall": (255, 255, 0), "gate": (0, 255, 0), "cycle_barrier": (255, 128, 0), "block": (255, 128, 0)}
for f in fences:
    line(f["pts"], FENCE_COL.get(f["kind"], (255, 0, 0)), 3)

# 校门
gates = json.load(open("gates.json", encoding="utf-8"))
f2 = font(16)
for g in gates:
    sx, sy = P(*g["pos"])
    dr.ellipse([sx - 7, sy - 7, sx + 7, sy + 7], fill=(0, 255, 0), outline=(0, 0, 0), width=2)
    nm = g["name"] or ("主入口" if g["entrance"] == "main" else "入口")
    tw = dr.textlength(nm, font=f2)
    dr.rectangle([sx + 9, sy - 10, sx + 13 + tw, sy + 10], fill=(0, 0, 0))
    dr.text((sx + 11, sy - 10), nm, fill=(0, 255, 0), font=f2)

f3 = font(13)
for gx in range(-700, 901, 100):
    sx, _ = P(gx, 0)
    dr.line([sx, 0, sx, H], fill=(255, 255, 255), width=1)
    dr.text((sx + 2, 2), str(gx), fill=(255, 255, 255), font=f3)
for gy in range(-1200, 851, 100):
    _, sy = P(0, gy)
    dr.line([0, sy, W, sy], fill=(255, 255, 255), width=1)
    dr.text((2, sy + 2), str(gy), fill=(255, 255, 255), font=f3)

OUT = Path(gettempdir()) / "fence_check.jpg"
im.save(OUT, quality=90)
print("\n渲染", OUT, im.size)
