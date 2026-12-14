"""以广外大学城校区为中心，重新抓取高德标注图 + 卫星图 + OSM 数据。"""
import json, math, os, urllib.request, urllib.parse, concurrent.futures as cf, random, time
from PIL import Image

# 广外校区中心（WGS-84），由 OSM 命名建筑反推
LAT0, LON0 = 23.0655, 113.3927
Z, T = 18, 256
N = 2 ** Z
R = 6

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

def wgs2gcj(lat, lon):
    dl = _tl(lon - 105, lat - 35)
    dn = _tn(lon - 105, lat - 35)
    rad = lat / 180 * math.pi
    m = 1 - EE * math.sin(rad) ** 2
    s = math.sqrt(m)
    dl = (dl * 180) / ((A * (1 - EE)) / (m * s) * math.pi)
    dn = (dn * 180) / (A / s * math.cos(rad) * math.pi)
    return lat + dl, lon + dn

GLAT, GLON = wgs2gcj(LAT0, LON0)
print("WGS center", LAT0, LON0, "-> GCJ", round(GLAT, 6), round(GLON, 6))

def tile_center(lat, lon):
    cx = int((lon + 180) / 360 * N)
    r = math.radians(lat)
    cy = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N)
    return cx, cy

def fetch_grid(prefix, urlfmt, lat, lon, name):
    cx, cy = tile_center(lat, lon)
    os.makedirs(prefix, exist_ok=True)
    def get(tx, ty):
        p = f"{prefix}/{tx}_{ty}"
        if not os.path.exists(p) or os.path.getsize(p) < 500:
            u = urlfmt.format(z=Z, x=tx, y=ty, shard=(tx % 4) + 1)
            for k in range(6):
                try:
                    req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=40) as r:
                        open(p, "wb").write(r.read())
                    break
                except Exception as e:
                    if k == 5:
                        raise
                    time.sleep(1 + k)
        return tx, ty, p
    jobs = [(cx + dx, cy + dy) for dx in range(-R, R + 1) for dy in range(-R, R + 1)]
    out = Image.new("RGB", ((2 * R + 1) * T, (2 * R + 1) * T), (255, 255, 255))
    with cf.ThreadPoolExecutor(16) as ex:
        for tx, ty, p in ex.map(lambda a: get(*a), jobs):
            out.paste(Image.open(p).convert("RGB"), ((tx - (cx - R)) * T, (ty - (cy - R)) * T))
    out.save(name)
    print("saved", name, out.size, "tiles center", cx, cy)
    return cx, cy

SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
AMAP = "https://webrd0{shard}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"

fetch_grid("t3_sat", SAT, LAT0, LON0, "gdufs_sat.png")
fetch_grid("t3_amap", AMAP, GLAT, GLON, "gdufs_amap.png")

json.dump({"lat0": LAT0, "lon0": LON0, "glat": GLAT, "glon": GLON, "z": Z, "r": R},
          open("gdufs_center.json", "w"))

# ---- OSM：以广外为中心的 bbox ----
BBOX = "23.0580,113.3850,23.0730,113.4010"
MIRRORS = ["https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
Q = {
    "building": f'[out:json][timeout:90];(way["building"]({BBOX});relation["building"]({BBOX}););out geom;',
    "highway": f'[out:json][timeout:90];(way["highway"]({BBOX}););out geom;',
    "water": f'[out:json][timeout:90];(way["natural"="water"]({BBOX});relation["natural"="water"]({BBOX});way["waterway"]({BBOX}););out geom;',
    "leisure": f'[out:json][timeout:90];(way["leisure"]({BBOX});relation["leisure"]({BBOX}););out geom;',
    "landuse": f'[out:json][timeout:90];(way["landuse"]({BBOX});relation["landuse"]({BBOX}););out geom;',
}
os.makedirs("osm2", exist_ok=True)
def attempt(q, m):
    url = m + "?" + urllib.parse.urlencode({"data": q})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        txt = r.read().decode("utf-8", "ignore")
    return json.loads(txt) if txt.lstrip().startswith("{") else None

for name, q in Q.items():
    p = f"osm2/{name}.json"
    if os.path.exists(p) and json.load(open(p, encoding="utf-8")).get("elements"):
        print("skip", name); continue
    for i in range(16):
        m = MIRRORS[i % 2]
        try:
            d = attempt(q, m)
        except Exception as e:
            time.sleep(2); continue
        if d is not None:
            json.dump(d, open(p, "w", encoding="utf-8"), ensure_ascii=False)
            print("osm", name, "OK", len(d.get("elements", [])), "elements")
            break
        time.sleep(1.5 + random.random() * 2)
    else:
        print("osm", name, "FAILED")
