"""抓取校园围栏 / 校门相关 OSM 要素。

Overpass 镜像不稳定（会间歇返回 406 / 500 / runtime error），所以多镜像 + 多轮重试，
已成功的查询不会重复抓。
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

# 与 osm2 一致的范围（纬度, 经度）
BBOX = "23.0580,113.3850,23.0730,113.4010"

Q = {
    # 围栏 / 围墙 / 校门栏杆
    "barrier": (
        f'[out:json][timeout:90];('
        f'way["barrier"]({BBOX});relation["barrier"]({BBOX});'
        f'node["barrier"]({BBOX});'
        f');out geom;'
    ),
    # 出入口（校门、门洞）
    "entrance": (
        f'[out:json][timeout:90];('
        f'node["entrance"]({BBOX});way["entrance"]({BBOX});'
        f'node["amenity"="gate"]({BBOX});way["amenity"="gate"]({BBOX});'
        f'way["building"="gatehouse"]({BBOX});'
        f'node["barrier"="gate"]({BBOX});'
        f');out geom;'
    ),
    # 校园用地范围（大学/学校多边形）
    "amenity": (
        f'[out:json][timeout:90];('
        f'way["amenity"~"university|school|college"]({BBOX});'
        f'relation["amenity"~"university|school|college"]({BBOX});'
        f'way["landuse"~"education|institutional"]({BBOX});'
        f'relation["landuse"~"education|institutional"]({BBOX});'
        f'node["amenity"~"university|school|college"]({BBOX});'
        f');out geom;'
    ),
}

os.makedirs("osm3", exist_ok=True)


def attempt(query, mirror):
    url = mirror + "?" + urllib.parse.urlencode({"data": query})
    req = urllib.request.Request(
        url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"}
    )
    with urllib.request.urlopen(req, timeout=150) as r:
        text = r.read().decode("utf-8", "ignore")
    return json.loads(text) if text.lstrip().startswith("{") else None


def done(name):
    path = f"osm3/{name}.json"
    if not os.path.exists(path):
        return False
    try:
        return bool(json.load(open(path, encoding="utf-8")).get("elements"))
    except Exception:
        return False


for rnd in range(40):
    pending = [(n, q) for n, q in Q.items() if not done(n)]
    if not pending:
        print("ALL DONE", flush=True)
        break
    print("round", rnd, "pending", [n for n, _ in pending], flush=True)
    for name, query in pending:
        for i in range(6):
            try:
                data = attempt(query, MIRRORS[(i + rnd) % len(MIRRORS)])
            except Exception as exc:
                print("   ", name, "err", type(exc).__name__, flush=True)
                time.sleep(2)
                continue
            if data is not None:
                json.dump(
                    data,
                    open(f"osm3/{name}.json", "w", encoding="utf-8"),
                    ensure_ascii=False,
                )
                print("  ", name, "OK", len(data.get("elements", [])), flush=True)
                break
            time.sleep(1 + random.random() * 2)
    time.sleep(3)

print("--- 汇总 ---")
for name in Q:
    if done(name):
        els = json.load(open(f"osm3/{name}.json", encoding="utf-8"))["elements"]
        print(f"{name}: {len(els)} 个要素")
        seen = {}
        for e in els:
            t = e.get("tags", {})
            key = " ".join(
                f"{k}={t[k]}"
                for k in ("barrier", "entrance", "amenity", "building", "landuse", "name")
                if k in t
            )
            seen[key] = seen.get(key, 0) + 1
        for k, c in sorted(seen.items(), key=lambda kv: -kv[1])[:25]:
            print(f"    {c:4d}  {k}")
    else:
        print(f"{name}: 未取得")
