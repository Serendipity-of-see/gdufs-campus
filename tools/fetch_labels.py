import math, os, urllib.request, concurrent.futures as cf
from PIL import Image

LAT, LON = 23.0654, 113.3967
Z = 18
N = 2 ** Z
cx = int((LON + 180) / 360 * N)
lat_r = math.radians(LAT)
cy = int((1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * N)
R = 4
T = 256
os.makedirs("tiles_lbl", exist_ok=True)

SOURCES = {
    "cartodb": "https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png",
    "amap": "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}",
}

def fetch(src, tx, ty):
    p = f"tiles_lbl/{src}_{tx}_{ty}.png"
    if not os.path.exists(p) or os.path.getsize(p) < 500:
        url = SOURCES[src].format(z=Z, x=tx, y=ty)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                open(p, "wb").write(r.read())
        except Exception as e:
            print("FAIL", src, tx, ty, e)
            return None
    return p

jobs = [(s, cx + dx, cy + dy) for s in SOURCES for dx in range(-R, R + 1) for dy in range(-R, R + 1)]
with cf.ThreadPoolExecutor(12) as ex:
    res = list(ex.map(lambda a: (a[0], a[1], a[2], fetch(*a)), jobs))

for src in SOURCES:
    out = Image.new("RGB", ((2 * R + 1) * T, (2 * R + 1) * T), (255, 255, 255))
    for s, tx, ty, p in res:
        if s != src or not p:
            continue
        try:
            im = Image.open(p).convert("RGB")
        except Exception as e:
            print("bad img", p, e); continue
        out.paste(im, ((tx - (cx - R)) * T, (ty - (cy - R)) * T))
    out.save(f"campus_{src}.png")
    print("saved", src, out.size)

# also crop satellite into quadrants at 2x for detail viewing
sat = Image.open("campus_sat.jpg")
W, H = sat.size
half = W // 2
for i, (ox, oy) in enumerate([(0, 0), (half, 0), (0, half), (half, half)]):
    c = sat.crop((ox, oy, ox + half, oy + half)).resize((half * 2, half * 2), Image.LANCZOS)
    c.save(f"sat_q{i}.jpg", quality=90)
print("quadrants saved")
