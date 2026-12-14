"""按 way id 抓取广外校园 relation 的 outer 成员几何。

relation 13900183 = 广东外语外贸大学(大学城校区)
同时抓隔壁三所学校的外轮廓，用于排除。

注意：Overpass 镜像常返回 `{"elements":[]}` 这类「成功但为空」的响应，
必须把空结果也当作失败继续重试，否则会静默拿到空数据。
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

RELS = {
    "gdufs": 13900183,
    "sysu": 13970366,
    "gzucm": 13970409,
    "gdpuh": 17909943,
}

os.makedirs("osm4", exist_ok=True)


def attempt(query, mirror):
    url = mirror + "?" + urllib.parse.urlencode({"data": query})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 campus3d/1.0"})
    with urllib.request.urlopen(req, timeout=150) as r:
        text = r.read().decode("utf-8", "ignore")
    if not text.lstrip().startswith("{"):
        return None
    data = json.loads(text)
    return data if data.get("elements") else None   # 空结果视为失败


def robust(query, out, what):
    """多镜像多轮重试，直到拿到非空结果；已存在有效文件则跳过。"""
    if os.path.exists(out):
        try:
            if json.load(open(out, encoding="utf-8")).get("elements"):
                print(f"  [缓存] {what}", flush=True)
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


# 1) 各 relation 的成员 way id
rel_members = {}
for key, rid in RELS.items():
    d = robust(
        f"[out:json][timeout:90];relation({rid});out geom;",
        f"osm4/rel_{key}.json",
        f"relation {key}",
    )
    if not d:
        continue
    ways = [m["ref"] for m in d["elements"][0].get("members", []) if m["type"] == "way"]
    rel_members[key] = ways
    print(f"     {key}: {len(ways)} 条 outer way", flush=True)

# 2) 抓这些 way 的几何（分批，避免单次查询过大）
all_ids = sorted({i for v in rel_members.values() for i in v})
print("抓取 way 几何，共", len(all_ids), "条", flush=True)

got = {}
BATCH = 25
for k in range(0, len(all_ids), BATCH):
    chunk = all_ids[k : k + BATCH]
    idstr = ",".join(str(i) for i in chunk)
    d = robust(
        f"[out:json][timeout:90];way(id:{idstr});out geom;",
        f"osm4/ways_{k // BATCH}.json",
        f"ways 批次{k // BATCH}",
    )
    if d:
        for e in d["elements"]:
            got[e["id"]] = e

json.dump({"elements": list(got.values())}, open("osm4/outer_ways.json", "w", encoding="utf-8"), ensure_ascii=False)

print("--- 汇总 ---")
print("拿到", len(got), "/", len(all_ids))
for key, ways in rel_members.items():
    miss = [w for w in ways if w not in got]
    npts = sum(len(got[w].get("geometry", [])) for w in ways if w in got)
    print(f"  {key}: {len(ways)} way，缺失 {len(miss)}，总点数 {npts}")
    if miss:
        print(f"      缺失: {miss}")
