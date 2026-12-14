"""把新抓的高德图提取结果与 OSM 命名建筑放到同一 WGS 局部坐标系下比对。"""
import json, math
import numpy as np
import cv2
from PIL import Image

Z, T = 18, 256
N = 2 ** Z
R = 6
LAT0, LON0 = 23.0655, 113.3927            # WGS 中心（卫星图中心）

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
    dl = _tl(lon - 105, lat - 35)
    dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi
    m = 1 - EE * math.sin(rad) ** 2
    s = math.sqrt(m)
    dl = (dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi)
    dn = (dn * 180) / (A / s * math.cos(rad) * math.pi)
    return lat - dl, lon - dn

def wgs2gcj(lat, lon):
    dl = _tl(lon - 105, lat - 35)
    dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi
    m = 1 - EE * math.sin(rad) ** 2
    s = math.sqrt(m)
    dl = (dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi)
    dn = (dn * 180) / (A / s * math.cos(rad) * math.pi)
    return lat + dl, lon + dn

def tc(lat, lon):
    cx = int((lon + 180) / 360 * N)
    r = math.radians(lat)
    cy = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N)
    return cx, cy

GLAT, GLON = wgs2gcj(LAT0, LON0)
SCX, SCY = tc(LAT0, LON0)          # 卫星图瓦片中心
ACX, ACY = tc(GLAT, GLON)          # 高德图瓦片中心
print("sat tiles center", SCX, SCY, " amap tiles center", ACX, ACY)
print("expected amap-sate px offset:", (ACX - SCX) * T, (ACY - SCY) * T)

MPP = 156543.03392 * math.cos(math.radians(LAT0)) / N
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

def satpx2ll(px, py):
    wx = px + (SCX - R) * T
    wy = py + (SCY - R) * T
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return lat, lon

def amappx2ll(px, py):
    wx = px + (ACX - R) * T
    wy = py + (ACY - R) * T
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return lat, lon

def ll2local(lat, lon):
    return (lon - LON0) * M_LON, (lat - LAT0) * M_LAT

def satpx2local(px, py):
    return ll2local(*satpx2ll(px, py))

def amappx2local(px, py):
    return ll2local(*gcj2wgs(*amappx2ll(px, py)))

# ---- OSM 命名建筑 -> local ----
osm = json.load(open("osm/building.json", encoding="utf-8"))
osm_b = []
for e in osm.get("elements", []):
    g = e.get("geometry") or []
    if len(g) < 3:
        continue
    nm = e.get("tags", {}).get("name")
    poly = [ll2local(p["lat"], p["lon"]) for p in g]
    cx = sum(p[0] for p in poly) / len(poly)
    cy = sum(p[1] for p in poly) / len(poly)
    osm_b.append({"name": nm, "poly": poly, "c": (cx, cy)})

print("\nOSM 建筑（local 米，原点=卫星图中心）:")
for b in osm_b:
    if b["name"]:
        print("  %-18s c=(%.0f, %.0f)" % (b["name"], b["c"][0], b["c"][1]))

# ---- 高德提取 ----
img = np.array(Image.open("gdufs_amap.png").convert("RGB")).astype(np.int16)
H, W, _ = img.shape
r_, g_, b_ = img[..., 0], img[..., 1], img[..., 2]

def near(t, tol=10):
    return (np.abs(r_ - t[0]) <= tol) & (np.abs(g_ - t[1]) <= tol) & (np.abs(b_ - t[2]) <= tol)

mask_bldg = near((236, 240, 221)) | near((252, 249, 242)) | near((238, 235, 211))
mask_lib = near((230, 237, 238), 8)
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

def area_m2(c):
    return cv2.contourArea(c) * MPP * MPP

bldg_c = comps(mask_bldg, 260, 5)
lib_c = comps(mask_lib, 120, 0)
water_c = comps(mask_water, 400, 0)

def cinfo(c):
    M = cv2.moments(c)
    if M["m00"] == 0:
        return None
    cx, cy = M["m10"] / M["m00"], M["m01"] / M["m00"]
    return cx, cy, area_m2(c)

print("\n高德 bldgD(蓝灰, 疑似图书馆) 候选:")
libs = []
for c in lib_c:
    ci = cinfo(c)
    if not ci:
        continue
    lx, ly = amappx2local(ci[0], ci[1])
    libs.append((ci[2], ci[0], ci[1], lx, ly))
libs.sort(reverse=True)
for a, px, py, lx, ly in libs[:8]:
    print("  area=%.0f m2  amap_px=(%.0f,%.0f)  local=(%.0f, %.0f)" % (a, px, py, lx, ly))

print("\n高德提取建筑中，与 OSM『大学城校区图书馆』重叠的:")
lib_osm = [b for b in osm_b if b["name"] == "大学城校区图书馆"]
if lib_osm:
    L = lib_osm[0]
    print("  OSM lib center local = (%.0f, %.0f), n=%d" % (L["c"][0], L["c"][1], len(L["poly"])))
    # 找最近的高德建筑
    best = None
    for c in bldg_c:
        ci = cinfo(c)
        if not ci:
            continue
        lx, ly = amappx2local(ci[0], ci[1])
        d = math.hypot(lx - L["c"][0], ly - L["c"][1])
        if best is None or d < best[0]:
            best = (d, ci[2], ci[0], ci[1], lx, ly)
    print("  最近的高德建筑: dist=%.0f m area=%.0f m2 amap_px=(%.0f,%.0f) local=(%.0f,%.0f)" % best)
    # 也找最近的水体
    wb = None
    for c in water_c:
        ci = cinfo(c)
        if not ci:
            continue
        lx, ly = amappx2local(ci[0], ci[1])
        d = math.hypot(lx - L["c"][0], ly - L["c"][1])
        if wb is None or d < wb[0]:
            wb = (d, ci[2], ci[0], ci[1], lx, ly)
    print("  最近的水体: dist=%.0f m area=%.0f m2 amap_px=(%.0f,%.0f) local=(%.0f,%.0f)" % wb)
