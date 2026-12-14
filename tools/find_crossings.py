"""找出所有穿过校园边界的道路 —— 道路穿墙处即校门。

对每条道路与校园边界求交点，输出交点坐标、所在校园部分、附近最近的门节点。
"""
import json
import math

from shapely.geometry import LineString, MultiPoint, Point, Polygon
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

# 已知 OSM 门节点
gate_nodes = []
for f in ("osm3/barrier.json", "osm3/entrance.json"):
    for e in json.load(open(f, encoding="utf-8"))["elements"]:
        t = e.get("tags", {})
        if e.get("lat") is None or t.get("entrance") == "shop":
            continue
        if t.get("barrier") != "gate" and not t.get("entrance"):
            continue
        x, y = ll2data(e["lat"], e["lon"])
        gate_nodes.append({"pos": (x, y), "name": t.get("name") or "", "entrance": t.get("entrance") or "", "barrier": t.get("barrier") or ""})

# 命名道路
named = {}
for r in d["roads"]:
    if r.get("name"):
        named.setdefault(r["name"], []).append(LineString(r["pts"]))


def nearest_road(pt):
    best, bd = None, 1e9
    for nm, lines in named.items():
        for ls in lines:
            v = ls.distance(pt)
            if v < bd:
                best, bd = nm, v
    return best, bd


def nearest_gate(pt):
    best, bd = None, 1e9
    for g in gate_nodes:
        v = math.hypot(g["pos"][0] - pt.x, g["pos"][1] - pt.y)
        if v < bd:
            best, bd = g, v
    return best, bd


# 收集所有穿越点
crossings = []
for r in d["roads"]:
    if len(r["pts"]) < 2:
        continue
    ls = LineString(r["pts"])
    if not ls.intersects(campus.boundary):
        continue
    inter = ls.intersection(campus.boundary)
    pts = []
    if inter.geom_type == "Point":
        pts = [inter]
    elif inter.geom_type in ("MultiPoint", "GeometryCollection"):
        pts = [g for g in inter.geoms if g.geom_type == "Point"]
    for pt in pts:
        # 归属哪个部分
        part = "?"
        for i, p in enumerate(parts):
            if p.boundary.distance(pt) < 1.0:
                part = PART_NAME[i]
                break
        crossings.append(
            {
                "pt": (pt.x, pt.y),
                "part": part,
                "road_type": r["type"],
                "road_name": r.get("name") or "",
            }
        )

# 合并 25m 内的穿越点（一条路被多条记录覆盖）
merged = []
for c in crossings:
    hit = None
    for m in merged:
        if math.hypot(m["pt"][0] - c["pt"][0], m["pt"][1] - c["pt"][1]) < 25:
            hit = m
            break
    if hit:
        hit["roads"].add((c["road_type"], c["road_name"]))
    else:
        merged.append({"pt": c["pt"], "part": c["part"], "roads": {(c["road_type"], c["road_name"])}})

merged.sort(key=lambda m: (m["part"], -m["pt"][1]))

print(f"道路穿越校园边界点 {len(merged)} 处\n")
hdr = f"{'所属':<7} {'坐标':<18} {'穿越的道路':<44} {'最近门节点':<22} {'距离':>6}"
print(hdr)
print("-" * 110)
for m in merged:
    pt = Point(*m["pt"])
    roads = ", ".join(
        sorted({f"{t}" + (f"[{n}]" if n else "") for t, n in m["roads"]})
    )[:42]
    g, gd = nearest_gate(pt)
    gtxt = f"{g['name'] or '(无名)'}/{g['entrance'] or g['barrier'] or '-'}" if g else "-"
    print(
        f"{m['part']:<7} ({m['pt'][0]:7.1f},{m['pt'][1]:7.1f}) {roads:<44} {gtxt:<22} {gd:6.1f}"
    )
