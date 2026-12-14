"""Validate dataset topology and produce a georeferenced satellite overlay."""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
data = json.loads((ROOT / 'public/data/campus.json').read_text(encoding='utf-8'))
shapes = [(b, Polygon(b['poly'], b.get('holes', []))) for b in data['buildings']]
invalid = [b['id'] for b, p in shapes if not p.is_valid or p.area <= 0]
if invalid:
    raise ValueError(f'Invalid building polygons: {invalid}')
if len({b['id'] for b, _ in shapes}) != len(shapes):
    raise ValueError('Duplicate building IDs')
names = [b['name'] for b, _ in shapes if b.get('name')]
if len(names) != len(set(names)):
    raise ValueError('Duplicate building names')
tower = data['landmarks']['clockTower']
host = next(p for b, p in shapes if b['id'] == tower['buildingId'])
clock_inside = host.covers(Point(tower['pos']))
if not clock_inside:
    raise ValueError('Clock tower is outside its host building')
overlaps = []
for i, (a, pa) in enumerate(shapes):
    for b, pb in shapes[i + 1:]:
        area = pa.intersection(pb).area
        if area > 5:
            overlaps.append({'a': a['id'], 'b': b['id'], 'area': round(area, 2)})
if overlaps:
    raise ValueError(f'Overlapping building polygons: {overlaps}')



def ground_rings(b):
    if b.get('groundOpen'):
        return []
    return b.get('groundPolys', [b.get('groundPoly', b['poly'])])


by_id = {b['id']: b for b, _ in shapes}
for b, footprint in shapes:
    owner = by_id.get(b.get('structureId'))
    if 'structureId' in b and not (owner and owner.get('name') and 'structureId' not in owner):
        raise ValueError(f"Invalid building part owner: {b['id']}")
    upper = b.get('upperWings', [])
    parts = ground_rings(b) if 'groundPoly' in b or 'groundPolys' in b else []
    for ring in parts + upper + b.get('groundColumns', []):
        part = Polygon(ring)
        if not part.is_valid or not footprint.buffer(0.02).covers(part):
            raise ValueError(f"Invalid ground obstacle: {b['id']}")

reviewed_roads = [r for r in data['roads'] if r.get('approximate')]
obstacles = unary_union([p for _, p in shapes] +
                        [Polygon(w['poly']) for w in data['waters'] if w['area'] > 300])
for r in reviewed_roads:
    path = LineString(r['pts'])
    if path.distance(obstacles) < r['width'] / 2 + 1.5:
        raise ValueError(f"Reviewed path too close to building or water: {r['id']}")

aligned_pitches = []
road_widths = dict(primary=14, secondary=12, tertiary=9, primary_link=8,
                   secondary_link=8, motorway_link=8, unclassified=7, residential=7,
                   cycleway=2.6, footway=2.6, pedestrian=3, path=2.2, steps=3)
ground = unary_union([Polygon(ring, b.get('holes', []))
                      for b, _ in shapes for ring in ground_rings(b)] +
                     [Polygon(c) for b, _ in shapes for c in b.get('groundColumns', [])])
surface = [r for r in data['roads'] if r.get('tunnel', 'no') == 'no' and int(r.get('layer', 0)) >= 0]
for r in surface:
    width = r.get('width', road_widths.get(r['type'], 5.5))
    if LineString(r['pts']).distance(ground) < width / 2:
        raise ValueError(f"Road overlaps a ground obstacle: {r.get('id', r.get('osmId'))}")

for pitch in [p for p in data['leisure'] if p.get('sport') == 'soccer']:
    track = next(t for t in data['leisure'] if t['kind'] == 'track' and t['name'] == pitch['name'])
    aligned = (pitch['field']['center'] == track['field']['center']
               and pitch['field']['angle'] == track['field']['angle']
               and Polygon(track['poly']).buffer(-6).covers(Polygon(pitch['poly'])))
    if not aligned:
        raise ValueError(f"Football pitch is misaligned: {pitch['name']}")
    aligned_pitches.append(pitch['name'])

ref = data['meta']['referenceRaster']
left, bottom, right, top = ref['bounds']
im = Image.open(ROOT / 'tools/gdufs_sat.png').convert('RGB')
scale = im.width / (right - left)
def pixel(p):
    return ((p[0] - left) * scale, (top - p[1]) * scale)

draw = ImageDraw.Draw(im)
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 15)
for b, p in shapes:
    coords = list(p.exterior.coords)
    draw.line([pixel(q) for q in coords], fill='#ffce72', width=2)
    for h in p.interiors:
        draw.line([pixel(q) for q in h.coords], fill='#ffce72', width=2)
    if b.get('name'):
        draw.text(pixel(b['center']), b['name'], font=font, fill='white', stroke_width=2, stroke_fill='#23382b')
for r in surface:
    draw.line([pixel(p) for p in r['pts']], fill='#f3faff' if r.get('displayOnly') else '#21e9fb',
              width=4 if 'id' in r else 2)
for part in data['campusPolys']:
    draw.line([pixel(p) for p in part['outer'] + [part['outer'][0]]], fill='#6fead5', width=3)
x, y = pixel(tower['pos'])
draw.ellipse((x-12, y-12, x+12, y+12), outline='#ff5666', width=4)
draw.text((x+16, y-16), '钟楼（B座连体，位置近似）', fill='white', font=font, stroke_width=2, stroke_fill='#41292a')
target = ROOT / 'docs/verification'
target.mkdir(parents=True, exist_ok=True)
im.resize((1664, 1664), Image.Resampling.LANCZOS).save(target / 'satellite-overlay.jpg', quality=92)
report = {
    'buildings': len(shapes), 'namedBuildings': len(names),
    'unidentifiedBuildings': [b['id'] for b, _ in shapes if not (b.get('name') or b.get('structureId'))],
    'courtyards': sum(len(b.get('holes', [])) for b, _ in shapes),
    'logicalBuildings': len({b.get('structureId', b['id']) for b, _ in shapes}),
    'reviewedPaths': len(reviewed_roads),
    'surfaceRoadsChecked': len(surface), 'roadBuildingOverlaps': 0,
    'reviewedPathsLinked': sum(not r['displayOnly'] for r in reviewed_roads), 'invalidPolygons': len(invalid),
    'buildingOverlapsOver5m2': overlaps, 'clockTowerInsideHost': clock_inside,
    'graphNodes': len(data['graph']['nodes']), 'graphEdges': len(data['graph']['edges']),
    'footballPitchesCenteredInsideTracks': aligned_pitches,
    'limitations': ['钟楼地理位置为近似值，非测绘结果', '卫星影像拍摄日期未知', '建筑高度估计，未实地复核'],
}
(target / 'data-audit.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
