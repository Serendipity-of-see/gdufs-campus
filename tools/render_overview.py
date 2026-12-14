"""把校园数据叠加到卫星图，输出全校区总览图（用于确定边界与校门）。

坐标约定（务必与 build_campus.py 一致）：
- 卫星图以 (LAT0, LON0) 为中心抓取，瓦片参数 Z=18, T=256, R=6
- 数据坐标原点 = 图书馆中心 = meta.originLatLon，需先加 LIB_C 换算到瓦片中心系
"""
import json
import math
import sys
from pathlib import Path
from tempfile import gettempdir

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


def tc(lat, lon):
    cx = int((lon + 180) / 360 * N)
    r = math.radians(lat)
    cy = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N)
    return cx, cy


CX, CY = tc(LAT0, LON0)


def local2sat(x, y):
    """数据坐标 -> 卫星图像素"""
    lat = LAT0 + (y + LIB_C[1]) / M_LAT
    lon = LON0 + (x + LIB_C[0]) / M_LON
    wx = (lon + 180) / 360 * N * T
    r = math.radians(lat)
    wy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * T
    return wx - (CX - R) * T, wy - (CY - R) * T


def font(size):
    for p in (
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/simsun.ttc",
    ):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            pass
    return ImageFont.load_default()


# 视图范围（数据坐标）
X0, X1, Y0, Y1 = -760, 900, -1300, 900
SCALE = float(sys.argv[1]) if len(sys.argv) > 1 else 0.55
OUT = sys.argv[2] if len(sys.argv) > 2 else Path(gettempdir()) / "boundary_overview.jpg"

px0, py1 = local2sat(X0, Y0)   # 左下
px1, py0 = local2sat(X1, Y1)   # 右上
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


# 建筑
for b in d["buildings"]:
    col = (255, 60, 60) if b.get("isLib") else (255, 210, 60)
    line(b["poly"], col, 2 if b.get("isLib") else 1, close=True)

# 水系
for w in d["waters"]:
    line(w["poly"], (60, 160, 255), 2, close=True)

# 道路：按类型上色，命名道路加粗
ROAD_COL = {
    "motorway": (255, 0, 255),
    "primary": (255, 120, 0),
    "secondary": (255, 170, 0),
    "tertiary": (255, 220, 0),
    "unclassified": (200, 200, 200),
    "service": (120, 255, 120),
    "footway": (120, 200, 255),
    "path": (120, 200, 255),
    "cycleway": (160, 120, 255),
    "steps": (255, 120, 255),
}
named_pts = {}
for r in d["roads"]:
    t = r["type"]
    if t in ("motorway", "primary", "secondary", "primary_link", "secondary_link", "motorway_link"):
        line(r["pts"], ROAD_COL.get(t, (255, 255, 255)), 3)
    elif t == "tertiary":
        line(r["pts"], ROAD_COL["tertiary"], 2)
    elif t in ("service", "unclassified"):
        line(r["pts"], ROAD_COL.get(t, (200, 200, 200)), 1)
    else:
        line(r["pts"], ROAD_COL.get(t, (120, 200, 255)), 1)
    if r.get("name"):
        mid = r["pts"][len(r["pts"]) // 2]
        named_pts.setdefault(r["name"], []).append(mid)

# 当前校园多边形
line(d["campusPoly"], (0, 255, 255), 3, close=True)

# 道路名称
f = font(15)
for nm, pts in named_pts.items():
    x = sum(p[0] for p in pts) / len(pts)
    y = sum(p[1] for p in pts) / len(pts)
    sx, sy = P(x, y)
    tw = dr.textlength(nm, font=f)
    dr.rectangle([sx - tw / 2 - 2, sy - 9, sx + tw / 2 + 2, sy + 9], fill=(0, 0, 0))
    dr.text((sx - tw / 2, sy - 9), nm, fill=(255, 255, 255), font=f)

# 预设地点（含东门/西门）
f2 = font(16)
for p in d.get("pois", []):
    sx, sy = P(*p["pos"])
    dr.ellipse([sx - 5, sy - 5, sx + 5, sy + 5], fill=(255, 0, 0), outline=(255, 255, 255))
    if p["kind"] == "gate":
        dr.ellipse([sx - 10, sy - 10, sx + 10, sy + 10], outline=(255, 0, 0), width=3)
    tw = dr.textlength(p["name"], font=f2)
    dr.rectangle([sx + 8, sy - 10, sx + 12 + tw, sy + 10], fill=(0, 0, 0))
    dr.text((sx + 10, sy - 10), p["name"], fill=(255, 255, 0), font=f2)

# 坐标刻度
f3 = font(13)
for gx in range(-700, 901, 100):
    sx, sy = P(gx, Y0)
    dr.line([sx, 0, sx, H], fill=(255, 255, 255), width=1)
    dr.text((sx + 2, 2), str(gx), fill=(255, 255, 255), font=f3)
for gy in range(-1300, 901, 100):
    sx, sy = P(X0, gy)
    dr.line([0, sy, W, sy], fill=(255, 255, 255), width=1)
    dr.text((2, sy + 2), str(gy), fill=(255, 255, 255), font=f3)

im.save(OUT, quality=90)
print("saved", OUT, im.size, "box", box)
