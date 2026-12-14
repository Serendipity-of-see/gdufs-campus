import json, math
from PIL import Image, ImageDraw

# --- tile math (Web Mercator) ---
def lon2x(lon, z):
    return (lon + 180.0) / 360.0 * (2 ** z)

def lat2y(lat, z):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * (2 ** z)

Z = 18
T = 256
LAT, LON = 23.0654, 113.3967
CX = int(lon2x(LON, Z))
CY = int(lat2y(LAT, Z))
R = 4
N_T = 2 * R + 1

def ll2px(lat, lon):
    """world pixel -> pixel in the stitched image"""
    wx = lon2x(lon, Z) * T
    wy = lat2y(lat, Z) * T
    return wx - (CX - R) * T, wy - (CY - R) * T

def px2ll(px, py):
    wx = px + (CX - R) * T
    wy = py + (CY - R) * T
    lon = wx / T / (2 ** Z) * 360.0 - 180.0
    n = math.pi - 2 * math.pi * wy / (T * (2 ** Z))
    lat = math.degrees(math.atan(0.5 * (math.exp(n) - math.exp(-n))))
    return lat, lon

base = Image.open("campus_sat.jpg").convert("RGB")
W, H = base.size
ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(ov)

def geom_pts(e):
    pts = []
    if e.get("geometry"):
        pts = [(p["lat"], p["lon"]) for p in e["geometry"]]
    elif e.get("bounds"):
        b = e["bounds"]
        pts = [(b["minlat"], b["minlon"]), (b["maxlat"], b["maxlon"])]
    return pts

# water
try:
    w = json.load(open("osm/water.json", encoding="utf-8"))
    for e in w.get("elements", []):
        pts = [ll2px(a, o) for a, o in geom_pts(e)]
        if len(pts) > 2:
            d.polygon(pts, fill=(0, 120, 255, 90), outline=(0, 80, 255, 255))
except Exception as ex:
    print("water overlay skip", ex)

# landuse
try:
    lu = json.load(open("osm/landuse.json", encoding="utf-8"))
    for e in lu.get("elements", []):
        pts = [ll2px(a, o) for a, o in geom_pts(e)]
        if len(pts) > 2:
            d.polygon(pts, outline=(255, 0, 255, 200))
except Exception as ex:
    print("landuse overlay skip", ex)

# highways
try:
    hw = json.load(open("osm/highway.json", encoding="utf-8"))
    for e in hw.get("elements", []):
        pts = [ll2px(a, o) for a, o in geom_pts(e)]
        if len(pts) > 1:
            t = e.get("tags", {}).get("highway", "")
            col = (255, 255, 0, 255) if t in ("primary", "secondary", "tertiary", "trunk") else (255, 140, 0, 255)
            wd = 4 if t in ("primary", "secondary", "tertiary", "trunk") else 2
            d.line(pts, fill=col, width=wd)
except Exception as ex:
    print("highway overlay skip", ex)

# buildings
try:
    b = json.load(open("osm/building.json", encoding="utf-8"))
    for e in b.get("elements", []):
        pts = [ll2px(a, o) for a, o in geom_pts(e)]
        if len(pts) > 2:
            d.polygon(pts, fill=(255, 0, 0, 70), outline=(255, 0, 0, 255))
except Exception as ex:
    print("building overlay skip", ex)

out = Image.alpha_composite(base.convert("RGBA"), ov).convert("RGB")

# grid
gd = ImageDraw.Draw(out)
for gx in range(0, W, 128):
    gd.line([(gx, 0), (gx, H)], fill=(0, 255, 255), width=1)
    gd.text((gx + 3, 3), str(gx), fill=(255, 255, 255))
for gy in range(0, H, 128):
    gd.line([(0, gy), (W, gy)], fill=(0, 255, 255), width=1)
    gd.text((3, gy + 3), str(gy), fill=(255, 255, 255))

out.save("sat_annotated.jpg", quality=92)
print("saved sat_annotated.jpg", out.size)
print("px of lib coord:", ll2px(LAT, LON))
print("ll of center:", px2ll(W / 2, H / 2))
