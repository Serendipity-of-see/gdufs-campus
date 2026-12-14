"""校验：把 OSM 道路(WGS) 正确投到 GCJ 图上；并生成带坐标网格的校园核心区放大图用于读标注。"""
import json, math
import numpy as np
import cv2
from PIL import Image, ImageDraw

Z, T = 18, 256
LAT0, LON0 = 23.06467, 113.39856
N = 2 ** Z
CX = int((LON0 + 180) / 360 * N)
_r = math.radians(LAT0)
CY = int((1 - math.log(math.tan(_r) + 1 / math.cos(_r)) / math.pi) / 2 * N)
R = 6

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

def wgs2gcj(lat, lon):
    dlat = _tlat(lon - 105.0, lat - 35.0)
    dlon = _tlon(lon - 105.0, lat - 35.0)
    rad = lat / 180.0 * math.pi
    magic = 1 - EE * math.sin(rad) ** 2
    sq = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((A * (1 - EE)) / (magic * sq) * math.pi)
    dlon = (dlon * 180.0) / (A / sq * math.cos(rad) * math.pi)
    return lat + dlat, lon + dlon

def ll2px(lat, lon):
    wx = (lon + 180.0) / 360.0 * N * T
    r = math.radians(lat)
    wy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * T
    return wx - (CX - R) * T, wy - (CY - R) * T

raw = json.load(open("campus_raw.json", encoding="utf-8"))
O = raw["origin"]
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(O["lat"]))

def local2px(x, y):
    lat = O["lat"] + y / M_LAT
    lon = O["lon"] + x / M_LON
    glat, glon = wgs2gcj(lat, lon)
    return ll2px(glat, glon)

base = Image.open("campus_amap2.png").convert("RGB")
W, H = base.size
ov = base.copy()
d = ImageDraw.Draw(ov)

for b in raw["buildings"]:
    pts = [local2px(x, y) for x, y in b["poly"]]
    d.line(pts + [pts[0]], fill=(255, 0, 0), width=2)
for l in raw["libCandidates"]:
    pts = [local2px(x, y) for x, y in l["poly"]]
    d.line(pts + [pts[0]], fill=(255, 0, 255), width=4)
for w_ in raw["waters"]:
    pts = [local2px(x, y) for x, y in w_["poly"]]
    d.line(pts + [pts[0]], fill=(0, 90, 255), width=3)
for rd in raw["osmRoads"]:
    pts = [local2px(x, y) for x, y in rd["pts"]]
    col = (255, 140, 0) if rd["type"] in ("primary", "secondary", "tertiary", "trunk") else (0, 170, 0)
    d.line(pts, fill=col, width=3)

ov.save("align_check.png")
print("saved align_check.png")

# 校园核心区放大 + 网格（原图像素坐标）
x0, y0, x1, y1 = 1000, 1150, 2950, 2950
crop = base.crop((x0, y0, x1, y1))
S = 1.0
crop = crop.resize((int(crop.width * S), int(crop.height * S)), Image.LANCZOS)
cd = ImageDraw.Draw(crop)
STEP = 100
for gx in range(x0 - (x0 % STEP) + STEP, x1, STEP):
    px = (gx - x0) * S
    cd.line([(px, 0), (px, crop.height)], fill=(0, 160, 255), width=1)
    cd.text((px + 2, 2), str(gx), fill=(0, 60, 200))
for gy in range(y0 - (y0 % STEP) + STEP, y1, STEP):
    py = (gy - y0) * S
    cd.line([(0, py), (crop.width, py)], fill=(0, 160, 255), width=1)
    cd.text((2, py + 2), str(gy), fill=(0, 60, 200))
crop.save("core_grid.png")
print("saved core_grid.png", crop.size)
