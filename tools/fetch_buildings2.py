import json, urllib.request, urllib.parse, time, os, random, sys

MIRRORS = [
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

LAT0, LON0, LAT1, LON1 = 23.0600, 113.3900, 23.0720, 113.4040
NX = NY = 3
cells = []
for i in range(NY):
    for j in range(NX):
        a0 = LAT0 + (LAT1 - LAT0) * i / NY
        a1 = LAT0 + (LAT1 - LAT0) * (i + 1) / NY
        o0 = LON0 + (LON1 - LON0) * j / NX
        o1 = LON0 + (LON1 - LON0) * (j + 1) / NX
        cells.append(f"{a0:.5f},{o0:.5f},{a1:.5f},{o1:.5f}")

os.makedirs("osm/cells", exist_ok=True)

def attempt(q, m):
    url = m + "?" + urllib.parse.urlencode({"data": q})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        txt = r.read().decode("utf-8", "ignore")
    return json.loads(txt) if txt.lstrip().startswith("{") else None

rounds = int(sys.argv[1]) if len(sys.argv) > 1 else 6
for rnd in range(rounds):
    pending = []
    for idx, bb in enumerate(cells):
        p = f"osm/cells/b{idx}.json"
        if os.path.exists(p) and json.load(open(p, encoding="utf-8")).get("elements"):
            continue
        pending.append((idx, bb, p))
    if not pending:
        print("all cells done"); break
    print(f"round {rnd}: {len(pending)} pending")
    for idx, bb, p in pending:
        q = f'[out:json][timeout:60];(way["building"]({bb});relation["building"]({bb}););out geom;'
        got = None
        for i in range(8):
            m = MIRRORS[(i + rnd) % 2]
            try:
                got = attempt(q, m)
            except Exception as e:
                time.sleep(2); continue
            if got is not None:
                break
            time.sleep(1 + random.random() * 2)
        if got is None:
            print(f"  cell{idx} still failing"); continue
        json.dump(got, open(p, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"  cell{idx} ok +{len(got.get('elements', []))}")
        time.sleep(1)

all_els = {}
for idx in range(len(cells)):
    p = f"osm/cells/b{idx}.json"
    if not os.path.exists(p):
        continue
    for e in json.load(open(p, encoding="utf-8")).get("elements", []):
        all_els[(e["type"], e["id"])] = e
json.dump({"elements": list(all_els.values())}, open("osm/building.json", "w", encoding="utf-8"), ensure_ascii=False)
print("TOTAL buildings:", len(all_els))
