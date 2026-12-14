"""抓取校园周边公交站，用于定位「广外站」（官方称其在生活区1号门和教学楼西南门外）。

同样处理 Overpass「成功但为空」的情况。
"""
import json
import os
import random
import time
import urllib.parse
import urllib.request

MIRRORS = [
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
]
BBOX = "23.0580,113.3850,23.0730,113.4010"
os.makedirs("osm5", exist_ok=True)


def attempt(query, mirror):
    url = mirror + "?" + urllib.parse.urlencode({"data": query})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
    with urllib.request.urlopen(req, timeout=150) as r:
        text = r.read().decode("utf-8", "ignore")
    if not text.lstrip().startswith("{"):
        return None
    data = json.loads(text)
    return data if data.get("elements") else None


def robust(query, out, what):
    if os.path.exists(out):
        try:
            if json.load(open(out, encoding="utf-8")).get("elements"):
                print(f"  [缓存] {what}")
                return json.load(open(out, encoding="utf-8"))
        except Exception:
            pass
    for rnd in range(40):
        for i in range(6):
            try:
                d = attempt(query, MIRRORS[(i + rnd) % len(MIRRORS)])
            except Exception as exc:
                print("   err", type(exc).__name__, flush=True)
                time.sleep(2)
                continue
            if d is not None:
                json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False)
                print(f"  OK {what}: {len(d['elements'])} 个要素", flush=True)
                return d
            time.sleep(1 + random.random() * 2)
        print(f"   第 {rnd} 轮仍为空，重试 {what}", flush=True)
        time.sleep(3)
    print(f"  FAIL {what}", flush=True)
    return None


robust(
    f'[out:json][timeout:90];('
    f'node["highway"="bus_stop"]({BBOX});'
    f'node["public_transport"="platform"]({BBOX});'
    f'node["railway"="station"]({BBOX});'
    f'node["railway"="tram_stop"]({BBOX});'
    f');out;',
    "osm5/transit.json",
    "公交站/地铁站",
)

print("\n=== 站点清单 ===")
p = "osm5/transit.json"
if os.path.exists(p):
    import math

    LAT0, LON0 = 23.0655, 113.3927
    M_LAT = 111320.0
    M_LON = 111320.0 * math.cos(math.radians(LAT0))
    d = json.load(open("campus.json", encoding="utf-8"))
    LATo, LONo = d["meta"]["originLatLon"]
    LIB_C = ((LONo - LON0) * M_LON, (LATo - LAT0) * M_LAT)
    rows = []
    for e in json.load(open(p, encoding="utf-8"))["elements"]:
        t = e.get("tags", {})
        if e.get("lat") is None:
            continue
        x = (e["lon"] - LON0) * M_LON - LIB_C[0]
        y = (e["lat"] - LAT0) * M_LAT - LIB_C[1]
        rows.append((t.get("name") or "(无名)", x, y, t.get("highway") or t.get("railway") or t.get("public_transport") or ""))
    rows.sort(key=lambda r: -r[2])
    for nm, x, y, k in rows:
        print(f"  {nm:<24} ({x:7.1f},{y:7.1f})  {k}")
