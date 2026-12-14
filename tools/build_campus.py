"""生成前端用的 campus.json（最终版）。

坐标：局部米制，原点 = 图书馆中心；x 向东，y 向北。
数据来源：高德标注瓦片（建筑轮廓/水系）+ OpenStreetMap（道路/运动场/建筑名称）+ 人工标注表。
"""
import json, math, os
import numpy as np
import cv2
from PIL import Image, ImageDraw

Z, T = 18, 256
N = 2 ** Z
R = 6
LAT0, LON0 = 23.0655, 113.3927
A = 6378245.0
EE = 0.00669342162296594323

def _tl(x, y):
    r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    r += (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    r += (20 * math.sin(y * math.pi) + 40 * math.sin(y / 3 * math.pi)) * 2 / 3
    r += (160 * math.sin(y / 12 * math.pi) + 320 * math.sin(y * math.pi / 30)) * 2 / 3
    return r

def _tn(x, y):
    r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    r += (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    r += (20 * math.sin(x * math.pi) + 40 * math.sin(x / 3 * math.pi)) * 2 / 3
    r += (150 * math.sin(x / 12 * math.pi) + 300 * math.sin(x / 30 * math.pi)) * 2 / 3
    return r

def gcj2wgs(lat, lon):
    dl = _tl(lon - 105, lat - 35); dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi; m = 1 - EE * math.sin(rad) ** 2; s = math.sqrt(m)
    dl = (dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi)
    dn = (dn * 180) / (A / s * math.cos(rad) * math.pi)
    return lat - dl, lon - dn

def wgs2gcj(lat, lon):
    dl = _tl(lon - 105, lat - 35); dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi; m = 1 - EE * math.sin(rad) ** 2; s = math.sqrt(m)
    dl = (dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi)
    dn = (dn * 180) / (A / s * math.cos(rad) * math.pi)
    return lat + dl, lon + dn

def tc(lat, lon):
    cx = int((lon + 180) / 360 * N)
    r = math.radians(lat)
    cy = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N)
    return cx, cy

GLAT, GLON = wgs2gcj(LAT0, LON0)
ACX, ACY = tc(GLAT, GLON)
MPP = 156543.03392 * math.cos(math.radians(LAT0)) / N
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

def amappx2ll(px, py):
    wx = px + (ACX - R) * T; wy = py + (ACY - R) * T
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return gcj2wgs(lat, lon)

def ll2local0(lat, lon):
    return (lon - LON0) * M_LON, (lat - LAT0) * M_LAT

def amappx2local0(px, py):
    return ll2local0(*amappx2ll(px, py))

def poly_area(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))

def centroid(p):
    x, y = p[:, 0], p[:, 1]
    x1, y1 = np.roll(x, -1), np.roll(y, -1)
    cr = x * y1 - x1 * y
    A2 = cr.sum()
    if abs(A2) < 1e-9:
        return float(x.mean()), float(y.mean())
    return float(((x + x1) * cr).sum() / (3 * A2)), float(((y + y1) * cr).sum() / (3 * A2))

def point_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]; xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside

# ---------- 提取 ----------
img = np.array(Image.open("gdufs_amap.png").convert("RGB")).astype(np.int16)
H, W, _ = img.shape
r_, g_, b_ = img[..., 0], img[..., 1], img[..., 2]

def near(t, tol=10):
    return (np.abs(r_ - t[0]) <= tol) & (np.abs(g_ - t[1]) <= tol) & (np.abs(b_ - t[2]) <= tol)

mask_bldg = near((236, 240, 221)) | near((252, 249, 242)) | near((238, 235, 211))
mask_water = near((173, 210, 255), 12)

def comps(mask, min_area, sep=5):
    m = mask.astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m2 = cv2.dilate(cv2.erode(m, np.ones((sep, sep), np.uint8)), np.ones((sep, sep), np.uint8)) if sep else m
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m2, connectivity=8)
    out = []
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < min_area:
            continue
        sub = (lab == i).astype(np.uint8) * 255
        if sep:
            sub = cv2.dilate(sub, np.ones((sep, sep), np.uint8))
        cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if cnts:
            out.append(max(cnts, key=cv2.contourArea))
    return out

bldg_c = comps(mask_bldg, 260, 5)
water_c = comps(mask_water, 400, 0)

LIB_IDX = 112

# ── 误提取清单（对齐后的卫星图逐个核对） ──────────────────────────
# 高德标注瓦片把「球场 / 田径场 / 空地 / 树丛」也画成了建筑色，颜色分割后
# 被当成建筑提取出来。放到 3D 里就是一堆挡在路中间、压在球场上面的方块。
#
#   COURT  球场/运动场：与 OSM leisure=pitch 重叠，OSM 已有权威多边形 → 删
#   TRACK  田径场整体轮廓（OSM 只有内场足球场，没有跑道）→ 转成 leisure 的 track
#   EMPTY  卫星图上是空地 / 树丛 / 草地，没有任何建筑 → 删
#   FRAG   真实建筑旁边的碎片（<250㎡，与同名大建筑重复）→ 删
#   EXTRA  确实是球场、但 OSM 没画 pitch 的 → 保留轮廓，转成 leisure 的 pitch
COURT_IDS = set(range(53, 61)) | set(range(69, 80)) | set(range(126, 131)) \
    | set(range(137, 143)) | set(range(148, 154)) | {85, 91, 93}
TRACK_IDS = {26, 98}
EMPTY_IDS = {9, 27, 43, 89, 97, 160, 218, 266, 292, 306}
FRAG_IDS = {198, 289, 305, 322}
EXTRA_COURT_IDS = {53, 55, 57, 59, 69, 71, 73, 75, 77}
# 111 = 图书馆前广场边的路边停车带（高德瓦片把它画成了建筑色）
DROP_IDS = {111} | (COURT_IDS - EXTRA_COURT_IDS) | EMPTY_IDS | FRAG_IDS
TO_LEISURE = TRACK_IDS | EXTRA_COURT_IDS
print("误提取剔除：球场 %d + 空地 %d + 碎片 %d + 停车带 1 = %d；转成运动设施 %d"
      % (len(COURT_IDS) - len(EXTRA_COURT_IDS), len(EMPTY_IDS), len(FRAG_IDS),
         len(DROP_IDS), len(TO_LEISURE)))

lib_px = bldg_c[LIB_IDX].reshape(-1, 2).astype(np.float64)
lib_l0 = np.array([amappx2local0(x, y) for x, y in lib_px])
LIB_C = np.array(centroid(lib_l0))
print("图书馆中心 local0 =", LIB_C, " 面积 =", round(poly_area(lib_px) * MPP * MPP), "m2")

def L(p0):
    return p0 - LIB_C

# ---------- 校园范围（OSM 官方多边形，local 坐标） ----------
# 来源：OSM relation 13900183「广东外语外贸大学(大学城校区)」。
# 该 relation 是多部分多边形：教学区 + 生活区，两部分之间隔着中环东路。
# 它的 outer way 就是实测的 barrier=wall / fence 线，所以边界即围墙。
# 之前用的手工多边形范围过大，把贝岗村、中大东校园、广中医都包了进来。
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

_campus_src = json.load(open("campus_poly.json", encoding="utf-8"))
CAMPUS_PARTS = []
for _i, _p in enumerate(_campus_src["gdufs"]["polys"]):
    CAMPUS_PARTS.append({
        "name": "教学区" if _i == 0 else "生活区",
        "outer": _p["outer"],
        "area": _p["area"],
    })
CAMPUS_SHAPE = unary_union([Polygon(p["outer"]) for p in CAMPUS_PARTS])
CAMPUS_BUFFER = 80.0   # 道路裁剪范围：校园外 80m，保留校门连接路与中环东路
CAMPUS_ZONE = CAMPUS_SHAPE.buffer(CAMPUS_BUFFER)

# 兼容旧字段：外包矩形（仅用于粗略判断，不再用于精确筛选）
_minx, _miny, _maxx, _maxy = CAMPUS_SHAPE.bounds
CAMPUS_POLY = [(_minx, _miny), (_maxx, _miny), (_maxx, _maxy), (_minx, _maxy)]

print("校园范围：%d 个部分，合计 %.2f 公顷" % (len(CAMPUS_PARTS), CAMPUS_SHAPE.area / 10000))
for _p in CAMPUS_PARTS:
    print("   %-6s %.2f 公顷" % (_p["name"], _p["area"] / 10000))


def in_campus(x, y):
    return CAMPUS_SHAPE.contains(Point(x, y))


def in_zone(x, y):
    return CAMPUS_ZONE.contains(Point(x, y))

# ---------- 建筑 ----------
buildings = []
extra_leisure = []   # 从「建筑」纠正回「运动设施」的轮廓
_dropped_outside = 0
for i, c in enumerate(bldg_c):
    if i in DROP_IDS:
        continue
    px = c.reshape(-1, 2).astype(np.float64)
    l0 = np.array([amappx2local0(x, y) for x, y in px])
    cx, cy = centroid(l0)
    # 注意：in_campus 用的是数据坐标（原点=图书馆），l0 是瓦片中心坐标，需减去 LIB_C
    dcx, dcy = cx - LIB_C[0], cy - LIB_C[1]
    if not in_campus(dcx, dcy):
        # 质心在外，但大部分面积在内（骑在边界上的建筑）也保留
        try:
            _poly = Polygon([(x - LIB_C[0], y - LIB_C[1]) for x, y in l0])
            if not _poly.is_valid:
                _poly = _poly.buffer(0)
            if _poly.area <= 0 or CAMPUS_SHAPE.intersection(_poly).area / _poly.area < 0.5:
                _dropped_outside += 1
                continue
        except Exception:
            _dropped_outside += 1
            continue
    area = poly_area(px) * MPP * MPP
    if area < 90:
        continue
    simp = cv2.approxPolyDP(c, 2.4, True).reshape(-1, 2).astype(np.float64)
    l0s = np.array([amappx2local0(x, y) for x, y in simp])
    loc = L(l0s)

    # 高德把球场/田径场画成了建筑色：纠正回 leisure，不进 buildings
    if i in TO_LEISURE:
        _is_track = i in TRACK_IDS
        extra_leisure.append({
            "kind": "track" if _is_track else "pitch",
            "sport": "athletics" if _is_track else "tennis",
            "name": "真草场" if i == 26 else ("假草场" if i == 98 else None),
            "fromAmap": True,
            "poly": [[round(float(x), 2), round(float(y), 2)] for x, y in loc],
            "center": [round(float(dcx), 2), round(float(dcy), 2)],
            "area": round(area, 1),
        })
        continue

    rect = cv2.minAreaRect(l0s.astype(np.float32))
    (rcx, rcy), (rw, rh), rang = rect
    buildings.append({
        "id": i,
        "poly": [[round(float(x), 2), round(float(y), 2)] for x, y in loc],
        "area": round(area, 1),
        "center": [round(float(dcx), 2), round(float(dcy), 2)],
        "rect": {"c": [round(float(rcx - LIB_C[0]), 2), round(float(rcy - LIB_C[1]), 2)],
                 "w": round(float(rw), 2), "h": round(float(rh), 2), "ang": round(float(rang), 2)},
        "isLib": i == LIB_IDX,
    })
print("校园内建筑:", len(buildings), " 剔除校外:", _dropped_outside,
      " 纠正为运动设施:", len(extra_leisure))

# ---------- 水系 ----------
waters = []
for c in water_c:
    px = c.reshape(-1, 2).astype(np.float64)
    l0 = np.array([amappx2local0(x, y) for x, y in px])
    cx, cy = centroid(l0)
    # 与建筑同理：in_campus 用数据坐标，需减去 LIB_C
    if not in_campus(cx - LIB_C[0], cy - LIB_C[1]):
        continue
    area = poly_area(px) * MPP * MPP
    simp = cv2.approxPolyDP(c, 3.0, True).reshape(-1, 2).astype(np.float64)
    l0s = np.array([amappx2local0(x, y) for x, y in simp])
    waters.append({"poly": [[round(float(x), 2), round(float(y), 2)] for x, y in L(l0s)],
                   "area": round(area, 1),
                   "center": [round(float(cx - LIB_C[0]), 2), round(float(cy - LIB_C[1]), 2)]})
waters.sort(key=lambda w: -w["area"])

# 合并被桥/窄口切开的相邻水体（语心湖被三座拱桥分成几段）
try:
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    polys = []
    for w in waters:
        if w["area"] < 400:
            continue
        try:
            p = Polygon(w["poly"])
            if p.is_valid and p.area > 100:
                polys.append(p)
        except Exception:
            pass
    if polys:
        merged = unary_union([p.buffer(14) for p in polys]).buffer(-14)
        geoms = list(getattr(merged, "geoms", [merged]))
        new_waters = []
        for g in geoms:
            if g.is_empty or g.area < 400:
                continue
            ext = list(g.exterior.coords)[:-1]
            new_waters.append({
                "poly": [[round(x, 2), round(y, 2)] for x, y in ext],
                "area": round(g.area, 1),
                "center": [round(g.centroid.x, 2), round(g.centroid.y, 2)],
            })
        # 保留未参与合并的小水体
        for w in waters:
            if w["area"] < 400:
                new_waters.append(w)
        new_waters.sort(key=lambda w: -w["area"])
        print("水体合并: %d -> %d" % (len(waters), len(new_waters)))
        waters = new_waters
except Exception as ex:
    print("水体合并跳过:", ex)

# 语心湖 = 离图书馆最近的大水体
lake = None
for w in waters:
    d = math.hypot(w["center"][0], w["center"][1])
    if w["area"] > 4000 and d < 300:
        if lake is None or d < lake[0]:
            lake = (d, w)
if lake:
    lake[1]["name"] = "语心湖"
    print("语心湖:", lake[1]["center"], "面积", lake[1]["area"])
print("水系:", len(waters))

# ---------- OSM 命名 ----------
# 之前用关键词白名单（GDUFS_KEYS）过滤，但「栋」太宽泛，会把广中医的教师公寓、
# 1-7 栋等误收进来。现在校园多边形是准确的，直接按「OSM 建筑是否落在校园内」筛选。
# osm2 的 bbox 更大、命名更全（163 栋 / 109 有名），优先用它。
osm_named = []
for _src in ("osm2/building.json", "osm/building.json"):
    if not os.path.exists(_src):
        continue
    for e in json.load(open(_src, encoding="utf-8")).get("elements", []):
        g = e.get("geometry") or []
        nm = e.get("tags", {}).get("name")
        if len(g) < 3 or not nm:
            continue
        poly = np.array([ll2local0(p["lat"], p["lon"]) for p in g])
        c = centroid(poly)
        dcx, dcy = c[0] - LIB_C[0], c[1] - LIB_C[1]
        if not in_campus(dcx, dcy):
            continue          # 隔壁学校（中大东校园、广中医、广药科）直接排除
        osm_named.append({"name": nm, "c": (dcx, dcy), "src": _src})

# 同一栋建筑在两个文件里都有时以 osm2 为准（去重按名称+位置）
_seen = {}
for o in osm_named:
    k = (o["name"], round(o["c"][0] / 20), round(o["c"][1] / 20))
    if k not in _seen or o["src"].startswith("osm2"):
        _seen[k] = o
osm_named = list(_seen.values())
print("OSM 校园内命名建筑:", len(osm_named))

# 名称规范化：OSM 的「大学城校区图书馆 / 门诊部」等带前缀，统一成校园内常用叫法
NAME_FIX = {
    "大学城校区图书馆": "图书馆",
    "大学城校区门诊部": "门诊部",
    "uSmile 昆仑好客": "又康超市",
}

# 同名歧义：OSM 里「教学楼A栋」有两个（广外一个、广中医一个），
# 广外的那个已在上面按校园范围筛掉，这里无需额外处理。

for b in buildings:
    best, bd = None, 1e9
    for o in osm_named:
        d = math.hypot(b["center"][0] - o["c"][0], b["center"][1] - o["c"][1])
        if d < bd:
            best, bd = o, d
    if best and bd < 45:
        b["name"] = NAME_FIX.get(best["name"], best["name"])

# ---------- 人工标注：预设地点（Amap 像素坐标 -> local） ----------
MANUAL = [
    # (名称, Amap px, 类别, 简介)
    ("图书馆", None, "library", "6层，2.8万㎡，欧陆式风格。馆藏纸质文献308万册、语种35种；一至三层7:00-24:00开放。门前广场是毕业季打卡地。"),
    ("语心湖", None, "lake", "校区核心水景，湖上有三座石拱桥，常有黑天鹅栖息。"),
    ("钟楼", (1513, 1029), "landmark", "校区标志性钟楼，位于图书馆前广场与语心湖交汇处（位置为近似）。"),
    ("教工活动中心", (1260, 871), "building", "会堂西南翼，设有乒乓球室、桌球室、舞厅等。"),
    ("艺术楼", (1505, 812), "building", "5层，1.27万㎡，音乐楼/美术楼/舞蹈楼组成扇形半围合结构。"),
    ("体育中心", (1665, 903), "sports", "大学城体育中心，含体育场与体育馆。"),
    ("足球场", (982, 903), "sports", "标准足球场。"),
    ("游泳池", (1116, 748), "sports", "标准游泳池。"),
    ("篮球场", (950, 1078), "sports", "室外篮球场群。"),
    ("羽毛球场", None, "sports", "室外羽毛球场。"),
    ("真草场", None, "sports", "400 米标准田径场（真草），紧邻体育馆。"),
    ("假草场", None, "sports", "400 米标准田径场（假草），位于图书馆后方，旁有篮球场。"),
    ("门诊部", None, "service", "校门诊部，位于北苑1栋后方。工作日8:30-12:00、14:00-17:10，急诊24小时。"),
    ("又康超市", (1222, 2101), "service", "校内最大的生活超市，位于4栋与7栋之间。"),
    ("学生服务中心", (1201, 2122), "service", "失物招领、借伞、校园咨询、寄存、打印、校园卡补办等。"),
    ("创业孵化基地", (1371, 2298), "service", "创新创业实践指导与学生创业团队办公场所。"),
]

# ---------- 校门 ----------
# 官方清单来源：广外学工《@2024级新生：请查收大学城校区超全攻略》
#   教学区：正大门(面向外环东路)、校名石门(面向广外东路)、A座门(面向中环东路)
#   生活区：1号门(面向中环东路)、2号门(面向广外东路)、3号门(面向内环东路)、4号门(面向广外西路)
# 坐标来源：OSM barrier=gate 节点 + 道路穿越校园边界的交点 + 腾讯地图校门标注(GCJ-02 已转 WGS-84)
#          三者交叉验证；正大门/A座门/校名石门另有腾讯地图标注与公交站「广外正门」「广外」佐证。
GATES = [
    # (名称, 所属, x, y, 类型, 面向道路, 通行说明, 是否作为预设地点)
    # 同一道门的入口/出口在 OSM 里是两个节点，3D 模型都要建，但预设地点只保留一个。
    ("正大门", "教学区", 241.7, 188.0, "main", "大学城外环东路", "行人、非机动车及机动车 24 小时通行。", True),
    ("正大门(出口)", "教学区", 264.9, 159.2, "main", "大学城外环东路", "行人、非机动车及机动车 24 小时通行。", False),
    ("校名石门", "教学区", 472.4, -367.2, "main", "大学城广外东路", "行人、非机动车及机动车 07:00-24:00 通行。", True),
    ("校名石门(出口)", "教学区", 457.1, -391.1, "main", "大学城广外东路", "行人、非机动车及机动车 07:00-24:00 通行。", False),
    ("A座门", "教学区", 104.7, -311.2, "main", "大学城中环东路", "教学楼西南门，行人、非机动车及机动车 24 小时通行；门外有「广外」公交站。", True),
    ("1号门", "生活区", 87.3, -386.0, "main", "大学城中环东路", "行人、非机动车 24 小时通行；机动车仅限 00:00-07:00。门外有「广外」公交站。", True),
    ("2号门", "生活区", 116.3, -718.9, "main", "大学城广外东路", "行人、非机动车及机动车 07:00-24:00 通行。", True),
    ("3号门", "生活区", -133.8, -885.7, "secondary", "大学城内环东路", "行人 06:00-24:00 通行。", True),
    ("4号门", "生活区", -103.3, -612.9, "secondary", "大学城广外西路", "行人、非机动车 06:30-23:30 通行；机动车禁止通行。过马路即贝岗美食街。", True),
    ("应急门(西)", "教学区", -115.9, 394.1, "emergency", "大学城广外西路", "应急出入口，日常不开放。", False),
    ("应急门(北)", "教学区", -38.2, 531.4, "emergency", "大学城广外西路", "应急出入口，日常不开放。", False),
    ("步行口(教学区)", "教学区", 146.8, -364.2, "pedestrian", "大学城中环东路", "步行通道。", False),
    ("步行口(生活区)", "生活区", -197.1, -832.6, "pedestrian", "大学城广外西路", "步行通道。", False),
]

gates = []
for name, part, gx, gy, kind, faces, desc, primary in GATES:
    gates.append({
        "name": name, "part": part, "kind": kind,
        "pos": [round(gx, 1), round(gy, 1)],
        "faces": faces, "desc": desc, "primary": primary,
    })
print("校门:", len(gates), "（其中预设地点 %d 个）" % sum(1 for g in gates if g["primary"]))

pois = []
for name, px, kind, desc in MANUAL:
    if px is None:
        continue
    x, y = amappx2local0(*px)
    lx, ly = x - LIB_C[0], y - LIB_C[1]
    pois.append({"name": name, "kind": kind, "desc": desc,
                 "pos": [round(lx, 2), round(ly, 2)]})

# 直接给数据坐标的预设地点（位置来自 OSM 要素 / 卫星图实测，比 Amap 像素标注可靠）
POST_POIS = [
    ("真草场", (148.0, 394.0), "sports", "400 米标准田径场（真草），紧邻体育馆。"),
    ("假草场", (-142.0, 95.0), "sports", "400 米标准田径场（假草），位于图书馆后方，旁有篮球场。"),
    ("门诊部", (-120.0, -226.0), "service", "校门诊部，位于北苑1栋后方。工作日8:30-12:00、14:00-17:10，急诊24小时。"),
    ("羽毛球场", (-157.0, 228.0), "sports", "室外羽毛球场，位于假草场与泳池之间。"),
]
for name, pos, kind, desc in POST_POIS:
    pois.append({"name": name, "kind": kind, "desc": desc, "pos": [pos[0], pos[1]]})

# 图书馆、语心湖
pois.insert(0, {"name": "图书馆", "kind": "library", "desc": MANUAL[0][3], "pos": [0.0, 0.0]})
if lake:
    pois.insert(1, {"name": "语心湖", "kind": "lake", "desc": MANUAL[1][3], "pos": lake[1]["center"]})
# 校门也进入预设地点（可作为导航起点/终点）。同一道门的入口/出口只保留一个。
for g in gates:
    if not g["primary"]:
        continue
    pois.append({
        "name": g["name"], "kind": "gate",
        "desc": "%s · 面向%s。%s" % (g["part"], g["faces"], g["desc"]),
        "pos": g["pos"], "part": g["part"], "gateKind": g["kind"],
    })
print("预设地点:", len(pois))
for p in pois:
    print("   %-12s %-10s (%7.1f, %7.1f)" % (p["name"], p["kind"], p["pos"][0], p["pos"][1]))

# ---------- 建筑高度与类别 ----------
def classify(b):
    nm = b.get("name", "")
    a = b["area"]
    if b["isLib"]:
        return "library", 27.0, 6
    if "教学楼" in nm:
        return "teaching", 24.0, 6
    if "北苑" in nm or nm.endswith("栋") or "教师公寓" in nm:
        return "dorm", 22.0, 7
    if "大会堂" in nm:
        return "hall", 15.0, 3
    if "艺术楼" in nm:
        return "art", 20.0, 5
    if "体育馆" in nm:
        return "gym", 13.0, 2
    if "办公楼" in nm:
        return "office", 22.0, 6
    if "门诊部" in nm or "后勤楼" in nm:
        return "service", 12.0, 3
    if "学术报告厅" in nm:
        return "hall", 14.0, 3
    if a > 2500:
        return "teaching", 22.0, 5
    if a > 900:
        return "dorm", 20.0, 6
    if a > 300:
        return "small", 9.0, 2
    return "tiny", 4.5, 1

for b in buildings:
    kind, h, fl = classify(b)
    b["kind"] = kind
    b["height"] = h
    b["floors"] = fl
    if b["isLib"]:
        b["name"] = "图书馆"

# ---------- 道路 ----------
# 只保留与「校园 + 80m 缓冲」相交的道路，并裁剪到该范围。
# 这样既去掉了校外远端路网（贝岗村、广中医、中大那边的路），
# 又保留了校门连接路和两部分之间的中环东路（教学区↔生活区的唯一通道）。
roads = []
_road_src = None
for src in ("osm2/highway.json", "osm/highway.json"):
    if os.path.exists(src):
        _road_src = src
        break
if _road_src:
    d = json.load(open(_road_src, encoding="utf-8"))
    for e in d.get("elements", []):
        g = e.get("geometry") or []
        if len(g) < 2:
            continue
        tags = e.get("tags", {})
        hw = tags.get("highway", "unclassified")
        if hw in ("motorway", "motorway_link"):
            continue                      # 高速公路/匝道不纳入
        pts = [ll2local0(q["lat"], q["lon"]) for q in g]
        pts = [(x - LIB_C[0], y - LIB_C[1]) for x, y in pts]
        ls = LineString(pts)
        if not ls.intersects(CAMPUS_ZONE):
            continue
        clipped = ls.intersection(CAMPUS_ZONE)
        if clipped.is_empty:
            continue
        segs = [clipped] if clipped.geom_type == "LineString" else [
            s for s in getattr(clipped, "geoms", []) if s.geom_type == "LineString"
        ]
        for seg in segs:
            if seg.length < 3:
                continue
            roads.append({
                "type": hw,
                "name": tags.get("name"),
                "pts": [[round(x, 2), round(y, 2)] for x, y in seg.coords],
            })
print("道路:", len(roads), "（已裁剪到校园外 %dm）" % CAMPUS_BUFFER)

# ---------- 运动设施 ----------
leisure = []
if os.path.exists("osm2/leisure.json"):
    d = json.load(open("osm2/leisure.json", encoding="utf-8"))
    for e in d.get("elements", []):
        g = e.get("geometry") or []
        if len(g) < 3:
            continue
        tags = e.get("tags", {})
        pts = [ll2local0(q["lat"], q["lon"]) for q in g]
        pts = [(x - LIB_C[0], y - LIB_C[1]) for x, y in pts]
        cx = sum(q[0] for q in pts) / len(pts); cy = sum(q[1] for q in pts) / len(pts)
        if not in_campus(cx, cy):
            continue
        leisure.append({"kind": tags.get("leisure"), "sport": tags.get("sport"), "name": tags.get("name"),
                        "poly": [[round(x, 2), round(y, 2)] for x, y in pts],
                        "center": [round(cx, 2), round(cy, 2)]})
# 追加从「建筑」纠正回来的球场 / 田径场轮廓
leisure.extend(extra_leisure)
print("运动设施:", len(leisure), "（其中 %d 个来自高德误提取的纠正）" % len(extra_leisure))

# ---------- 导航路网 ----------
# 注意：中环东路是 primary 道路，但它夹在教学区和生活区之间，是两区之间唯一的通道。
# 之前把 primary/secondary/tertiary 全部排除，导致两个校区在导航图里不连通 —— 已修正。
# 只排除高速公路。
NAV_EXCLUDE = ("motorway", "motorway_link")

def build_graph(roads):
    nodes = {}
    def nid(x, y):
        k = (round(x, 1), round(y, 1))
        if k not in nodes:
            nodes[k] = len(nodes)
        return nodes[k]
    edges = set()
    for rd in roads:
        if rd["type"] in NAV_EXCLUDE:
            continue
        ids = [nid(x, y) for x, y in rd["pts"]]
        for a, b in zip(ids, ids[1:]):
            if a != b:
                edges.add((min(a, b), max(a, b)))
    return nodes, sorted(edges)

nodes, edges = build_graph(roads)

# 连通性检查与修复
def _components(n, edge_list):
    parent = list(range(n))
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for a, b in edge_list:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    comp = {}
    for i in range(n):
        comp.setdefault(find(i), []).append(i)
    return comp, find

_nodes = list(nodes.keys())
_n = len(_nodes)
_edge_set = set(edges)

def _heal(max_gap=30.0, rounds=6):
    """把断开的路段接起来。

    OSM 道路常有几十厘米到几米的错位（不同绘制者、不同时间），
    再加上裁剪到缓冲范围时产生的断头，路网会碎成很多小块。
    这里对每个孤立分量，找它到主分量的最近点对，距离足够近就补一条边。
    """
    added = 0
    for _ in range(rounds):
        comp, find = _components(_n, sorted(_edge_set))
        if len(comp) <= 1:
            break
        main = max(comp.values(), key=len)
        main_set = set(main)
        best_pair = None
        for members in comp.values():
            if members is main:
                continue
            # 该分量到主分量的最近点对
            for a in members:
                ax, ay = _nodes[a]
                for b in main_set:
                    bx, by = _nodes[b]
                    d2 = (ax - bx) ** 2 + (ay - by) ** 2
                    if best_pair is None or d2 < best_pair[0]:
                        best_pair = (d2, a, b)
            if best_pair and best_pair[0] <= max_gap * max_gap:
                break
        if not best_pair or best_pair[0] > max_gap * max_gap:
            break
        _, a, b = best_pair
        _edge_set.add((min(a, b), max(a, b)))
        added += 1
    return added

_added = _heal()
comp, _find = _components(_n, sorted(_edge_set))
print("路网: 节点", _n, "边", len(_edge_set), " 连通分量", len(comp),
      "（补接 %d 条）" % _added)
if len(comp) > 1:
    sizes = sorted((len(v) for v in comp.values()), reverse=True)
    print("   ⚠ 仍有不连通分量，大小:", sizes[:8])

# 验证两个校区之间可通行
def _nearest(x, y):
    best, bd = None, 1e9
    for i, (nx, ny) in enumerate(_nodes):
        v = math.hypot(nx - x, ny - y)
        if v < bd:
            best, bd = i, v
    return best

_a = _nearest(0, 0)              # 图书馆（教学区）
_b = _nearest(-60, -600)         # 生活区中部
print("   教学区↔生活区连通:", "是" if _find(_a) == _find(_b) else "否")

# 校门是否都能接入路网
_unreach = []
for g in gates:
    gi = _nearest(*g["pos"])
    if _find(gi) != _find(_a):
        _unreach.append(g["name"])
print("   校门无法接入路网:", _unreach if _unreach else "无")

nodes = {k: i for i, k in enumerate(_nodes)}
edges = sorted(_edge_set)

out = {
    "meta": {
        "originLatLon": [round(LAT0 + LIB_C[1] / M_LAT, 6), round(LON0 + LIB_C[0] / M_LON, 6)],
        "unit": "meter", "xAxis": "east", "yAxis": "north",
        "source": "建筑/水系轮廓：自动提取自高德标注瓦片；校园边界/道路/运动场/建筑名称/校门：OpenStreetMap (ODbL)；校门名称与通行时间：广外学工官方新生攻略",
    },
    "campusPolys": CAMPUS_PARTS,
    "campusPoly": CAMPUS_POLY,
    "gates": gates,
    "buildings": buildings,
    "waters": waters,
    "roads": roads,
    "leisure": leisure,
    "pois": pois,
    "graph": {"nodes": [[round(k[0], 1), round(k[1], 1)] for k in nodes.keys()], "edges": edges},
}
json.dump(out, open("campus.json", "w", encoding="utf-8"), ensure_ascii=False)
print("saved campus.json", round(os.path.getsize("campus.json") / 1024), "KB")

# ---------- 校验图 ----------
S = 0.85
x0, y0, x1, y1 = -420, -1010, 640, 760
Wd, Hd = int((x1 - x0) * S), int((y1 - y0) * S)
im = Image.new("RGB", (Wd, Hd), (26, 34, 26))
d = ImageDraw.Draw(im)
def P(x, y):
    return ((x - x0) * S, (y1 - y) * S)
# 校园边界（两部分）
for _p in CAMPUS_PARTS:
    d.polygon([P(*q) for q in _p["outer"]], outline=(255, 255, 255))
for w in waters:
    d.polygon([P(*p) for p in w["poly"]], fill=(50, 110, 190))
for rd in roads:
    col = (190, 190, 190) if rd["type"] in ("service", "unclassified", "residential") else (110, 110, 110)
    if rd["type"] in ("footway", "path", "cycleway", "steps"):
        col = (235, 195, 110)
    d.line([P(*p) for p in rd["pts"]], fill=col, width=2)
for l in leisure:
    d.polygon([P(*p) for p in l["poly"]], outline=(110, 240, 110))
KC = {"library": (255, 0, 255), "teaching": (240, 150, 60), "dorm": (230, 200, 120),
      "hall": (220, 110, 110), "art": (200, 130, 220), "gym": (120, 200, 240),
      "office": (170, 190, 220), "service": (160, 220, 170), "small": (150, 150, 150), "tiny": (110, 110, 110)}
for b in buildings:
    d.polygon([P(*p) for p in b["poly"]], fill=KC.get(b["kind"], (200, 200, 200)), outline=(255, 255, 255))
    if b.get("name"):
        d.text(P(*b["center"]), b["name"], fill=(255, 255, 0))
for g in gates:
    X, Y = P(*g["pos"])
    d.rectangle([X - 5, Y - 5, X + 5, Y + 5], fill=(255, 80, 80), outline=(255, 255, 255))
    d.text((X + 7, Y - 5), g["name"], fill=(255, 120, 120))
for p in pois:
    if p["kind"] == "gate":
        continue
    X, Y = P(*p["pos"])
    d.ellipse([X - 5, Y - 5, X + 5, Y + 5], fill=(0, 255, 255), outline=(0, 0, 0))
    d.text((X + 7, Y - 5), p["name"], fill=(0, 255, 255))
im.save("campus_check.png")
print("saved campus_check.png", im.size)
