import math, os, urllib.request, concurrent.futures as cf
from PIL import Image

LAT, LON = 23.06467, 113.39856
Z = 18
N = 2 ** Z
cx = int((LON + 180) / 360 * N)
lat_r = math.radians(LAT)
cy = int((1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * N)
R = 6
T = 256
os.makedirs("tiles2", exist_ok=True)

def get(tx, ty):
    p = f"tiles2/{tx}_{ty}.png"
    if not os.path.exists(p) or os.path.getsize(p) < 500:
        url = f"https://webrd0{(tx % 4) + 1}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={tx}&y={ty}&z={Z}"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=40) as r:
            open(p, "wb").write(r.read())
    return (tx, ty, p)

jobs = [(cx + dx, cy + dy) for dx in range(-R, R + 1) for dy in range(-R, R + 1)]
out = Image.new("RGB", ((2 * R + 1) * T, (2 * R + 1) * T), (255, 255, 255))
with cf.ThreadPoolExecutor(16) as ex:
    for tx, ty, p in ex.map(lambda a: get(*a), jobs):
        out.paste(Image.open(p).convert("RGB"), ((tx - (cx - R)) * T, (ty - (cy - R)) * T))

out.save("campus_amap2.png")
mpp = 156543.03392 * math.cos(lat_r) / (2 ** Z)
print("center tile", cx, cy, "size", out.size, "mpp", round(mpp, 4), "covers_m", round(out.size[0] * mpp))
print("center lat/lon of image:", LAT, LON)
