"""在卫星图上检测语心湖上的桥：在水体多边形（外扩）内找细长亮带。

方法：把水体多边形栅格化成 mask，在 mask 内按 1m 步长扫描，
对每个像素取 8 个方向的长窗口（20m）亮度均值，找出「沿某方向亮、垂直方向暗且两侧是水」的像素。
"""
import json, math, sys
import numpy as np
import cv2
from PIL import Image

sys.path.insert(0, ".")
from satview import data2sat, MPP

D = json.load(open("../public/data/campus.json", encoding="utf-8"))
im = Image.open("campus_sat2.jpg").convert("RGB")
A = np.asarray(im).astype(np.float32)
lum = A.mean(axis=2)
SATW, SATH = lum.shape

# 数据坐标 <-> 卫星像素
def d2s(x, y):
    return data2sat(x, y)

# 建水体 mask（卫星像素空间），外扩 grow 米
def water_mask(grow_m):
    m = np.zeros((SATH, SATW), np.uint8)
    g = int(round(grow_m / MPP))
    for w in D["waters"]:
        pts = np.array([d2s(x, y) for x, y in w["poly"]], np.float32)
        cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 255)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * g + 1, 2 * g + 1))
    return cv2.dilate(m, k)

# 数据坐标范围 -> 像素窗口
def window(x0, y0, x1, y1):
    sx0, sy1 = d2s(x0, y0)
    sx1, sy0 = d2s(x1, y1)
    return int(sx0), int(sy0), int(sx1), int(sy1)

def detect(x0, y0, x1, y1, thr=95, grow=6.0, min_len=14, verbose=True):
    sx0, sy0, sx1, sy1 = window(x0, y0, x1, y1)
    sx0, sy0 = max(0, sx0), max(0, sy0)
    sx1, sy1 = min(SATW, sx1), min(SATH, sy1)
    wm = water_mask(grow)[sy0:sy1, sx0:sx1]
    L = lum[sy0:sy1, sx0:sx1]
    Lb = cv2.GaussianBlur(L, (0, 0), 1.0)

    # 方向性：沿 16 个方向做线状滤波，取最大响应
    ndir = 16
    half = int(round(11 / MPP))        # 半窗 ~11m
    responses = np.zeros_like(Lb)
    best_dir = np.zeros(Lb.shape, np.int32)
    for k in range(ndir):
        ang = k * math.pi / ndir
        ker = np.zeros((2 * half + 1, 2 * half + 1), np.float32)
        cv2.line(ker, (half - int(round(half * math.cos(ang))), half - int(round(half * math.sin(ang)))),
                 (half + int(round(half * math.cos(ang))), half + int(round(half * math.sin(ang)))), 1.0, 1)
        ker /= ker.sum()
        r = cv2.filter2D(Lb, -1, ker)
        upd = r > responses
        responses[upd] = r[upd]
        best_dir[upd] = k

    cand = ((responses > thr) & (wm > 0)).astype(np.uint8)
    cand = cv2.morphologyEx(cand, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    cand = cv2.morphologyEx(cand, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    n, lab, stats, cent = cv2.connectedComponentsWithStats(cand, 8)
    out = []
    for i in range(1, n):
        area = stats[i, cv2.CC_STAT_AREA]
        if area < 60:
            continue
        ys, xs = np.nonzero(lab == i)
        P = np.stack([xs, ys], 1).astype(np.float32)
        c = P.mean(0)
        Q = P - c
        u, s, vt = np.linalg.svd(Q, full_matrices=False)
        proj = Q @ vt.T
        plen = proj[:, 0].max() - proj[:, 0].min()
        pwid = proj[:, 1].max() - proj[:, 1].min()
        if pwid < 1:
            pwid = 1
        ratio = plen / pwid
        if ratio < 2.2 or plen * MPP < min_len:
            continue
        # 方向（卫星像素空间，y 向下）-> 数据空间方向角
        vx, vy = vt[0]
        ang_px = math.degrees(math.atan2(-vy, vx))   # 像素 y 向下 -> 数据 y 向上
        dx = (c[0] + sx0) * MPP
        dy = -(c[1] + sy0) * MPP
        # 反算数据坐标：直接从像素映射
        # 用窗口左上角对应的数据坐标 + 像素偏移
        # 更稳：直接用 data2sat 的逆
        lat_lon = None
        out.append(dict(
            px=[int(c[0] + sx0), int(c[1] + sy0)],
            len=round(plen * MPP, 1), wid=round(pwid * MPP, 1),
            ang=round(ang_px, 1), ratio=round(ratio, 2), area=int(area),
        ))
    out.sort(key=lambda r: -r["area"])
    return out

def px2data(px, py):
    """卫星像素 -> 数据坐标（数值反解）"""
    # 已知 data2sat 是单调的，用牛顿/二分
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

if __name__ == "__main__":
    x0, y0, x1, y1 = 100, -320, 420, 80
    for thr in (90, 100, 110, 120):
        res = detect(x0, y0, x1, y1, thr=thr)
        print("--- thr", thr, "candidates", len(res))
        for r in res[:8]:
            dx, dy = px2data(*r["px"])
            print("   data=(%.1f, %.1f)  len=%.1f wid=%.1f ang=%.1f ratio=%.2f area=%d"
                  % (dx, dy, r["len"], r["wid"], r["ang"], r["ratio"], r["area"]))
