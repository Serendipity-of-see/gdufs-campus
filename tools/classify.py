from PIL import Image, ImageDraw
from collections import Counter

im = Image.open("campus_amap.png").convert("RGB")
W, H = im.size
px = im.load()

# classify by nearest of the dominant palette colours
PALETTE = {
    "green":  [(207,232,167),(209,229,172),(206,229,168),(231,243,211),(221,239,223),(218,232,218),(233,237,218)],
    "water":  [(173,210,255)],
    "road":   [(255,255,255),(254,254,254),(255,255,254)],
    "bldgA":  [(236,240,221)],
    "bldgB":  [(252,249,242)],
    "bldgC":  [(238,235,211)],
    "bldgD":  [(230,237,238)],
    "bldgE":  [(218,234,234)],
    "grey":   [(218,218,218)],
    "olive":  [(218,219,196)],
}
# build lookup of exact colours -> class
exact = {}
for k, cols in PALETTE.items():
    for c in cols:
        exact[c] = k

def classify(c):
    if c in exact:
        return exact[c]
    # nearest palette colour
    best, bk = 1e9, None
    for k, cols in PALETTE.items():
        for p in cols:
            d = (c[0]-p[0])**2 + (c[1]-p[1])**2 + (c[2]-p[2])**2
            if d < best:
                best, bk = d, k
    return bk if best < 900 else "other"

VIZ = {
    "green": (40, 90, 40), "water": (0, 80, 255), "road": (255, 255, 255),
    "bldgA": (255, 0, 0), "bldgB": (255, 140, 0), "bldgC": (255, 255, 0),
    "bldgD": (255, 0, 255), "bldgE": (0, 255, 255), "grey": (160, 160, 160),
    "olive": (140, 100, 40), "other": (20, 20, 20),
}

out = Image.new("RGB", (W, H), (0, 0, 0))
op = out.load()
counts = Counter()
for y in range(H):
    for x in range(W):
        k = classify(px[x, y])
        counts[k] += 1
        op[x, y] = VIZ[k]

out.save("amap_class.png")
print(counts.most_common())

# grid overlay on classified image
g = out.copy()
d = ImageDraw.Draw(g)
for gx in range(0, W, 128):
    d.line([(gx, 0), (gx, H)], fill=(255, 255, 255), width=1)
    d.text((gx + 3, 3), str(gx), fill=(255, 255, 255))
for gy in range(0, H, 128):
    d.line([(0, gy), (W, gy)], fill=(255, 255, 255), width=1)
    d.text((3, gy + 3), str(gy), fill=(255, 255, 255))
g.save("amap_class_grid.png")
print("saved")
