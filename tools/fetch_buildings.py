import json, urllib.request, urllib.parse, time, os, random

MIRRORS = [
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

# split campus bbox into a 3x3 grid of small boxes to keep queries light
LAT0, LON0, LAT1, LON1 = 23.0600, 113.3900, 23.0720, 113.4040
NX = NY = 3
cells = []
for i in range(NX):
    for j in range(NY):
        a0 = LAT0 + (LAT1 - LAT0) * i / NY
        a1 = LAT0 + (LAT1 - LAT0) * (i + 1) / NY
        o0 = LON0 + (LON1 - LON0) * j / NX
        o1 = LON0 + (LON1 - LON0) * (j + 1) / NX
        cells.append(f"{a0:.5f},{o0:.5f},{a1:.5f},{o1:.5f}")

os.makedirs("osm", exist_ok=True)

def attempt(q, m):
    url = m + "?" + urllib.parse.urlencode({"data": q})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        txt = r.read().decode("utf-8", "ignore")
    return json.loads(txt) if txt.lstrip().startswith("{") else None

all_els = {}
for idx, bb in enumerate(cells):
    q = f'[out:json][timeout:60];(way["building"]({bb});relation["building"]({bb}););out geom;'
    got = None
    for i in range(10):
        m = MIRRORS[i % 2]
        try:
            got = attempt(q, m)
        except Exception as e:
            print(f"  cell{idx} try{i} err {e}"); time.sleep(2); continue
        if got is not None:
            break
        time.sleep(1.5 + random.random() * 2)
    if not got:
        print(f"  cell{idx} FAILED"); continue
    n = 0
    for e in got.get("elements", []):
        all_els[(e["type"], e["id"])] = e
        n += 1
    print(f"  cell{idx} ok +{n} (total {len(all_els)})")

json.dump({"elements": list(all_els.values())}, open("osm/building.json", "w", encoding="utf-8"), ensure_ascii=False)
print("TOTAL buildings:", len(all_els))
