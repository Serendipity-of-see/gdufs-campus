"""通用核验图：卫星图 + 数据坐标网格 + 矢量轮廓叠加。

用法：
    python satview.py <out.jpg> <x0> <y0> <x1> <y1> [scale] [grid]
坐标为 campus.json 的数据坐标（米，原点=图书馆中心，x 东 y 北）。
"""
import json, math, sys
from PIL import Image, ImageDraw, ImageFont

SAT_LAT, SAT_LON = 23.06467, 113.39856   # campus_sat2.jpg 的网格中心（gcj_verify.py）
Z, T, R = 18, 256, 6
N = 2 ** Z
M_LAT = 111320.0

D = json.load(open("../public/data/campus.json", encoding="utf-8"))
OLAT, OLON = D["meta"]["originLatLon"]
M_LON = 111320.0 * math.cos(math.radians(23.0655))

CX = int((SAT_LON + 180) / 360 * N)
_r = math.radians(SAT_LAT)
CY = int((1 - math.log(math.tan(_r) + 1 / math.cos(_r)) / math.pi) / 2 * N)
MPP = 156543.03392 * math.cos(math.radians(SAT_LAT)) / N   # 米/像素


def data2sat(x, y):
    """数据坐标 -> campus_sat2.jpg 像素"""
    lat = OLAT + y / M_LAT
    lon = OLON + x / M_LON
    wx = (lon + 180.0) / 360.0 * N * T
    rr = math.radians(lat)
    wy = (1 - math.log(math.tan(rr) + 1 / math.cos(rr)) / math.pi) / 2 * N * T
    return wx - (CX - R) * T, wy - (CY - R) * T


def main():
    out = sys.argv[1]
    x0, y0, x1, y1 = [float(v) for v in sys.argv[2:6]]
    scale = float(sys.argv[6]) if len(sys.argv) > 6 else 1.0
    grid = float(sys.argv[7]) if len(sys.argv) > 7 else 50.0

    sx0, sy1 = data2sat(x0, y0)   # 西南角 -> 图像左下
    sx1, sy0 = data2sat(x1, y1)   # 东北角 -> 图像右上
    box = (int(sx0), int(sy0), int(sx1), int(sy1))
    im = Image.open("campus_sat2.jpg").convert("RGB").crop(box)
    W, H = im.size
    im = im.resize((int(W * scale), int(H * scale)), Image.LANCZOS)
    d = ImageDraw.Draw(im, "RGBA")

    def px(x, y):
        sxx, syy = data2sat(x, y)
        return (sxx - box[0]) * scale, (syy - box[1]) * scale

    def poly(pts, color, width=2):
        d.line([px(x, y) for x, y in pts] + [px(*pts[0])], fill=color, width=width)

    # 网格
    gx = math.floor(x0 / grid) * grid
    while gx <= x1:
        a, b = px(gx, y0), px(gx, y1)
        d.line([a, b], fill=(255, 255, 255, 90), width=1)
        d.text((a[0] + 2, 2), str(int(gx)), fill=(255, 255, 0, 255))
        gx += grid
    gy = math.floor(y0 / grid) * grid
    while gy <= y1:
        a, b = px(x0, gy), px(x1, gy)
        d.line([a, b], fill=(255, 255, 255, 90), width=1)
        d.text((2, a[1] + 2), str(int(gy)), fill=(0, 255, 255, 255))
        gy += grid

    for w in D["waters"]:
        poly(w["poly"], (0, 220, 255, 255), 3)
    for b in D["buildings"]:
        poly(b["poly"], (255, 60, 60, 255), 2)
        c = px(*b["center"])
        d.text((c[0] - 14, c[1] - 6), (b.get("name") or b.get("kind") or "")[:6],
               fill=(255, 255, 255, 255))
    for l in D["leisure"]:
        poly(l["poly"], (255, 160, 0, 255), 1)
    for r in D["roads"]:
        d.line([px(*p) for p in r["pts"]], fill=(255, 255, 255, 160), width=1)
    for g in D["gates"]:
        c = px(*g["pos"])
        d.ellipse([c[0] - 5, c[1] - 5, c[0] + 5, c[1] + 5], outline=(255, 0, 255, 255), width=2)

    im.save(out, quality=90)
    print("saved", out, im.size, "MPP=%.4f" % MPP)


if __name__ == "__main__":
    main()
