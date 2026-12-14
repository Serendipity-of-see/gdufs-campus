"""从高德瓦片图提取建筑/水系轮廓，转成局部米制坐标，输出 campus.json 供前端使用。"""
import json, math, os
import numpy as np
import cv2
from PIL import Image

Z, T = 18, 256
LAT0, LON0 = 23.06467, 113.39856          # 抓图中心（GCJ-02）
N = 2 ** Z
CX = int((LON0 + 180) / 360 * N)
_r = math.radians(LAT0)
CY = int((1 - math.log(math.tan(_r) + 1 / math.cos(_r)) / math.pi) / 2 * N)
R = 6

# ---------- GCJ-02 <-> WGS-84 ----------
A = 6378245.0
EE = 0.00669342162296594323

def _tlat(x, y):
    r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    r += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    r += (20.0 * math.sin(y * math.pi) + 40.0 * math.sin(y / 3.0 * math.pi)) * 2.0 / 3.0
    r += (160.0 * math.sin(y / 12.0 * math.pi) + 320 * math.sin(y * math.pi / 30.0)) * 2.0 / 3.0
    return r

def _tlon(x, y):
    r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    r += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    r += (20.0 * math.sin(x * math.pi) + 40.0 * math.sin(x / 3.0 * math.pi)) * 2.0 / 3.0
    r += (150.0 * math.sin(x / 12.0 * math.pi) + 300.0 * math.sin(x / 30.0 * math.pi)) * 2.0 / 3.0
    return r

def gcj2wgs(lat, lon):
    dlat = _tlat(lon - 105.0, lat - 35.0)
    dlon = _tlon(lon - 105.0, lat - 35.0)
    rad = lat / 180.0 * math.pi
    magic = math.sin(rad)
    magic = 1 - EE * magic * magic
    sq = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((A * (1 - EE)) / (magic * sq) * math.pi)
    dlon = (dlon * 180.0) / (A / sq * math.cos(rad) * math.pi)
    return lat - dlat, lon - dlon

def px2gcj(px, py):
    wx = px + (CX - R) * T
    wy = py + (CY - R) * T
    lon = wx / T / N * 360.0 - 180.0
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return lat, lon

def ll2px(lat, lon):
    wx = (lon + 180.0) / 360.0 * N * T
    r = math.radians(lat)
    wy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * T
    return wx - (CX - R) * T, wy - (CY - R) * T

MPP = 156543.03392 * math.cos(math.radians(LAT0)) / N   # 米/像素

# ---------- 读图 + 分类 ----------
img = np.array(Image.open("campus_amap2.png").convert("RGB")).astype(np.int16)
H, W, _ = img.shape
r_, g_, b_ = img[..., 0], img[..., 1], img[..., 2]

def near(target, tol=10):
    return (np.abs(r_ - target[0]) <= tol) & (np.abs(g_ - target[1]) <= tol) & (np.abs(b_ - target[2]) <= tol)

mask_bldg = near((236, 240, 221)) | near((252, 249, 242)) | near((238, 235, 211))
mask_lib = near((230, 237, 238), 8)
mask_water = near((173, 210, 255), 12)
mask_road = near((255, 255, 255), 6) | near((254, 254, 254), 6)
mask_grey = near((218, 218, 218), 8)

print("pixels: bldg", int(mask_bldg.sum()), "lib", int(mask_lib.sum()),
      "water", int(mask_water.sum()), "road", int(mask_road.sum()))

def clean(m, open_k=3, close_k=3):
    m = m.astype(np.uint8) * 255
    if close_k:
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((close_k, close_k), np.uint8))
    if open_k:
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((open_k, open_k), np.uint8))
    return m

def components(mask, min_area_px, sep_k=5):
    """分离相邻建筑后取连通域轮廓"""
    m = clean(mask, open_k=3, close_k=5)
    if sep_k:
        er = cv2.erode(m, np.ones((sep_k, sep_k), np.uint8))
        m2 = cv2.dilate(er, np.ones((sep_k, sep_k), np.uint8))
    else:
        m2 = m
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m2, connectivity=8)
    out = []
    for i in range(1, n):
        area = stats[i, cv2.CC_STAT_AREA]
        if area < min_area_px:
            continue
        sub = (lab == i).astype(np.uint8) * 255
        sub = cv2.dilate(sub, np.ones((sep_k, sep_k), np.uint8)) if sep_k else sub
        cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not cnts:
            continue
        c = max(cnts, key=cv2.contourArea)
        if cv2.contourArea(c) < min_area_px:
            continue
        out.append(c)
    return out

def simplify(cnt, eps=2.2):
    return cv2.approxPolyDP(cnt, eps, True).reshape(-1, 2)

def poly_area_px(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))

def px2local(px, py):
    lat, lon = px2gcj(px, py)
    wlat, wlon = gcj2wgs(lat, lon)
    return wlat, wlon

# 原点：图书馆附近（用 GCJ 中心反算 WGS）
ORIGIN_LAT, ORIGIN_LON = gcj2wgs(*px2gcj(W / 2, H / 2))
M_PER_LAT = 111320.0
M_PER_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))

def ll2local(lat, lon):
    return (lon - ORIGIN_LON) * M_PER_LON, (lat - ORIGIN_LAT) * M_PER_LAT

def pxpoly2local(p):
    return [ll2local(*px2local(float(x), float(y))) for x, y in p]

# ---------- 建筑 ----------
MIN_AREA = 260            # px^2  ≈ 78 m^2
bldg_cnts = components(mask_bldg, MIN_AREA, sep_k=5)
lib_cnts = components(mask_lib, 120, sep_k=0)

buildings = []
for c in bldg_cnts:
    p = simplify(c)
    if len(p) < 3:
        continue
    a = poly_area_px(p) * MPP * MPP
    if a < 80:
        continue
    cx, cy = p.mean(axis=0)
    buildings.append({
        "kind": "building",
        "area": round(a, 1),
        "poly": [[round(x, 2), round(y, 2)] for x, y in pxpoly2local(p)],
        "cpx": [float(cx), float(cy)],
    })

libs = []
for c in lib_cnts:
    p = simplify(c)
    if len(p) < 3:
        continue
    a = poly_area_px(p) * MPP * MPP
    cx, cy = p.mean(axis=0)
    libs.append({"area": round(a, 1), "poly": [[round(x, 2), round(y, 2)] for x, y in pxpoly2local(p)],
                 "cpx": [float(cx), float(cy)]})
libs.sort(key=lambda d: -d["area"])

print("buildings:", len(buildings), "lib candidates:", len(libs))
for l in libs[:5]:
    print("   lib area m2", l["area"], "cpx", [round(v) for v in l["cpx"]])

# ---------- 水系 ----------
water_cnts = components(mask_water, 400, sep_k=0)
waters = []
for c in water_cnts:
    p = simplify(c, 3.0)
    if len(p) < 3:
        continue
    a = poly_area_px(p) * MPP * MPP
    waters.append({"area": round(a, 1), "poly": [[round(x, 2), round(y, 2)] for x, y in pxpoly2local(p)],
                   "cpx": [float(v) for v in p.mean(axis=0)]})
waters.sort(key=lambda d: -d["area"])
print("water bodies:", len(waters), [w["area"] for w in waters[:6]])

# ---------- 道路（白线骨架 -> 折线） ----------
rm = clean(mask_road, open_k=1, close_k=3)
rm = cv2.ximgproc.thinning(rm) if hasattr(cv2, "ximgproc") else rm
print("thinning available:", hasattr(cv2, "ximgproc"))

# ---------- OSM 道路（已经是 WGS-84） ----------
osm_roads = []
try:
    hw = json.load(open("osm/highway.json", encoding="utf-8"))
    for e in hw.get("elements", []):
        g = e.get("geometry") or []
        if len(g) < 2:
            continue
        tags = e.get("tags", {})
        pts = [ll2local(p["lat"], p["lon"]) for p in g]
        osm_roads.append({"type": tags.get("highway"), "name": tags.get("name"),
                          "pts": [[round(x, 2), round(y, 2)] for x, y in pts]})
except Exception as ex:
    print("osm roads skip", ex)
print("osm roads:", len(osm_roads))

out = {
    "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
    "mpp": MPP,
    "image": {"w": W, "h": H, "z": Z, "cx": CX, "cy": CY, "r": R},
    "buildings": buildings,
    "libCandidates": libs,
    "waters": waters,
    "osmRoads": osm_roads,
}
json.dump(out, open("campus_raw.json", "w", encoding="utf-8"), ensure_ascii=False)
print("saved campus_raw.json")

# ---------- 校验图 ----------
vis = np.zeros((H, W, 3), np.uint8)
vis[mask_bldg] = (60, 60, 200)
vis[mask_lib] = (200, 60, 200)
vis[mask_water] = (200, 130, 40)
vis[mask_road] = (255, 255, 255)
vis[mask_grey] = (150, 150, 150)
for b in buildings:
    pts = np.array([[ll2px(*gcj_of_local(x, y))] for x, y in b["poly"]], np.int32) if False else None
# 直接用像素轮廓画
for c in bldg_cnts:
    cv2.polylines(vis, [c], True, (0, 255, 255), 2)
for c in lib_cnts:
    cv2.polylines(vis, [c], True, (0, 255, 0), 3)
# OSM 道路（需要 GCJ 转换回去才能画在 GCJ 图上）——这里直接用 WGS 像素近似（偏移小，仅供目视）
for rd in osm_roads:
    pts = []
    for x, y in rd["pts"]:
        lat = ORIGIN_LAT + y / M_PER_LAT
        lon = ORIGIN_LON + x / M_PER_LON
        pts.append(ll2px(lat, lon))
    pts = np.array(pts, np.int32)
    cv2.polylines(vis, [pts], False, (0, 200, 255), 2)
Image.fromarray(vis).save("extract_check.png")
print("saved extract_check.png")
