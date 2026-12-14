import math, os, urllib.request, concurrent.futures as cf
from PIL import Image

LAT, LON = 23.0654, 113.3967
Z = 18
N = 2 ** Z
cx = int((LON + 180) / 360 * N)
lat_r = math.radians(LAT)
cy = int((1 - math.log(math.tan(lat_r) + 1 / math.cos(lat_r)) / math.pi) / 2 * N)

R = 4  # grid radius -> (2R+1)^2 tiles
T = 256
out = Image.new("RGB", ((2 * R + 1) * T, (2 * R + 1) * T))
os.makedirs("tiles", exist_ok=True)

def get(tx, ty):
    p = f"tiles/{Z}_{tx}_{ty}.jpg"
    if not os.path.exists(p) or os.path.getsize(p) < 1000:
        url = f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{ty}/{tx}"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=40) as r:
            open(p, "wb").write(r.read())
    return (tx, ty, p)

jobs = [(cx + dx, cy + dy) for dx in range(-R, R + 1) for dy in range(-R, R + 1)]
with cf.ThreadPoolExecutor(12) as ex:
    for tx, ty, p in ex.map(lambda a: get(*a), jobs):
        im = Image.open(p).convert("RGB")
        out.paste(im, ((tx - (cx - R)) * T, (ty - (cy - R)) * T))

out.save("campus_sat.jpg", quality=92)
print("center tile", cx, cy, "saved", out.size)

# meters per pixel at this latitude/zoom
mpp = 156543.03392 * math.cos(lat_r) / (2 ** Z)
print("meters_per_pixel", round(mpp, 4))
print("image covers meters", round(out.size[0] * mpp))
