"""Reconcile cached sources; no network access or guessed global offsets.

Run from any directory: .venv/Scripts/python tools/repair_data.py
The original extracted dataset remains in tools/campus.json.
"""
import json
import math
from pathlib import Path

from typing import Any

from PIL import Image
import cv2
import numpy as np
from shapely.geometry import Point, Polygon
from shapely.ops import nearest_points, unary_union
from coordinates import amap_pixel_to_local
from road_network import build_road_network
from campus_alignment import align_boundary, align_library, campus_aligner, connect_paths
from aerial_review import apply_building_review, apply_path_review

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / 'tools'
OUT = ROOT / 'public' / 'data'


def polygons(geometry) -> list[Polygon]:
    if geometry.geom_type == 'Polygon':
        return [geometry]
    return [p for p in getattr(geometry, 'geoms', []) if p.geom_type == 'Polygon']


def ring(shape: Polygon) -> list[list[float]]:
    return [[round(x, 2), round(y, 2)] for x, y in shape.exterior.coords[:-1]]


def field_spec(poly: Polygon) -> dict[str, Any]:
    rectangle = poly.minimum_rotated_rectangle
    corners = list(rectangle.exterior.coords)[:4]
    sides = [(math.dist(corners[i], corners[(i + 1) % 4]), i) for i in range(4)]
    length, i = max(sides)
    a, b = corners[i], corners[(i + 1) % 4]
    return {
        'center': [round(rectangle.centroid.x, 2), round(rectangle.centroid.y, 2)],
        'length': round(length, 2), 'width': round(min(s[0] for s in sides), 2),
        'angle': math.atan2(b[1] - a[1], b[0] - a[0]),
    }


def repair(data: dict[str, Any]) -> dict[str, Any]:
    lat0, lon0 = data['meta']['originLatLon']
    mlon = 111320 * math.cos(math.radians(23.0655))
    def local(lat, lon):
        return (lon - lon0) * mlon, (lat - lat0) * 111320

    campus = unary_union([Polygon(p['outer']) for p in data['campusPolys']])
    old = [(b, Polygon(b['poly'])) for b in data['buildings']]
    # The old extractor used RETR_EXTERNAL: every enclosed courtyard became a
    # solid building. Recover interior contours from the original source mask.
    image = np.asarray(Image.open(TOOLS / 'gdufs_amap.png').convert('RGB')).astype(np.int16)
    mask = np.zeros(image.shape[:2], dtype=np.uint8)
    for color in [(236, 240, 221), (252, 249, 242), (238, 235, 211)]:
        mask[np.all(np.abs(image - color) <= 10, axis=2)] = 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    courtyards = []
    if hierarchy is not None:
        for contour, info in zip(contours, hierarchy[0]):
            if info[3] < 0 or cv2.contourArea(contour) < 250:
                continue
            points = cv2.approxPolyDP(contour, 1.5, True).reshape(-1, 2)
            hole = Polygon([amap_pixel_to_local(float(x), float(y), (lat0, lon0)) for x, y in points])
            if hole.is_valid and hole.area > 70:
                courtyards.append(hole)
    old = [(b, p.difference(unary_union([h for h in courtyards if p.contains(h.representative_point())]))) for b, p in old]
    canonical = []
    fixes = {'大学城校区图书馆': '图书馆', '大学城校区门诊部': '门诊部'}
    elements = json.loads((TOOLS / 'osm2' / 'building.json').read_text(encoding='utf-8'))['elements']
    for e in elements:
        tags = e.get('tags', {})
        if len(e.get('geometry', [])) < 4 or tags.get('building') == 'bridge':
            continue
        poly = Polygon([local(q['lat'], q['lon']) for q in e['geometry']])
        if not poly.is_valid or not campus.covers(poly.representative_point()):
            continue
        matches = [(poly.intersection(p).area / poly.area, b) for b, p in old]
        score, match = max(matches, key=lambda v: v[0])
        if not tags.get('name') and score < 0.5:
            continue
        name = fixes.get(tags.get('name'), tags.get('name'))
        b = {**match, 'id': f"osm-{e['id']}", 'name': name,
             'poly': ring(poly), 'center': [round(poly.centroid.x, 2), round(poly.centroid.y, 2)],
             'area': round(poly.area, 1), 'isLib': name == '图书馆',
             'source': {'provider': 'OpenStreetMap', 'element': f"way/{e['id']}", 'crs': 'WGS84'}}
        if (name or '').startswith('教学楼'):
            b.update(kind='teaching', height=20, floors=5)
        elif '栋' in (name or ''):
            b.update(kind='dorm', height=22, floors=7)
        if tags.get('building') == 'grandstand':
            b.update(kind='service', height=7, floors=2)
        b.pop('rect', None)
        canonical.append((b, poly))

    # Cut named OSM footprints out of merged raster contours. Never assign one
    # nearby name to several unrelated shapes; keep unmatched geometry unnamed.
    selected = unary_union([p for _, p in canonical])
    repaired = [b for b, _ in canonical]
    for b, poly in old:
        if b.get('isLib'):
            continue
        overlap = poly.intersection(selected).area / poly.area
        if overlap > 0.72:
            continue
        remainder = poly.difference(selected.buffer(2))
        for j, part in enumerate(polygons(remainder)):
            if part.area < 120 or part.area < poly.area * 0.08:
                continue
            part = part.simplify(0.6, preserve_topology=True)
            item = {**b, 'id': f"amap-{b['id']}-{j}", 'poly': ring(part),
                    'holes': [[[round(x, 2), round(y, 2)] for x, y in h.coords[:-1]] for h in part.interiors],
                    'area': round(part.area, 1),
                    'center': [round(part.centroid.x, 2), round(part.centroid.y, 2)],
                    'source': {'provider': 'Amap raster extraction', 'crs': 'GCJ02 converted to WGS84',
                               'accuracy': 'approximate'}}
            item.pop('name', None)
            item.pop('rect', None)
            if b['id'] in (113, 136, 156):
                item.update(kind='teaching', height=20, floors=5)
            repaired.append(item)
    data['buildings'] = repaired

    # Official evidence establishes the attachment to B-block's fifth-floor
    # roof, not a survey coordinate. Retain the courtyard-area estimate, snap
    # inside the connected teaching contour, and disclose its uncertainty.
    candidate = Point(96, -206)
    hosts = [(b, Polygon(b['poly'], b.get('holes', []))) for b in repaired if b['kind'] == 'teaching']
    host, shape = min(hosts, key=lambda entry: entry[1].distance(candidate))
    safe = shape.buffer(-4)
    if not safe.is_empty and not safe.covers(candidate):
        candidate = nearest_points(candidate, safe)[1]
    tower_pos = [round(candidate.x, 2), round(candidate.y, 2)]
    data['landmarks'] = {'clockTower': {
        'pos': tower_pos, 'baseHeight': host['height'], 'buildingId': host['id'],
        'height': 37, 'angle': 0,
        'accuracy': 'approximate', 'uncertaintyMeters': 20,
        'evidence': [
            {'title': '广外官网：钟楼实景（2022-12-22）', 'url': 'https://www.gdufs.edu.cn/info/1354/59036.htm'},
            {'title': '大学城教学楼B座五楼楼顶钟楼设备采购（2023-06-20）',
             'url': 'https://www.gdufs.edu.cn/info/1007/60227.htm'},
        ],
    }}
    pois = [p for p in data['pois'] if p['name'] not in ('足球场', '体育中心')]
    for p in pois:
        if p['name'] == '钟楼':
            p.update(pos=tower_pos, kind='landmark',
                     desc='教学楼 B 座五楼楼顶的连体钟楼，玻璃楼梯间与橙白立面，平顶方钟。建筑关系已由学校公告及照片确认；平面位置为约 20 米精度的估计。',
                     accuracy='approximate')
    # Avoid duplicate OSM/raster tennis surfaces and drawing a sports hall as grass.
    leisure = [l for l in data['leisure'] if l['kind'] != 'sports_hall' and
               not (l.get('fromAmap') and l['kind'] == 'pitch')]
    tracks = [l for l in leisure if l['kind'] == 'track']
    for track in tracks:
        track['field'] = field_spec(Polygon(track['poly']))
    basketball=[l for l in leisure if l.get('sport')=='basketball']
    for i,court in enumerate(basketball):
        court['court']=field_spec(Polygon(court['poly']))
        court['center']=court['court']['center']
        court['courtId']=f'basketball-{i}'
    data['courtGroups']=[]
    for key,name,selected in [('south','假草场旁篮球场',[c for c in basketball if c['center'][1]<0]),
                              ('pool','泳池侧篮球场',[c for c in basketball if c['center'][1]>0])]:
        if not selected: continue
        outline=unary_union([Polygon(c['poly']).buffer(1.9,join_style=2) for c in selected])
        for part in polygons(outline):
            data['courtGroups'].append({'id':key,'name':name,'poly':ring(part.simplify(0.15)),
                'source':'OSM court outlines; perimeter and fence height approximate'})
        if key=='pool':
            pois.append({'name':name,'kind':'sports','pos':[round(sum(c['center'][a] for c in selected)/len(selected),2) for a in (0,1)],
                         'aliases':['游泳池旁篮球场'],'desc':'游泳池旁的室外篮球场组。场地布局参考缓存轮廓；篮架、划线和围网尺寸为近似。',
                         'nameSource':'https://tyb.gdufs.edu.cn/info/1032/2698.htm'})
    for l in leisure:
        if l.get('sport') != 'soccer':
            continue
        poly = Polygon(l['poly'])
        name = '假草场' if poly.centroid.x < 0 else '真草场'
        track = min(tracks, key=lambda t: Polygon(t['poly']).distance(poly.centroid))
        spec = field_spec(poly)
        spec.update(center=track['field']['center'], angle=track['field']['angle'])
        c, angle = spec['center'], spec['angle']
        def corners(length, width):
            return [[round(c[0] + x * math.cos(angle) - y * math.sin(angle), 2),
                     round(c[1] + x * math.sin(angle) + y * math.cos(angle), 2)]
                    for x, y in [(-length / 2, -width / 2), (length / 2, -width / 2),
                                 (length / 2, width / 2), (-length / 2, width / 2)]]
        # Cached OSM pitches and raster tracks disagree by about 10 m. Use one
        # frame for the complete stadium; keep six lanes clear on every side.
        usable = Polygon(track['poly']).buffer(-7)
        length, width = spec['length'], spec['width']
        for _ in range(100):
            aligned = corners(length, width)
            if usable.covers(Polygon(aligned)):
                break
            length *= 0.99
            width *= 0.99
        else:
            raise ValueError(f'Cannot fit {name} inside its running track')
        spec.update(length=round(length, 2), width=round(width, 2))
        l.update(name=name, sourcePoly=l['poly'], poly=aligned, center=c,
                 field=spec, alignment='running-track-center-and-axis', accuracy='approximate')
        poi = next(p for p in pois if p['name'] == name)
        poi['pos'] = l['field']['center']
        poi['desc'] = '足球场与田径跑道组合。草坪、划线与球门按对应跑道中心和方向对齐，尺寸由缓存轮廓拟合，未经实地测量。'
    for name, selected_areas in [
        ('篮球场', [l for l in leisure if l.get('sport') == 'basketball' and l['center'][1] < 0]),
        ('游泳池', [l for l in leisure if l['kind'] == 'swimming_pool']),
    ]:
        if selected_areas:
            next(p for p in pois if p['name'] == name)['pos'] = [round(sum(l['center'][axis] for l in selected_areas) / len(selected_areas), 2) for axis in (0, 1)]
    data['leisure'] = leisure
    data['pois'] = pois
    source_roads = json.loads((TOOLS / 'osm2/highway.json').read_text(encoding='utf-8'))['elements']
    align_boundary(data)
    campus = unary_union([Polygon(p['outer']) for p in data['campusPolys']])
    data['roads'], data['graph'] = build_road_network(source_roads, campus.buffer(80), local, campus_aligner(source_roads))

    # Reference raster bounds are derived from the actual cached tile grid.
    z, tile, radius = 18, 256, 6
    n = 2 ** z
    tile_x = int((113.3927 + 180) / 360 * n)
    r = math.radians(23.0655)
    tile_y = int((1 - math.asinh(math.tan(r)) / math.pi) / 2 * n)
    def pixel_to_local(px, py):
        lon = (px + (tile_x - radius) * tile) / (tile * n) * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (py + (tile_y - radius) * tile) / (tile * n)))))
        return local(lat, lon)
    left, top = pixel_to_local(0, 0)
    right, bottom = pixel_to_local(3328, 3328)
    data['meta']['referenceRaster'] = {
        'url': './data/reference.jpg', 'bounds': [left, bottom, right, top],
        'source': 'Esri World Imagery', 'crs': 'WGS84 / Web Mercator tiles',
        'note': '历史缓存影像；获取日期和拍摄日期未记录，不能证明当前现状。',
    }
    bounds = data['meta']['referenceRaster']['bounds']
    apply_building_review(data, bounds)
    align_library(data)
    apply_path_review(data, bounds, campus)
    connect_paths(data)
    data['meta'].update(schemaVersion=4, repairedAt='2026-12-13',
        coordinateSystem='WGS84 local tangent approximation',
        source='OSM 命名建筑/道路/边界 + 高德提取补充轮廓（已转换坐标）+ 校园导览与考试中心地图 + 广外官网及校园实拍。高度为估计，未进行实地测绘。')
    return data


def main() -> None:
    data = json.loads((TOOLS / 'campus.json').read_text(encoding='utf-8'))
    data = repair(data)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'campus.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    Image.open(TOOLS / 'gdufs_sat.png').convert('RGB').resize((2304, 2304), Image.Resampling.LANCZOS).save(OUT / 'reference.jpg', quality=90)
    print(f"Reconciled: {len(data['buildings'])} buildings; {sum(len(b.get('holes', [])) for b in data['buildings'])} courtyards; {len(data['leisure'])} sports areas; {len(data['graph']['nodes'])} road nodes")


if __name__ == '__main__':
    main()
