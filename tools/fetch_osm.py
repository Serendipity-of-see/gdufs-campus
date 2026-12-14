import json, urllib.request, urllib.parse, time, os

MIRRORS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
]

BBOX = "23.0600,113.3900,23.0720,113.4040"

QUERIES = {
    "building": f'[out:json][timeout:60];(way["building"]({BBOX});relation["building"]({BBOX}););out geom;',
    "highway": f'[out:json][timeout:60];(way["highway"]({BBOX}););out geom;',
    "water": f'[out:json][timeout:60];(way["natural"="water"]({BBOX});relation["natural"="water"]({BBOX});way["waterway"]({BBOX}););out geom;',
    "leisure": f'[out:json][timeout:60];(way["leisure"]({BBOX});relation["leisure"]({BBOX}););out geom;',
    "landuse": f'[out:json][timeout:60];(way["landuse"]({BBOX});relation["landuse"]({BBOX}););out geom;',
    "poi": f'[out:json][timeout:60];(node["name"]({BBOX});way["amenity"]({BBOX}););out center tags;',
}


def try_fetch(q):
    for m in MIRRORS:
        try:
            url = m + "?" + urllib.parse.urlencode({"data": q})
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
            with urllib.request.urlopen(req, timeout=90) as r:
                raw = r.read()
            txt = raw.decode("utf-8", "ignore")
            if txt.lstrip().startswith("{"):
                return json.loads(txt), m
            print("   non-json from", m, "->", txt[:160].replace("\n", " "))
        except Exception as e:
            print("   fail", m, e)
    return None, None


os.makedirs("osm", exist_ok=True)
summary = {}
for name, q in QUERIES.items():
    print("==", name)
    data, m = try_fetch(q)
    if not data:
        print("   !! FAILED", name)
        continue
    els = data.get("elements", [])
    json.dump(data, open(f"osm/{name}.json", "w", encoding="utf-8"), ensure_ascii=False)
    summary[name] = len(els)
    print("   ok", len(els), "elements from", m)
    time.sleep(1)

print(json.dumps(summary, ensure_ascii=False))
