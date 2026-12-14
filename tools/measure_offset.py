"""实测高德提取几何相对 OSM(WGS-84) 的系统偏移。"""
import json, math
import numpy as np
import cv2
from PIL import Image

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

def amappx2local0(px, py):
    wx = px + (ACX - R) * T; wy = py + (ACY - R) * T
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    wlat, wlon = gcj2wgs(lat, lon)
    return (wlon - LON0) * M_LON, (wlat - LAT0) * M_LAT

def ll2local0(lat, lon):
    return (lon - LON0) * M_LON, (lat - LAT0) * M_LAT

def centroid(p):
    x, y = p[:, 0], p[:, 1]
    x1, y1 = np.roll(x, -1), np.roll(y, -1)
    cr = x * y1 - x1 * y
    A2 = cr.sum()
    if abs(A2) < 1e-9:
        return float(x.mean()), float(y.mean())
    return float(((x + x1) * cr).sum() / (3 * A2)), float(((y + y1) * cr).sum() / (3 * A2))

# 高德提取
img = np.array(Image.open("gdufs_amap.png").convert("RGB")).astype(np.int16)
r_, g_, b_ = img[..., 0], img[..., 1], img[..., 2]
def near(t, tol=10):
    return (np.abs(r_ - t[0]) <= tol) & (np.abs(g_ - t[1]) <= tol) & (np.abs(b_ - t[2]) <= tol)
mask = near((236, 240, 221)) | near((252, 249, 242)) | near((238, 235, 211))
m = mask.astype(np.uint8) * 255
m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
sep = 5
m2 = cv2.dilate(cv2.erode(m, np.ones((sep, sep), np.uint8)), np.ones((sep, sep), np.uint8))
n, lab, stats, _ = cv2.connectedComponentsWithStats(m2, connectivity=8)
amap_b = []
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] < 260:
        continue
    sub = cv2.dilate((lab == i).astype(np.uint8) * 255, np.ones((sep, sep), np.uint8))
    cnts, _ = cv2.findContours(sub, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        continue
    c = max(cnts, key=cv2.contourArea)
    px = c.reshape(-1, 2).astype(np.float64)
    l0 = np.array([amappx2local0(x, y) for x, y in px])
    cx, cy = centroid(l0)
    amap_b.append((cx, cy, cv2.contourArea(c) * MPP * MPP, i))
print("amap buildings:", len(amap_b))

# OSM 命名建筑
osm = json.load(open("osm/building.json", encoding="utf-8"))
KEYS = ("教学楼", "大会堂", "艺术楼", "体育馆", "校办公楼", "院系办公楼", "北苑", "栋",
        "教师公寓", "后勤楼", "门诊部", "学术报告厅", "图书馆")
offs = []
for e in osm.get("elements", []):
    g = e.get("geometry") or []
    nm = e.get("tags", {}).get("name")
    if len(g) < 3 or not nm or not any(k in nm for k in KEYS):
        continue
    poly = np.array([ll2local0(p["lat"], p["lon"]) for p in g])
    ocx, ocy = centroid(poly)
    oarea = 0.5 * abs(np.dot(poly[:, 0], np.roll(poly[:, 1], -1)) - np.dot(poly[:, 1], np.roll(poly[:, 0], -1)))
    best, bd = None, 1e9
    for (ax, ay, aa, idx) in amap_b:
        if abs(aa - oarea) > max(0.45 * oarea, 400):   # 面积要接近
            continue
        d = math.hypot(ax - ocx, ay - ocy)
        if d < bd:
            best, bd = (ax, ay, aa, idx), d
    if best and bd < 200:
        offs.append((nm, ocx, ocy, best[0], best[1], best[0] - ocx, best[1] - ocy, bd, oarea, best[2]))
        print("  %-16s osm=(%7.1f,%7.1f) amap=(%7.1f,%7.1f) off=(%7.1f,%7.1f) dist=%5.1f area osm=%.0f amap=%.0f" % offs[-1])

if offs:
    dx = np.median([o[5] for o in offs])
    dy = np.median([o[6] for o in offs])
    print("\n>>> 中位数偏移 (amap - osm): dx=%.1f m, dy=%.1f m" % (dx, dy))
    print(">>> 样本数:", len(offs))
    json.dump({"dx": float(dx), "dy": float(dy), "n": len(offs)}, open("amap_offset.json", "w"))
