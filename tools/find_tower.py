"""在卫星图上找「高而细的独立构筑物」——钟楼候选。

思路：钟楼是约 30m 高的方形塔，卫星图上会投下一条细长阴影。
方法：在校园范围内找「亮的窄条（塔身+屋顶）紧邻一条暗的窄条（阴影）」，
并且该处不是建筑轮廓内部、不是水面、不是道路。
"""
import json, math, sys
import numpy as np
import cv2
from PIL import Image

sys.path.insert(0, ".")
from satview import data2sat, MPP

D = json.load(open("../public/data/campus.json", encoding="utf-8"))
IM = Image.open("campus_sat2.jpg").convert("RGB")
A = np.asarray(IM).astype(np.float32)
LUM = A.mean(axis=2)
SATW, SATH = LUM.shape


def px2data(px, py):
    Z, T, R = 18, 256, 6
    N = 2 ** Z
    OLAT, OLON = D["meta"]["originLatLon"]
    M_LAT = 111320.0
    M_LON = 111320.0 * math.cos(math.radians(23.0655))
    SAT_LAT, SAT_LON = 23.06467, 113.39856
    CX = int((SAT_LON + 180) / 360 * N)
    _r = math.radians(SAT_LAT)
    CY = int((1 - math.log(math.tan(_r) + 1 / math.cos(_r)) / math.pi) / 2 * N)
    wx = px + (CX - R) * T
    wy = py + (CY - R) * T
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return (lon - OLON) * M_LON, (lat - OLAT) * M_LAT


def building_mask():
    m = np.zeros((SATH, SATW), np.uint8)
    for b in D["buildings"]:
        pts = np.array([data2sat(x, y) for x, y in b["poly"]], np.float32)
        cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 255)
    return m


def water_mask():
    m = np.zeros((SATH, SATW), np.uint8)
    for w in D["waters"]:
        pts = np.array([data2sat(x, y) for x, y in w["poly"]], np.float32)
        cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 255)
    return m


def run(x0, y0, x1, y1, thr_hi=150, thr_lo=75, min_len=14):
    sx0, sy1 = data2sat(x0, y0)
    sx1, sy0 = data2sat(x1, y1)
    box = (max(0, int(sx0)), max(0, int(sy0)), min(SATW, int(sx1)), min(SATH, int(sy1)))
    bx0, by0, bx1, by1 = box
    sub = LUM[by0:by1, bx0:bx1]
    bm = building_mask()[by0:by1, bx0:bx1]
    wm = water_mask()[by0:by1, bx0:bx1]
    # 建筑外扩 3px，避免把建筑边缘当候选
    bm2 = cv2.dilate(bm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    wm2 = cv2.dilate(wm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))

    bright = ((sub > thr_hi) & (bm2 == 0) & (wm2 == 0)).astype(np.uint8)
    dark = ((sub < thr_lo) & (bm2 == 0) & (wm2 == 0)).astype(np.uint8)

    # 亮斑：紧凑的小块（塔身俯视约 6-10m => 11-18px）
    bright = cv2.morphologyEx(bright, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    n, lab, stats, cent = cv2.connectedComponentsWithStats(bright, 8)
    cands = []
    for i in range(1, n):
        area = stats[i, cv2.CC_STAT_AREA]
        w = stats[i, cv2.CC_STAT_WIDTH]
        h = stats[i, cv2.CC_STAT_HEIGHT]
        if area < 40 or area > 900:
            continue
        if max(w, h) / max(1, min(w, h)) > 3.0:
            continue
        c = cent[i]
        # 周围 25m 内必须有足够多的暗像素（阴影）
        rr = int(25 / MPP)
        y0b, y1b = max(0, int(c[1]) - rr), min(sub.shape[0], int(c[1]) + rr)
        x0b, x1b = max(0, int(c[0]) - rr), min(sub.shape[1], int(c[0]) + rr)
        dark_frac = dark[y0b:y1b, x0b:x1b].mean()
        if dark_frac < 0.06:
            continue
        dx, dy = px2data(c[0] + bx0, c[1] + by0)
        cands.append(dict(data=[round(dx, 1), round(dy, 1)], area=int(area),
                          size_m=[round(w * MPP, 1), round(h * MPP, 1)],
                          dark=round(float(dark_frac), 3)))
    cands.sort(key=lambda r: -r["dark"])
    return cands


if __name__ == "__main__":
    x0, y0, x1, y1 = -120, -420, 520, 620
    for thr in (140, 155, 170):
        res = run(x0, y0, x1, y1, thr_hi=thr)
        print("--- thr_hi", thr, "n =", len(res))
        for r in res[:20]:
            print("   data=(%7.1f,%7.1f) area=%-4d size=%-14s dark=%.3f"
                  % (r["data"][0], r["data"][1], r["area"], r["size_m"], r["dark"]))
