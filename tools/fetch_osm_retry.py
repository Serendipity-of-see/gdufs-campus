import json, urllib.request, urllib.parse, time, os, random

MIRRORS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
BBOX = "23.0600,113.3900,23.0720,113.4040"

QUERIES = {
    "building": f'[out:json][timeout:90];(way["building"]({BBOX});relation["building"]({BBOX}););out geom;',
    "water": f'[out:json][timeout:90];(way["natural"="water"]({BBOX});relation["natural"="water"]({BBOX});way["waterway"]({BBOX}););out geom;',
    "leisure": f'[out:json][timeout:90];(way["leisure"]({BBOX});relation["leisure"]({BBOX}););out geom;',
    "landuse": f'[out:json][timeout:90];(way["landuse"]({BBOX});relation["landuse"]({BBOX}););out geom;',
    "poi": f'[out:json][timeout:90];(node["name"]({BBOX});way["amenity"]({BBOX});way["name"]({BBOX}););out center tags;',
}

os.makedirs("osm", exist_ok=True)

def attempt(q, m):
    url = m + "?" + urllib.parse.urlencode({"data": q})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        txt = r.read().decode("utf-8", "ignore")
    if txt.lstrip().startswith("{"):
        return json.loads(txt)
    return None

for name, q in QUERIES.items():
    out = f"osm/{name}.json"
    if os.path.exists(out):
        d = json.load(open(out, encoding="utf-8"))
        if d.get("elements"):
            print("skip", name, len(d["elements"])); continue
    ok = False
    for i in range(14):
        m = MIRRORS[i % len(MIRRORS)]
        try:
            d = attempt(q, m)
        except Exception as e:
            print(f"  {name} try{i} err {e}"); time.sleep(2); continue
        if d is not None:
            json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False)
            print(f"  {name} OK try{i} -> {len(d.get('elements', []))} elements ({m})")
            ok = True; break
        print(f"  {name} try{i} non-json ({m})"); time.sleep(2 + random.random() * 2)
    if not ok:
        print("  !!", name, "FAILED")
    time.sleep(1)
