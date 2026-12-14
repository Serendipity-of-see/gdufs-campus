"""把 OSM gate 节点与官方校门清单对应起来。

官方清单（广外学工 2024 新生攻略）：
  教学区：正大门(面向外环东路)、校名石门(面向广外东路)、A座门(面向中环东路)
  生活区：1号门(面向中环东路)、2号门(面向广外东路)、3号门(面向内环东路)、4号门(面向广外西路)
  另有「教学楼西南门」（广外站公交站旁）

做法：对每个候选出入口，求它属于校园哪个部分、面朝哪条命名道路、是否在围栏线上。
"""
import json
import math

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

LAT0, LON0 = 23.0655, 113.3927
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

d = json.load(open("campus.json", encoding="utf-8"))
LATo, LONo = d["meta"]["originLatLon"]
LIB_C = ((LONo - LON0) * M_LON, (LATo - LAT0) * M_LAT)


def ll2data(lat, lon):
    return (lon - LON0) * M_LON - LIB_C[0], (lat - LAT0) * M_LAT - LIB_C[1]


cp = json.load(open("campus_poly.json", encoding="utf-8"))
parts = [Polygon(p["outer"]) for p in cp["gdufs"]["polys"]]
PART_NAME = ["教学区", "生活区"]
campus = unary_union(parts)

# 命名道路
named_roads = {}
for r in d["roads"]:
    if r.get("name"):
        named_roads.setdefault(r["name"], []).append(LineString(r["pts"]))

# 围栏线（用于判断 gate 是否落在围栏上）
fence_lines = []
for e in json.load(open("osm3/barrier.json", encoding="utf-8"))["elements"]:
    t = e.get("tags", {})
    if t.get("barrier") not in ("fence", "wall"):
        continue
    g = e.get("geometry") or []
    if len(g) >= 2:
        fence_lines.append(LineString([ll2data(p["lat"], p["lon"]) for p in g]))

# 候选：所有 barrier=gate 节点 + 边界附近的 entrance 节点
cands = []
for f in ("osm3/barrier.json", "osm3/entrance.json"):
    for e in json.load(open(f, encoding="utf-8"))["elements"]:
        t = e.get("tags", {})
        if e.get("lat") is None:
            continue
        if t.get("entrance") == "shop":
            continue
        is_gate = t.get("barrier") == "gate"
        is_ent = t.get("entrance") in ("main", "secondary", "exit", "emergency")
        if not (is_gate or is_ent):
            continue
        x, y = ll2data(e["lat"], e["lon"])
        pt = Point(x, y)
        dist = campus.boundary.distance(pt)
        if dist > 30:
            continue
        cands.append(
            {
                "pos": (x, y),
                "name": t.get("name") or "",
                "barrier": t.get("barrier") or "",
                "entrance": t.get("entrance") or "",
                "src": f.split("/")[1],
                "dist": dist,
            }
        )

seen = set()
uniq = []
for c in cands:
    k = (round(c["pos"][0]), round(c["pos"][1]))
    if k in seen:
        continue
    seen.add(k)
    uniq.append(c)

print(f"校园边界 30m 内的出入口候选 {len(uniq)} 个\n")
hdr = f"{'类型':<10} {'名称':<10} {'entrance':<10} {'坐标':<18} {'所属':<7} {'距边界':>7} {'最近命名道路':<26} {'距路':>6}"
print(hdr)
print("-" * len(hdr))

rows = []
for c in uniq:
    pt = Point(*c["pos"])
    part = "?"
    for i, p in enumerate(parts):
        if p.contains(pt):
            part = PART_NAME[i]
            break
    if part == "?":
        # 归属最近的
        dd = [p.distance(pt) for p in parts]
        part = PART_NAME[dd.index(min(dd))] + "(外)"
    # 最近命名道路
    best, bd = None, 1e9
    for nm, lines in named_roads.items():
        for ls in lines:
            v = ls.distance(pt)
            if v < bd:
                best, bd = nm, v
    # 是否贴着围栏
    fd = min((fl.distance(pt) for fl in fence_lines), default=1e9)
    rows.append((c, part, best, bd, fd))

rows.sort(key=lambda r: (r[1], -r[0]["pos"][1]))
for c, part, road, rd, fd in rows:
    kind = "gate" if c["barrier"] == "gate" else "entrance"
    print(
        f"{kind:<10} {c['name'] or '(无名)':<10} {c['entrance'] or '-':<10} "
        f"({c['pos'][0]:7.1f},{c['pos'][1]:7.1f}) {part:<7} {c['dist']:7.1f} "
        f"{road or '-':<26} {rd:6.1f}"
    )

print("\n=== 校园边界各段朝外方向上的命名道路（帮助判断「面向XX路」）===")
for i, p in enumerate(parts):
    print(f"\n{PART_NAME[i]} 边界 {p.length:.0f}m")
    # 沿边界每 40m 取点，统计最近的命名道路
    import itertools
    ring = p.exterior
    n = int(ring.length // 40)
    hits = {}
    for k in range(n):
        pt = ring.interpolate(k * 40)
        best, bd = None, 1e9
        for nm, lines in named_roads.items():
            for ls in lines:
                v = ls.distance(pt)
                if v < bd:
                    best, bd = nm, v
        if bd < 90:
            hits.setdefault(best, []).append((pt.x, pt.y))
    for nm, pts in sorted(hits.items(), key=lambda kv: -len(kv[1])):
        xs = [q[0] for q in pts]
        ys = [q[1] for q in pts]
        print(
            f"   {nm:<22} {len(pts):3d} 段  x[{min(xs):6.0f},{max(xs):6.0f}] y[{min(ys):6.0f},{max(ys):6.0f}]"
        )
