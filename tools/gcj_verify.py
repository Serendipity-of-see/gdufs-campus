"""把高德(GCJ-02)提取的建筑投到 WGS-84 卫星图上，验证 GCJ 偏移量。"""
import json, math
import numpy as np
from PIL import Image, ImageDraw

Z, T = 18, 256
N = 2 ** Z
LAT0, LON0 = 23.06467, 113.39856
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

glat, glon = wgs2gcj(LAT0, LON0)
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
MPP = 156543.03392 * math.cos(math.radians(LAT0)) / N
print("GCJ offset: dlat=%.6f (%.1f m N)  dlon=%.6f (%.1f m E)" % (
    glat - LAT0, (glat - LAT0) * M_LAT, glon - LON0, (glon - LON0) * M_LON))
print("in pixels: dx=%.0f  dy=%.0f" % ((glon - LON0) * M_LON / MPP, (glat - LAT0) * M_LAT / MPP))

raw = json.load(open("campus_raw.json", encoding="utf-8"))
O = raw["origin"]
MO_LAT = 111320.0
MO_LON = 111320.0 * math.cos(math.radians(O["lat"]))

def local2satpx(x, y):
    lat = O["lat"] + y / MO_LAT
    lon = O["lon"] + x / MO_LON
    wx = (lon + 180.0) / 360.0 * N * T
    rr = math.radians(lat)
    wy = (1 - math.log(math.tan(rr) + 1 / math.cos(rr)) / math.pi) / 2 * N * T
    return wx - (CX - R) * T, wy - (CY - R) * T

im = Image.open("campus_sat2.jpg").convert("RGB")
d = ImageDraw.Draw(im)
for b in raw["buildings"]:
    pts = [local2satpx(x, y) for x, y in b["poly"]]
    d.line(pts + [pts[0]], fill=(255, 0, 0), width=2)
for l in raw["libCandidates"][:1]:
    pts = [local2satpx(x, y) for x, y in l["poly"]]
    d.line(pts + [pts[0]], fill=(255, 0, 255), width=5)
for w_ in raw["waters"]:
    pts = [local2satpx(x, y) for x, y in w_["poly"]]
    d.line(pts + [pts[0]], fill=(0, 200, 255), width=3)

im.crop((900, 1200, 2900, 2900)).resize((1400, 1190), Image.LANCZOS).save("gcj_verify.jpg")
print("saved gcj_verify.jpg")
