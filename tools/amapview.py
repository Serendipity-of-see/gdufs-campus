"""高德标注瓦片工具：拼接图 <-> 数据坐标互转（亚像素精度），叠加矢量、裁剪、找跨水白线。"""
import glob, json, math, os, re
import numpy as np
import cv2
from PIL import Image

Z, T = 18, 256
N = 2 ** Z
LAT0, LON0 = 23.0655, 113.3927
A = 6378245.0
EE = 0.00669342162296594323
M_LAT = 111320.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
MPP = 156543.03392 * math.cos(math.radians(LAT0)) / N

D = json.load(open("../public/data/campus.json", encoding="utf-8"))
OLAT, OLON = D["meta"]["originLatLon"]


def _tl(x, y):
    r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    r += (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    r += (20 * math.sin(y * math.pi) + 40 * math.sin(y / 3 * math.pi)) * 2 / 3
    r += (160 * math.sin(y / 12 * math.pi) + 320 * math.sin(y * math.pi / 30)) * 2 / 3
    return r


def _tn(x, y):
    r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    r += (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    r += (20 * math.sin(y * math.pi) + 40 * math.sin(y / 3 * math.pi)) * 2 / 3
    r += (150 * math.sin(x / 12 * math.pi) + 300 * math.sin(x / 30 * math.pi)) * 2 / 3
    return r


def gcj_offset(lat, lon):
    dl = _tl(lon - 105, lat - 35)
    dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi
    m = 1 - EE * math.sin(rad) ** 2
    s = math.sqrt(m)
    return ((dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi),
            (dn * 180) / (A / s * math.cos(rad) * math.pi))


def wgs2gcj(lat, lon):
    dl, dn = gcj_offset(lat, lon)
    return lat + dl, lon + dn


def gcj2wgs(glat, glon):
    """不动点迭代：求 wgs 使 wgs2gcj(wgs) == (glat, glon)"""
    lat, lon = glat, glon
    for _ in range(8):
        dl, dn = gcj_offset(lat, lon)
        lat, lon = glat - dl, glon - dn
    return lat, lon


def ll2worldpx(lat, lon):
    wx = (lon + 180.0) / 360.0 * N * T
    r = math.radians(lat)
    wy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * T
    return wx, wy


def worldpx2ll(wx, wy):
    lon = wx / T / N * 360 - 180
    n = math.pi - 2 * math.pi * wy / (T * N)
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return lat, lon


def load_mosaic():
    pat = re.compile(r"amap_(\d+)_(\d+)\.png")
    tiles = []
    for f in sorted(glob.glob("tiles_lbl/*.png")):
        m = pat.search(os.path.basename(f))
        if m:
            tiles.append((int(m.group(1)), int(m.group(2)), f))
    xs = sorted(set(t[0] for t in tiles))
    ys = sorted(set(t[1] for t in tiles))
    im = Image.new("RGB", ((xs[-1] - xs[0] + 1) * T, (ys[-1] - ys[0] + 1) * T), (255, 255, 255))
    for x, y, f in tiles:
        im.paste(Image.open(f).convert("RGB"), ((x - xs[0]) * T, (y - ys[0]) * T))
    return im, xs[0], ys[0]


MOS, TX0, TY0 = load_mosaic()


def data2mos(x, y):
    """数据坐标(WGS-84 局部) -> 高德拼接图像素（亚像素）"""
    glat, glon = wgs2gcj(OLAT + y / M_LAT, OLON + x / M_LON)
    wx, wy = ll2worldpx(glat, glon)
    return wx - TX0 * T, wy - TY0 * T


def mos2data(px, py):
    """高德拼接图像素 -> 数据坐标"""
    glat, glon = worldpx2ll(px + TX0 * T, py + TY0 * T)
    lat, lon = gcj2wgs(glat, glon)
    return (lon - OLON) * M_LON, (lat - OLAT) * M_LAT


def water_mask(grow_px=0):
    a = np.asarray(MOS).astype(int)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    m = ((b > 225) & (b - r > 40) & (g > 190)).astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    if grow_px:
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow_px + 1, 2 * grow_px + 1)))
    return m


def find_crossings(min_area=40, grow=2):
    a = np.asarray(MOS).astype(int)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    white = (r > 244) & (g > 244) & (b > 244)
    wm = water_mask(grow)
    cross = (white & (wm > 0)).astype(np.uint8)
    cross = cv2.morphologyEx(cross, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    n, lab, stats, cent = cv2.connectedComponentsWithStats(cross, 8)
    out = []
    for i in range(1, n):
        area = stats[i, cv2.CC_STAT_AREA]
        if area < min_area:
            continue
        ys, xs = np.nonzero(lab == i)
        P = np.stack([xs, ys], 1).astype(np.float32)
        c = P.mean(0)
        Q = P - c
        u, s, vt = np.linalg.svd(Q, full_matrices=False)
        proj = Q @ vt.T
        L = (proj[:, 0].max() - proj[:, 0].min()) * MPP
        W = max(proj[:, 1].max() - proj[:, 1].min(), 1) * MPP
        ang = math.degrees(math.atan2(-vt[0][1], vt[0][0]))
        dx, dy = mos2data(float(c[0]), float(c[1]))
        out.append(dict(area=int(area), data=[round(dx, 1), round(dy, 1)],
                        len=round(L, 1), wid=round(W, 1), ang=round(ang, 1)))
    out.sort(key=lambda r: -r["area"])
    return out


def render(out, x0, y0, x1, y1, scale=3.0, grid=50.0, overlay=True):
    from PIL import ImageDraw
    a, b = data2mos(x0, y1)
    c, d = data2mos(x1, y0)
    box = (int(a), int(b), int(c), int(d))
    im = MOS.crop(box)
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    dr = ImageDraw.Draw(im, "RGBA")

    def px(x, y):
        p, q = data2mos(x, y)
        return (p - box[0]) * scale, (q - box[1]) * scale

    gx = math.floor(x0 / grid) * grid
    while gx <= x1:
        p = px(gx, y0)
        dr.line([p, px(gx, y1)], fill=(0, 0, 0, 70), width=1)
        dr.text((p[0] + 3, 4), str(int(gx)), fill=(200, 0, 0, 255))
        gx += grid
    gy = math.floor(y0 / grid) * grid
    while gy <= y1:
        p = px(x0, gy)
        dr.line([p, px(x1, gy)], fill=(0, 0, 0, 70), width=1)
        dr.text((4, p[1] + 3), str(int(gy)), fill=(0, 0, 200, 255))
        gy += grid
    if overlay:
        for w in D["waters"]:
            dr.line([px(x, y) for x, y in w["poly"]] + [px(*w["poly"][0])], fill=(0, 160, 255, 255), width=3)
        for bd in D["buildings"]:
            dr.line([px(x, y) for x, y in bd["poly"]] + [px(*bd["poly"][0])], fill=(255, 40, 40, 255), width=2)
    im.save(out, quality=92)
    print("saved", out, im.size)


if __name__ == "__main__":
    print("mosaic", MOS.size, "tile0", TX0, TY0, "MPP=%.4f" % MPP)
    ok = True
    for p in [(0, 0), (185.6, -11.5), (241.1, -85.2), (-100, -500), (472, -367)]:
        m = data2mos(*p)
        back = mos2data(*m)
        err = math.hypot(back[0] - p[0], back[1] - p[1])
        ok &= err < 0.5
        print("  %-18s -> %-16s -> %-18s err=%.3fm" % (p, [round(v, 1) for v in m], [round(v, 2) for v in back], err))
    print("roundtrip OK" if ok else "ROUNDTRIP FAILED")
    print("--- 高德瓦片上横跨水体的白色要素 ---")
    for r in find_crossings():
        print("  area=%-5d data=(%7.1f,%7.1f) len=%5.1f wid=%5.1f ang=%6.1f"
              % (r["area"], r["data"][0], r["data"][1], r["len"], r["wid"], r["ang"]))
