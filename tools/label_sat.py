"""把高德提取的建筑/水体投到卫星图上（带编号），用于人工确认关键建筑。"""
import json, math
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

def tc(lat, lon):
    cx = int((lon + 180) / 360 * N)
    r = math.radians(lat)
    cy = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N)
    return cx, cy

def wgs2gcj(lat, lon):
    dl = _tl(lon - 105, lat - 35); dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi; m = 1 - EE * math.sin(rad) ** 2; s = math.sqrt(m)
    dl = (dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi)
    dn = (dn * 180) / (A / s * math.cos(rad) * math.pi)
    return lat + dl, lon + dn

GLAT, GLON = wgs2gcj(LAT0, LON0)
SCX, SCY = tc(LAT0, LON0)
ACX, ACY = tc(GLAT, GLON)
MPP = 156543.03392 * math.cos(math.radians(LAT0)) / N
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

def amappx2local(px, py):
    wx = px + (ACX - R) * T; wy = py + (ACY - R) * T
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    wlat, wlon = gcj2wgs(lat, lon)
    return (wlon - LON0) * M_LON, (wlat - LAT0) * M_LAT

def local2satpx(x, y):
    lat = LAT0 + y / M_LAT
    lon = LON0 + x / M_LON
    wx = (lon + 180) / 360 * N * T
    rr = math.radians(lat)
    wy = (1 - math.log(math.tan(rr) + 1 / math.cos(rr)) / math.pi) / 2 * N * T
    return wx - (SCX - R) * T, wy - (SCY - R) * T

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

sat = Image.open("gdufs_sat.png").convert("RGB")
d = ImageDraw.Draw(sat)
items = []
for i, c in enumerate(bldg_c):
    pts = [local2satpx(*amappx2local(float(x), float(y))) for x, y in c.reshape(-1, 2)]
    a = cv2.contourArea(c) * MPP * MPP
    d.line(pts + [pts[0]], fill=(255, 0, 0), width=2)
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
    d.text((cx - 8, cy - 5), str(i), fill=(255, 255, 0))
    items.append((i, a, cx, cy))
for c in water_c:
    pts = [local2satpx(*amappx2local(float(x), float(y))) for x, y in c.reshape(-1, 2)]
    d.line(pts + [pts[0]], fill=(0, 220, 255), width=3)

sat.save("sat_labeled.png")
items.sort(key=lambda t: -t[1])
print("total bldg", len(bldg_c))
print("top 25 by area:")
for i, a, cx, cy in items[:25]:
    print("  #%d area=%.0f m2 satpx=(%.0f,%.0f)" % (i, a, cx, cy))
json.dump({"bldg_c": [c.reshape(-1, 2).tolist() for c in bldg_c],
           "water_c": [c.reshape(-1, 2).tolist() for c in water_c]},
          open("amap_contours.json", "w"))
