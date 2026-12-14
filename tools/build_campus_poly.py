"""把 OSM 校园 relation 的 outer ways 拼接成多边形（支持多部分），转换到项目数据坐标。

输出：
- campus_poly.json：广外校园边界（教学区 + 生活区）+ 隔壁学校边界
- gates.json：落在广外校园内或紧邻边界的出入口
- 渲染核验图
"""
import json
import math
from pathlib import Path
from tempfile import gettempdir

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import LineString, MultiLineString, Point, Polygon
from shapely.ops import linemerge, polygonize, unary_union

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
    """经纬度 -> 项目数据坐标（原点=图书馆中心）"""
    return (lon - LON0) * M_LON - LIB_C[0], (lat - LAT0) * M_LAT - LIB_C[1]


def rel_polys(key):
    """读取 relation 的 outer ways，拼接成多边形列表"""
    els = json.load(open(f"osm4/rel_{key}.json", encoding="utf-8"))["elements"]
    lines = []
    for m in els[0].get("members", []):
        if m.get("role") not in (None, "outer"):
            continue
        g = m.get("geometry") or []
        if len(g) < 2:
            continue
        lines.append(LineString([ll2data(p["lat"], p["lon"]) for p in g]))
    if not lines:
        return []
    merged = linemerge(MultiLineString(lines))
    polys = list(polygonize(merged))
    if not polys:
        polys = [Polygon(l.coords) for l in lines if len(l.coords) >= 4]
    return sorted(polys, key=lambda p: -p.area)


def to_json(polys):
    return [
        {
            "outer": [[round(x, 1), round(y, 1)] for x, y in p.exterior.coords[:-1]],
            "holes": [
                [[round(x, 1), round(y, 1)] for x, y in h.coords[:-1]] for h in p.interiors
            ],
            "area": round(p.area, 1),
        }
        for p in polys
    ]


result = {}
shapes = {}
for key in ("gdufs", "sysu", "gzucm", "gdpuh"):
    try:
        polys = rel_polys(key)
    except FileNotFoundError:
        print(f"{key}: 无数据")
        continue
    if not polys:
        print(f"{key}: 拼接失败")
        continue
    shapes[key] = polys
    result[key] = {"polys": to_json(polys)}
    print(f"{key}: {len(polys)} 个部分，合计 {sum(p.area for p in polys) / 10000:.2f} 公顷")
    for i, p in enumerate(polys):
        xs = [c[0] for c in p.exterior.coords]
        ys = [c[1] for c in p.exterior.coords]
        print(
            f"    #{i} {len(p.exterior.coords) - 1:3d}点 {p.area / 10000:6.2f} 公顷  "
            f"x[{min(xs):6.0f},{max(xs):6.0f}] y[{min(ys):6.0f},{max(ys):6.0f}]"
        )

json.dump(result, open("campus_poly.json", "w", encoding="utf-8"), ensure_ascii=False)
print("\n写入 campus_poly.json")

# ---------- 广外校园整体（多部分合并） ----------
gdufs = unary_union(shapes["gdufs"]) if "gdufs" in shapes else None
if gdufs is not None:
    print(f"\n广外校园整体：{gdufs.geom_type}，面积 {gdufs.area / 10000:.2f} 公顷")
    if gdufs.geom_type == "MultiPolygon":
        for i, p in enumerate(gdufs.geoms):
            print(f"    部分{i} 与其余部分距离 {min(p.distance(q) for j, q in enumerate(gdufs.geoms) if j != i):.1f}m")

# ---------- 校门 ----------
gates = []
if gdufs is not None:
    for f in ("osm3/barrier.json", "osm3/entrance.json"):
        for e in json.load(open(f, encoding="utf-8"))["elements"]:
            t = e.get("tags", {})
            is_gate = t.get("barrier") == "gate" or t.get("entrance") in (
                "main", "secondary", "exit", "emergency",
            )
            if not is_gate or t.get("entrance") == "shop":
                continue
            g = e.get("geometry") or []
            if g:
                lat, lon = g[0]["lat"], g[0]["lon"]
            elif e.get("lat") is not None:
                lat, lon = e["lat"], e["lon"]
            else:
                continue
            x, y = ll2data(lat, lon)
            pt = Point(x, y)
            inside = gdufs.contains(pt)
            dist = gdufs.boundary.distance(pt)
            if not inside and dist > 40:
                continue
            gates.append(
                {
                    "name": t.get("name") or "",
                    "entrance": t.get("entrance") or "",
                    "barrier": t.get("barrier") or "",
                    "pos": [round(x, 1), round(y, 1)],
                    "inside": inside,
                    "edgeDist": round(dist, 1),
                }
            )

seen = set()
uniq = []
for g in gates:
    k = (round(g["pos"][0]), round(g["pos"][1]))
    if k in seen:
        continue
    seen.add(k)
    uniq.append(g)
uniq.sort(key=lambda g: -g["pos"][1])

print(f"\n广外校园内/紧邻边界的出入口 {len(uniq)} 个：")
for g in uniq:
    print(
        f"   {g['name'] or '(无名)':<12} {g['entrance'] or '-':<10} "
        f"({g['pos'][0]:7.1f}, {g['pos'][1]:7.1f})  距边界 {g['edgeDist']:5.1f}m"
        + ("" if g["inside"] else "  [边界外]")
    )
json.dump(uniq, open("gates.json", "w", encoding="utf-8"), ensure_ascii=False)

# ---------- 渲染 ----------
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


X0, X1, Y0, Y1 = -560, 640, -1000, 720
SCALE = 0.9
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
    line(b["poly"], (255, 60, 60) if b.get("isLib") else (255, 210, 60), 1, close=True)
for w in d["waters"]:
    line(w["poly"], (60, 160, 255), 2, close=True)

# 隔壁学校
for key, col in (("sysu", (255, 0, 255)), ("gzucm", (255, 255, 0))):
    if key in result:
        for p in result[key]["polys"]:
            line(p["outer"], col, 2, close=True)

# 广外两个部分用不同颜色
PART_COL = [(0, 255, 255), (0, 255, 128)]
if "gdufs" in result:
    for i, p in enumerate(result["gdufs"]["polys"]):
        line(p["outer"], PART_COL[i % 2], 4, close=True)

# 校门
f2 = font(18)
for g in uniq:
    sx, sy = P(*g["pos"])
    dr.ellipse([sx - 8, sy - 8, sx + 8, sy + 8], fill=(255, 255, 255), outline=(255, 0, 0), width=3)
    nm = g["name"] or ("主入口" if g["entrance"] == "main" else "入口")
    tw = dr.textlength(nm, font=f2)
    dr.rectangle([sx + 10, sy - 11, sx + 14 + tw, sy + 11], fill=(0, 0, 0))
    dr.text((sx + 12, sy - 11), nm, fill=(255, 255, 255), font=f2)

f3 = font(14)
for gx in range(-500, 641, 100):
    sx, _ = P(gx, 0)
    dr.line([sx, 0, sx, H], fill=(255, 255, 255), width=1)
    dr.text((sx + 2, 2), str(gx), fill=(255, 255, 255), font=f3)
for gy in range(-1000, 721, 100):
    _, sy = P(0, gy)
    dr.line([0, sy, W, sy], fill=(255, 255, 255), width=1)
    dr.text((2, sy + 2), str(gy), fill=(255, 255, 255), font=f3)

OUT = Path(gettempdir()) / "campus_poly_check.jpg"
im.save(OUT, quality=90)
print("\n渲染", OUT, im.size)
