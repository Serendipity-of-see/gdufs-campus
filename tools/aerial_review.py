"""Hand-checked edits in the native 3328 px satellite raster's coordinate frame."""
import math

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

A_ID = 'osm-1410412694'
# The two displaced outlines duplicate one roof. Trace the roof itself, leaving
# the north-west connector on its own footprint until its ownership is known.
A_ROOF = [(1457, 1586), (1594, 1586), (1616, 1595), (1617, 1606),
          (1602, 1614), (1457, 1614)]
A_ENTRY = (1544, 1629)
# Same physical structure, or a clearly attached wing in the overhead image.
# Keep its own height and outline but resolve picking to the named building.
PART_OWNERS = {
    'amap-94-0': 'osm-1389970391', 'amap-94-1': 'osm-1389970391',
    'amap-106-0': 'osm-651642991', 'amap-190-0': 'osm-307437431',
    'amap-190-4': 'osm-307437431', 'amap-192-0': 'osm-313039046',
    'osm-1389756836': 'amap-32-0',
}
# Confirmed against the student-services campus diagram and registered to
# the same footprints using the library, lake bridges and campus streets.
GUIDE = 'https://www.sohu.com/a/412630400_688938'
EXAM_MAP = 'https://gwkszx.gdufs.edu.cn/jtzy/jtzn.htm'
CAREER_MAP = 'https://career.gdufs.edu.cn/web/Index/notice-detail?id=2165'
LAKE_PHOTO = 'https://xwxy.gdufs.edu.cn/info/1734/9987.htm'
# Roof outlines rectified from satellite, checked against the 2026 campus plan.
# The numbered OSM footprints were consistently displaced south in this row.
DORM_ROOFS = {
    'osm-312536955': ([(1014, 2336), (1118, 2336), (1118, 2419), (1001, 2419), (1001, 2392), (1018, 2392), (1018, 2358), (1014, 2358)], [(1036, 2359), (1096, 2359), (1096, 2394), (1036, 2394)]),
    'osm-312536956': ([(954, 2451), (1087, 2451), (1087, 2481), (1073, 2481), (1073, 2528), (985, 2528), (985, 2562), (1048, 2562), (1048, 2590), (921, 2590), (921, 2563), (956, 2563), (956, 2530), (941, 2530), (941, 2503), (960, 2503), (960, 2481), (954, 2481)], [(994, 2478), (1047, 2478), (1047, 2506), (994, 2506)]),
    'osm-312536950': ([(1176, 2455), (1303, 2455), (1303, 2483), (1287, 2483), (1287, 2517), (1302, 2517), (1302, 2539), (1164, 2539), (1164, 2512), (1190, 2512), (1190, 2482), (1176, 2482)], [(1213, 2482), (1261, 2482), (1261, 2509), (1213, 2509)]),
    'osm-312536952': ([(1080, 2576), (1223, 2576), (1223, 2603), (1206, 2603), (1206, 2637), (1220, 2637), (1220, 2662), (1072, 2662), (1072, 2636), (1105, 2636), (1105, 2602), (1080, 2602)], [(1127, 2603), (1177, 2603), (1177, 2634), (1127, 2634)]),
}
# Interior openings estimated from the historical imagery, relative to each
# mapped cross-wing. Roof parallax makes a direct ground-level pixel cut unsafe.
# Values are the inset of each flank and of each long bar, in metres.
DORM_COURTS = {
    **{f'osm-{n}': (11.7, 1.7) for n in (313039013, 313039024, 313039020, 313039014)},
    **{f'osm-{n}': (10.4, 1.9) for n in (313039019, 313039023)},
    **{f'osm-{n}': (11.3, 2.4) for n in (312536951, 312536954, 312536953)},
}


def add_residence_court(b, flank, bar):
    if len(b['poly']) != 12 or b.get('holes'):
        raise ValueError(f"Recheck residence footprint: {b['id']}")
    # The four re-entrant corners bound the central part of each H-shaped plan.
    sw, se, ne, nw = (b['poly'][i] for i in (10, 3, 4, 9))

    def inset(a, z, distance):
        t = distance / math.dist(a, z)
        return [x + t * (y - x) for x, y in zip(a, z)]

    left = inset(sw, se, flank), inset(nw, ne, flank)
    right = inset(se, sw, flank), inset(ne, nw, flank)
    hole = [[round(v, 2) for v in inset(a, z, bar)]
            for a, z in (left, left[::-1], right[::-1], right)]
    shape = Polygon(b['poly'], [hole])
    if not shape.is_valid or not 300 < Polygon(hole).area < 550:
        raise ValueError(f"Unexpected courtyard dimensions: {b['id']}")
    # Keep the original label and route anchor stable.
    b.update(holes=[hole], area=round(shape.area, 1),
             source={**b['source'], 'courtyardReview': 'Esri historical image, estimated within existing footprint'})


# Four staff residences share one courtyard cluster on the campus plan.
# Keep the original numbered identities; the fourth footprint has no verified number.
STAFF_ROOFS = {
    'osm-313039037': ([(1314, 2064), (1415, 2064), (1415, 2081), (1314, 2081)], '师苑1栋'),
    'osm-313039033': ([(1451, 2034), (1531, 2034), (1542, 2043), (1542, 2061), (1451, 2061)], '师苑2栋'),
    'osm-313039056': ([(1457, 2111), (1502, 2111), (1502, 2104), (1566, 2104), (1576, 2112), (1576, 2131), (1457, 2131)], '师苑3栋'),
    'osm-313039038': ([(1317, 2129), (1429, 2129), (1429, 2148), (1317, 2148)], '师苑（教工公寓）'),
}
EXTRACTOR_FRAGMENTS = {'amap-264-0', 'amap-288-0', 'amap-308-2', 'amap-310-0'}
# Registered against the exam center's named teaching blocks and the native raster.
TEACHING_ROOFS = {
    'amap-156-0': ([(1172,1245),(1196,1245),(1196,1239),(1243,1239),(1250,1252),
                    (1313,1252),(1327,1261),(1327,1279),(1315,1280),(1315,1336),
                    (1308,1343),(1185,1343),(1174,1336),(1174,1317),(1180,1304),
                    (1176,1292),(1176,1279),(1172,1279)],
                   [[(1219,1283),(1288,1283),(1288,1316),(1208,1316),(1219,1309)]],
                   [(1174, 1246, 1189, 1276), (1176, 1318, 1190, 1339)]),
    'osm-1410412691': ([(1247,1385),(1260,1385),(1260,1379),(1295,1379),(1295,1384),
                       (1389,1384),(1461,1429),(1461,1438),(1390,1440),(1390,1410),
                       (1352,1410),(1326,1420),(1252,1420),(1247,1414)], [],
                      [(1261, 1381, 1275, 1412)]),
}
OFFICIAL_ALIASES = {
    'osm-313039048': ['一饭', '文采园食堂'], 'osm-313039061': ['二饭', '博雅园食堂'],
    'osm-313039057': ['三饭', '风采园食堂'],
    'osm-307250997': ['凤鸣会堂'], 'osm-1389970391': ['德馨楼'], 'osm-651642991': ['B8学术报告厅', 'B8报告厅', '学术报告厅'],
    'osm-307437432': ['行政楼', '校行政办公楼'], 'osm-307437431': ['院系楼'], 'osm-313039046': ['校区医院'],
    'amap-113-0': ['崇实楼'],
    'osm-1410412694': ['博学楼A座', '教学楼A座'], 'amap-156-2': ['博学楼B座', '教学楼B座'],
    'osm-1410412691': ['博学楼C座', '教学楼C座'], 'amap-156-0': ['博学楼D座', '教学楼D座'],
}
REVIEWED_NAMES = {
    'osm-313039031': ('友苑', 'dorm', CAREER_MAP),
    'amap-32-0': ('真草场西看台', 'sports', GUIDE),
    'amap-156-0': ('教学楼D栋', 'teaching', GUIDE),
    'amap-156-2': ('教学楼B栋', 'teaching', GUIDE),
    'amap-136-0': ('教学楼E/F/G组团', 'teaching', EXAM_MAP),
    'amap-113-0': ('实验楼', 'teaching', EXAM_MAP),
    'amap-235-0': ('学术交流中心', 'office', GUIDE),
    'osm-313039010': ('学生活动中心', 'service', GUIDE),
    'osm-651642991': ('语心报告厅', 'hall', CAREER_MAP),
    'osm-313039048': ('文采园（第一食堂）', 'service', GUIDE),
    'osm-313039061': ('博雅园（第二食堂）', 'service', GUIDE),
    'osm-313039057': ('风采园（第三食堂）', 'service', GUIDE),
}
# Ground routes visible in the raster. Explicit junctions only: no joining
# arbitrary line crossings or treating the tree-covered section as a shortcut.
# The first and/or last point may attach to a named, same-level OSM way.
PATHS = [
    ('stadium-south-apron', 3.2, [(1397, 564), (1388, 575), (1366, 588), (1350, 601)], None, None),
    ('stadium-south-shore', 3.0, [(1362, 603), (1405, 606), (1460, 614), (1510, 618), (1577, 620), (1618, 618)], None, None),
    ('east-sports-road', 6.0, [(1702, 793), (1674, 805), (1655, 807),
                               (1643, 782), (1639, 756), (1633, 735)], None, None),
    ('court-north-walk', 2.7, [(1038, 447), (1088, 483), (1132, 510), (1181, 552), (1220, 586)], None, None),
    ('library-south-walk', 3.4, [(1147, 1224), (1190, 1221), (1229, 1213), (1296, 1213), (1337, 1219), (1356, 1224)], None, 1410302050),
    ('west-sports-road', 6.0, [(1147, 1224), (1138, 1220), (1131, 1170), (1126, 1110),
                               (1130, 1054), (1142, 1004), (1150, 955), (1162, 901),
                               (1185, 802), (1203, 765), (1215, 733), (1229, 687),
                               (1247, 658), (1268, 633)], 'library-south-walk', None),
    ('a-gate-west-road', 6.0, [(1455, 1697), (1475, 1670), (1450, 1650),
                              (1400, 1600), (1330, 1545), (1250, 1480),
                              (1190, 1420), (1160, 1375), (1136, 1320),
                              (1131, 1260), (1147, 1224)], None, 'library-south-walk'),
    ('teaching-cross-court', 3.5, [(1313, 1354), (1341, 1356), (1380, 1357), (1413, 1358), (1447, 1365)], None, None),
    ('a-entry-plaza', 5.0, [(1544,1624),(1544,1646),(1543,1663)], None, None),
    ('a-courtyard-walk', 2.8, [(1543, 1581), (1545, 1558), (1547, 1534), (1548, 1503), (1548, 1471)], None, None),
    ('north-residence-footway', 2.8, [(1289, 2080), (1294, 2137), (1298, 2192), (1294, 2248)], None, None),
    # Confirmed in the high-angle campus photo; trace from the satellite raster.
    ('lake-east-promenade', 5.0, [(1571, 1035), (1597, 1076), (1628, 1127), (1673, 1176),
                                 (1729, 1248), (1775, 1307), (1815, 1359), (1852, 1407), (1885, 1455)], None, None),
]


def project(bounds, points):
    left, bottom, right, top = bounds
    return [(left + x / 3328 * (right - left), top - y / 3328 * (top - bottom)) for x, y in points]


def apply_building_review(data, bounds):
    buildings = data['buildings']
    a = next(b for b in buildings if b['id'] == A_ID)
    outline = Polygon(project(bounds, A_ROOF))
    a.update(poly=[[round(x, 2), round(y, 2)] for x, y in outline.exterior.coords[:-1]],
             center=[round(outline.centroid.x, 2), round(outline.centroid.y, 2)],
             area=round(outline.area, 1), entry=[round(v, 2) for v in project(bounds, [A_ENTRY])[0]],
             source={**a['source'], 'footprintReview': 'Esri cached imagery: one continuous roof'})
    # The portal is open all the way to the courtyard below the top storey.
    opening = Polygon(project(bounds, [(1518, 1585), (1570, 1585), (1570, 1618), (1518, 1618)]))
    wings = outline.difference(opening)
    if wings.geom_type != 'MultiPolygon' or len(wings.geoms) != 2:
        raise ValueError('A portal must separate both upper wings')
    # Both wings stand on open pilotis. Only the glazed staircase and the
    # recessed service hall enclose rooms at grade. Dimensions are estimates.
    x0, south = a['entry'][0], min(y for _, y in a['poly'])
    def rectangle(left, front, right, back):
        return [[round(x0+x, 2), round(south+y, 2)] for x, y in
                [(left, front), (right, front), (right, back), (left, back)]]

    a['upperWings'] = [[[round(x, 2), round(y, 2)] for x, y in part.exterior.coords[:-1]]
                       for part in wings.geoms]
    a['passageHeight'] = 3.96
    a['groundPolys'] = [rectangle(14.3, 0, 20.7, 5.2), rectangle(14.45, 9.7, 20.25, 15.2)]
    # Paired front and rear portal piers support the continuous roof.
    a['groundColumns'] = [rectangle(dx-.57, depth, dx+.57, depth+1.3)
                          for depth in (.05, 13.85) for dx in (-5, 5)]
    a['portalPierCount'] = len(a['groundColumns'])
    for dx in (-47.3, -40.8, -34.3, -27.8, -21.3, -14.8, 21.15, 26.3, 31.35):
        for depth in (.48, 14.65):
            pier = rectangle(dx-.38, depth-.38, dx+.38, depth+.38)
            if outline.covers(Polygon(pier)):
                a['groundColumns'].append(pier)
    a['groundColumns'].append(rectangle(36.3, 6.9, 37.2, 7.8))
    # Student guide places the service hall immediately inside the A building approach.
    student_hall = next(p for p in data['pois'] if p['name'] == '学生服务中心')
    student_hall.update(name='学生服务大厅', aliases=['学生服务中心'], structureId=A_ID,
                        pos=[round(x0+17.35, 2), round(south+9.7, 2)],
                        nav=a['entry'], nameSource='https://fsas.gdufs.edu.cn/info/1083/1764.htm', labelHeight=4,
                        desc='博学楼 A 座一楼的学生服务大厅。地图标出所在建筑，路线终点为附近校道。')
    # Paved approach visible in the cached overhead image. Its elevation and
    # connection to the sunken plaza are not represented by the ground mesh.
    a['forecourt'] = [[round(x, 2), round(y, 2)] for x, y in project(bounds,
        [(1525, 1618), (1555, 1618), (1555, 1661), (1573, 1661),
         (1573, 1663), (1512, 1663), (1512, 1661), (1525, 1661)])]
    next(p for p in data['pois'] if p['name'] == 'A座门')['nav'] = [round(v, 2) for v in project(bounds, [(1455, 1697)])[0]]
    # Photo shows a four-storey opening with corridor edges set back from the columns.
    a['arcadeHeight'] = 15.65
    a['arcadeSpan'] = [round(x, 2) for x, _ in project(bounds, [(1518, 1614), (1570, 1614)])]
    data['buildings'] = [b for b in buildings if b['id'] != 'amap-156-3' and b['id'] not in EXTRACTOR_FRAGMENTS]
    by_id = {b['id']: b for b in data['buildings']}
    connector = by_id['amap-156-2']
    previous = Polygon(connector['poly'], connector.get('holes', []))
    remaining = previous.difference(outline)
    if remaining.geom_type != 'Polygon' or remaining.area < previous.area * 0.95:
        raise ValueError('A building re-trace overlaps unrelated teaching wings')
    connector.update(poly=[[round(x, 2), round(y, 2)] for x, y in remaining.exterior.coords[:-1]],
                     holes=[[[round(x, 2), round(y, 2)] for x, y in hole.coords[:-1]] for hole in remaining.interiors],
                     center=[round(remaining.centroid.x, 2), round(remaining.centroid.y, 2)], area=round(remaining.area, 1))
    connector['exteriorView'] = {'pos': [101, -211], 'angle': 0.91, 'distance': 95}
    for identifier, (name, kind, url) in REVIEWED_NAMES.items():
        by_id[identifier].update(name=name, kind=kind, nameSource=url)
    # Trace the visible high roof and the lower attached strip in one frame.
    hall = by_id['osm-651642991']
    hall_roof = [(1586, 979), (1652, 922), (1679, 952), (1604, 1008)]
    for identifier, outer in [(hall['id'], hall_roof), ('amap-106-0', [
            hall_roof[3], hall_roof[2], (1687, 947), (1697, 950), (1692, 959),
            (1680, 969), (1678, 978), (1611, 1020), (1602, 1016)])]:
        b = by_id[identifier]
        ring = [[round(x, 2), round(y, 2)] for x, y in project(bounds, outer)]
        shape = Polygon(ring)
        b.update(poly=ring, center=[round(shape.centroid.x, 2), round(shape.centroid.y, 2)],
                 area=round(shape.area, 1), source={**b['source'], 'footprintReview': 'Esri historical imagery'})
    by_id['amap-106-0'].update(height=4.4, floors=1)
    hall['roofBays'] = [
        [[round(x, 2), round(y, 2)] for x, y in project(bounds, patch)]
        for patch in [[(1639, 935), (1652, 924), (1670, 947), (1657, 958)],
                      [(1588, 980), (1599, 971), (1615, 992), (1603, 1003)]]
    ]
    hall['exteriorView'] = {'pos': hall['center'], 'angle': -2.4, 'distance': 86}
    for identifier, (outer, courtyards, rooftop_frames) in TEACHING_ROOFS.items():
        b = by_id[identifier]
        shape = Polygon(project(bounds, outer), [project(bounds, ring) for ring in courtyards])
        if identifier == 'osm-1410412691':
            # The roof meets B at the elbow; keep B and the clock tower intact.
            clipped = shape.difference(remaining)
            if clipped.geom_type == 'MultiPolygon':
                clipped = max(clipped.geoms, key=lambda patch: patch.area)
            if clipped.geom_type != 'Polygon' or clipped.area < shape.area * 0.9:
                raise ValueError('The C/B roof junction no longer agrees with the registered trace')
            shape = clipped
        b.update(poly=[[round(x, 2), round(y, 2)] for x, y in shape.exterior.coords[:-1]],
                 holes=[[[round(x, 2), round(y, 2)] for x, y in ring.coords[:-1]] for ring in shape.interiors],
                 center=[round(shape.centroid.x, 2), round(shape.centroid.y, 2)], area=round(shape.area, 1),
                 nameSource=EXAM_MAP,
                 source={**b['source'], 'footprintReview': f'Esri cache; {EXAM_MAP}'})
        b['roofFrames'] = []
        for x1, y1, x2, y2 in rooftop_frames:
            a0, a1 = project(bounds, [(x1, y1), (x2, y2)])
            b['roofFrames'].append([round(v, 2) for v in (*a0, *a1)])
        b['exteriorView'] = {'pos': b['center'], 'angle': 1.68 if courtyards else 0.88, 'distance': 151}
    # Separate the lower covered link from the full-height teaching volumes.
    link = [(1291,1343),(1310,1343),(1310,1384),(1295,1384),(1295,1379),(1291,1379)]
    link_poly = [[round(x, 2), round(y, 2)] for x, y in project(bounds, link)]
    link_shape = Polygon(link_poly)
    columns = [[[round(v, 2) for v in point] for point in project(bounds,
                [(x-0.75,y-0.75),(x+0.75,y-0.75),(x+0.75,y+0.75),(x-0.75,y+0.75)])]
               for x in (1293, 1308) for y in (1348, 1361, 1375)]
    data['buildings'].append({'id': 'reviewed-cd-link', 'poly': link_poly, 'kind': 'teaching',
        'height': 8.2, 'floors': 2, 'area': round(link_shape.area, 1),
        'center': [round(link_shape.centroid.x, 2), round(link_shape.centroid.y, 2)],
        'structureId': 'amap-156-0', 'groundOpen': True, 'groundColumns': columns,
        'source': {'footprintReview': f'Esri cache; {EXAM_MAP}'}})
    for identifier, (outer, courtyard) in DORM_ROOFS.items():
        b = by_id[identifier]
        shape = Polygon(project(bounds, outer), [project(bounds, courtyard)])
        b.update(poly=[[round(x, 2), round(y, 2)] for x, y in shape.exterior.coords[:-1]],
                 holes=[[[round(x, 2), round(y, 2)] for x, y in h.coords[:-1]] for h in shape.interiors],
                 center=[round(shape.centroid.x, 2), round(shape.centroid.y, 2)], area=round(shape.area, 1),
                 source={**b['source'], 'footprintReview': 'Esri historical imagery + 2026 campus diagram'})
    for identifier, insets in DORM_COURTS.items():
        add_residence_court(by_id[identifier], *insets)
    for identifier, (outer, name) in STAFF_ROOFS.items():
        b = by_id[identifier]
        shape = Polygon(project(bounds, outer))
        b.update(poly=[[round(x, 2), round(y, 2)] for x, y in shape.exterior.coords[:-1]],
                 name=name, nameSource=CAREER_MAP, kind='dorm',
                 center=[round(shape.centroid.x, 2), round(shape.centroid.y, 2)], area=round(shape.area, 1),
                 source={**b['source'], 'footprintReview': 'Esri historical imagery + 2026 campus diagram'})
    for b in by_id.values():
        aliases = OFFICIAL_ALIASES.get(b['id'], [])
        if b['kind'] == 'dorm' and b.get('name') in {f'{n}栋' for n in range(7, 14)}:
            aliases = ['南苑' + b['name'], '学生公寓南苑' + b['name']]
        if aliases:
            b.update(aliases=aliases, aliasSource=CAREER_MAP)
    exchange = by_id['amap-235-0']
    envelope = Polygon(exchange['poly'], exchange.get('holes', [])).buffer(-0.35)
    # Separate dark roof wings seen in the aerial image. Constrain their
    # extents to the reconciled footprint and preserve the atria.
    exchange['roofWings'] = []
    for x1, y1, x2, y2, rise in [(1859, 1891, 1947, 1936, 2.5), (1779, 1940, 1843, 1957, 1.4),
                                    (1855, 1986, 1912, 2002, 1.5), (1780, 2018, 1853, 2040, 2.1)]:
        patch = Polygon(project(bounds, [(x1, y1), (x2, y1), (x2, y2), (x1, y2)])).intersection(envelope)
        for part in ([patch] if patch.geom_type == 'Polygon' else getattr(patch, 'geoms', [])):
            if part.geom_type == 'Polygon' and part.area > 25:
                exchange['roofWings'].append({'poly': [[round(x, 2), round(y, 2)] for x, y in part.exterior.coords[:-1]],
                    'holes': [[[round(x, 2), round(y, 2)] for x, y in hole.coords[:-1]] for hole in part.interiors], 'rise': rise})
    exchange.update(height=13, floors=3)
    # The labelled front photos show three administrative storeys and four
    # faculty-office storeys, rather than the extractor's shared six-storey default.
    office_specs = {
        'osm-307437432': (13.5, 3, [(1779,1668,1907,1706,1.65),
            (1799,1741,1913,1784,1.65), (1799,1705,1830,1741,1.2),
            (1897,1658,1938,1798,1.8)], (1955,1713), 1.57, 85),
        'osm-307437431': (16, 4, [(1992,1493,2116,1522,1.6),
            (2023,1549,2168,1579,1.6), (2014,1612,2114,1636,1.4),
            (1991,1493,2024,1635,1.65)], (1985,1579), -1.57, 85),
    }
    for identifier, (height, floors, patches, front_pixel, angle, distance) in office_specs.items():
        office = by_id[identifier]
        office.update(height=height, floors=floors,
            exteriorView={'pos': [round(v,2) for v in project(bounds,[front_pixel])[0]],
                          'angle': angle, 'distance': distance, 'targetHeight': 6.5, 'polar': 1.0})
        shape = Polygon(office['poly'], office.get('holes',[]))
        office['roofWings'] = []
        for x1,y1,x2,y2,rise in patches:
            clipped = shape.intersection(Polygon(project(bounds,[(x1,y1),(x2,y1),(x2,y2),(x1,y2)])))
            for patch in ([clipped] if clipped.geom_type=='Polygon' else getattr(clipped,'geoms',[])):
                if patch.geom_type=='Polygon' and patch.area>15:
                    office['roofWings'].append({'poly':[[round(x,2),round(y,2)] for x,y in patch.exterior.coords[:-1]],
                        'rise':rise, 'axis':'east' if x2-x1>y2-y1 else 'north'})
        office['source']['facadePhoto'] = ( 'https://www.gdufs.edu.cn/info/1354/59039.htm'
            if floors==3 else 'https://gwpx.gdufs.edu.cn/images/14/nxbgl.jpg')
        if floors == 3:
            # Reuse the porch's exact four mapped vertices; a rectangular cut
            # across the slightly skewed wall would leave a detached sliver.
            porch = Polygon(office['poly'][2:6])
            body = Polygon(office['poly'][:3]+office['poly'][5:])
            office['officeBodyPoly'] = [[round(x,2),round(y,2)] for x,y in body.exterior.coords[:-1]]
            office['entryUpperPoly'] = [[round(x,2),round(y,2)] for x,y in porch.exterior.coords[:-1]]
        else:
            ring=office['poly']
            edges=[(ring[i],ring[(i+1)%len(ring)]) for i in range(len(ring))]
            a,z=min((e for e in edges if math.dist(*e)>40),key=lambda e:(e[0][0]+e[1][0])/2)
            upper=shape.difference(LineString([a,z]).buffer(1.8,cap_style=2))
            office['upperPoly']=[[round(x,2),round(y,2)] for x,y in upper.exterior.coords[:-1]]
    for identifier in ('amap-190-0','amap-190-4'):
        by_id[identifier].update(height=16,floors=4)
    porch_wing=by_id['amap-190-0']
    porch_wing['porticoPoly']=porch_wing['poly'][-4:]
    porch_wing['officeBodyPoly']=porch_wing['poly'][:19]+porch_wing['poly'][21:]
    # The extractor's narrow western strip lies in front of the mapped main
    # wall. Remove its upper wall too, or it masks the photographed gallery.
    strip=Polygon(porch_wing['officeBodyPoly'])
    upper=strip.difference(Polygon([(397,-279),(404,-279),(404,-208),(397,-208)]))
    porch_wing['upperPolys']=[[[round(x,2),round(y,2)] for x,y in part.exterior.coords[:-1]]
        for part in ([upper] if upper.geom_type=='Polygon' else upper.geoms) if part.area>0.1]
    for identifier,pixels in [
        ('osm-307437432',[(1952,1695),(2002,1695),(2002,1747),(1952,1747)]),
        ('osm-307437431',[(1935,1552),(1980,1552),(1980,1613),(1935,1613)]),
    ]:
        by_id[identifier]['forecourt']=[[round(v,2) for v in p] for p in project(bounds,pixels)]
    for identifier in ('osm-313039048', 'osm-313039061'):
        by_id[identifier].update(height=10, floors=2)
    # The front faces the campus street east of the hall. Its recessed bays
    # share the same column and wall positions for rendering and collision.
    dining = by_id['osm-313039057']
    roof = [(1031, 2618), (1010, 2687), (937, 2660), (918, 2651),
            (912, 2644), (912, 2634), (918, 2603), (943, 2618)]
    ring = [[round(x, 2), round(y, 2)] for x, y in project(bounds, roof)]
    shape = Polygon(ring)
    a, z = ring[:2]
    width = math.dist(a, z)
    dx, dy = (z[0]-a[0])/width, (z[1]-a[1])/width

    def front_point(s, depth):
        return [round(a[0] + dx*s + dy*depth, 2), round(a[1] + dy*s - dx*depth, 2)]

    front_start, front_end = 2.7, width - 3.1
    ground = [a, front_point(front_start, 0), front_point(front_start, 3.2),
              front_point(front_end, 3.2), front_point(front_end, 0), *ring[1:]]
    columns = [[front_point(s-0.31, 0.32), front_point(s+0.31, 0.32),
                front_point(s+0.31, 0.94), front_point(s-0.31, 0.94)]
               for s in (width * 0.22, width * 0.44, width * 0.66, width * 0.84)]
    dining.update(poly=ring, center=[round(shape.centroid.x, 2), round(shape.centroid.y, 2)],
                  area=round(shape.area, 1), height=13, floors=3, groundPoly=ground,
                  groundColumns=columns, arcadeHeight=8.2,
                  forecourt=[front_point(2, 3.2), front_point(width-2, 3.2),
                             front_point(width-2, -6.4), front_point(2, -5.2)], source={**dining['source'],
                      'footprintReview': 'Esri historical imagery',
                      'facadePhoto': 'https://www.sohu.com/a/168943437_683738'})
    center = by_id['osm-313039010']
    center.update(height=17, floors=4,
                  aliases=['学活', '学生社区发展中心', '一站式学生社区发展中心'],
                  aliasSource='https://news.gdufs.edu.cn/info/1002/99562.htm',
                  exteriorView={'pos': [-74.01, -623.05], 'angle': -0.61, 'distance': 47})
    # The campus guide locates Youkang on the first floor of the student
    # activity centre. Use the nearest footprint boundary to the old marker
    # as an approximate facade point, not as a surveyed entrance.
    market = next(p for p in data['pois'] if p['name'] == '又康超市')
    center_shape = Polygon(center['poly'], center.get('holes', []))
    boundary = center_shape.exterior
    near = boundary.interpolate(boundary.project(Point(market['pos'])))
    inner = center_shape.representative_point()
    marker = LineString([near, inner]).interpolate(0.8)
    market.update(pos=[round(marker.x, 2), round(marker.y, 2)],
                  structureId=center['id'], nav=center['center'],
                  desc='位于学生活动中心一楼。标记为建筑附近参考位置，实际入口待核对。',
                  nameSource=CAREER_MAP, labelHeight=8,
                  exteriorView=center['exteriorView'])
    # E/F/G are distinct destinations in the guide but share one connected
    # lakeside footprint. The markers describe wings, not surveyed doors.
    for letter, pixel in [('E', (1474, 1270)), ('F', (1551, 1403)), ('G', (1663, 1542))]:
        data['pois'].append({'name': f'教学楼{letter}座', 'kind': 'teaching',
                             'pos': [round(v, 2) for v in project(bounds, [pixel])[0]],
                             'desc': '语心湖西侧教学组团的分翼。标注为该翼参考位置，路线终点为附近校道。',
                             'nameSource': EXAM_MAP, 'aliases': [f'博学楼{letter}座', f'教学楼{letter}栋'], 'labelHeight': 23, 'structureId': 'amap-136-0'})
    # The exam guide locates the staff activity centre in the same footprint's west wing.
    hall = by_id['osm-307250997']
    hall.update(exteriorView={'pos': [round(v, 2) for v in project(bounds, [(1386, 895)])[0]],
                              'angle': 0.75, 'distance': 103},
                nameSource=CAREER_MAP)
    staff = next(p for p in data['pois'] if p['name'] == '教工活动中心')
    staff.update(pos=[round(v, 2) for v in project(bounds, [(1304, 914)])[0]],
                 kind='service', structureId=hall['id'], nameSource=EXAM_MAP, labelHeight=11,
                 desc='凤鸣会堂（大会堂）西南翼，与主会堂共用建筑轮廓，是考试中心导览标注的口试场地。',
                 exteriorView={'pos': [round(v, 2) for v in project(bounds, [(1322, 930)])[0]],
                               'angle': 0.89, 'distance': 75})
    # The procurement notice associates the octagonal meeting hall with the
    # administrative building. The marked roof is a provisional location.
    octagon_pos = [round(v, 2) for v in project(bounds, [(1863, 1622)])[0]]
    data['pois'].append({
        'name': '八角楼', 'aliases': ['八角楼会议室', '八角楼会议厅'],
        'kind': 'hall', 'pos': octagon_pos, 'structureId': 'osm-307437432',
        'nameSource': 'https://www.gdufs.edu.cn/info/1007/46806.htm',
        'labelHeight': 24, 'viewOnly': True,
        'desc': '校办公楼附近的八角楼会议厅。标记位置根据卫星屋面形状估计，入口与精确位置待核对。',
        'exteriorView': {'pos': octagon_pos, 'angle': 2.34, 'distance': 90},
    })
    sunken_ring = [[round(v, 2) for v in p] for p in project(bounds,
                    [(1512,1664),(1574,1664),(1574,1744),(1551,1797),(1517,1797),(1512,1778)])]
    data['landmarks']['sunkenPlaza'] = {
        'poly': sunken_ring, 'depth': 3.8, 'stairRun': 14.8,
        'portalDivider': {'offset':1.1,'width':0.62,'length':0.7},
        'source': GUIDE, 'accuracy': 'approximate',
    }
    # The underground OSM axis agrees with the two visible tunnel mouths.
    living_bottom, living_top = project(bounds, [(1433, 1878.5), (1337, 1956.5)])
    dx, dy = living_top[0]-living_bottom[0], living_top[1]-living_bottom[1]
    run = math.hypot(dx, dy)
    ux, uy = dx/run, dy/run
    half_width = 6.5
    living_ring = [[round(x, 2), round(y, 2)] for x, y in [
        (living_bottom[0]-uy*half_width, living_bottom[1]+ux*half_width),
        (living_top[0]-uy*half_width, living_top[1]+ux*half_width),
        (living_top[0]+uy*half_width, living_top[1]-ux*half_width),
        (living_bottom[0]+uy*half_width, living_bottom[1]-ux*half_width)]]
    plaza = data['landmarks']['sunkenPlaza']
    plaza['livingApproach'] = {'poly': living_ring,
        'bottom': [round(v, 2) for v in living_bottom],
        'top': [round(v, 2) for v in living_top], 'width': half_width*2}
    plaza['tunnelAxis'] = [[round(v, 2) for v in p] for p in project(bounds,
                          [(1530.2,1795),(1433,1878.5)])]
    # Clip each campus surface at the entrance so a real depression is visible.
    cuts = unary_union([Polygon(sunken_ring), Polygon(living_ring)])
    for part in data['campusPolys']:
        surface = Polygon(part['outer']).difference(cuts)
        regions = [surface] if surface.geom_type == 'Polygon' else surface.geoms
        part['groundSurfaces'] = [
            {'outer': [[round(x, 2), round(y, 2)] for x, y in region.exterior.coords[:-1]],
             'holes': [[[round(x, 2), round(y, 2)] for x, y in hole.coords[:-1]]
                       for hole in region.interiors]} for region in regions if region.area > 1]
    sunken = [round(v, 2) for v in project(bounds, [(1535, 1735)])[0]]
    data['pois'].append({
        'name': '下沉广场', 'aliases': ['隧道广场', '教学区下沉广场'],
        'kind': 'landmark', 'pos': sunken, 'labelHeight': 2.5, 'viewOnly': True,
        'nameSource': GUIDE,
        'desc': '连接教学区与二饭附近生活区的下沉广场，设宽台阶、绿化条、石材挡墙和地下通道；生活区入口沿坡道回到地面。高差和构件尺寸按照片估计。',
        'exteriorView': {'pos': sunken, 'angle': 3.16, 'distance': 110, 'targetHeight': -2, 'polar': 0.9},
    })
    living_view=[round(a+(b-a)*0.55,2) for a,b in zip(plaza['livingApproach']['bottom'],plaza['livingApproach']['top'])]
    data['pois'].append({
        'name':'下沉广场（生活区入口）','aliases':['二饭旁下沉广场','生活区下沉广场'],
        'kind':'landmark','pos':living_view,'labelHeight':1.5,'viewOnly':True,'nameSource':GUIDE,
        'desc':'博雅园（第二食堂）附近的下沉广场入口，沿坡道进入连接教学区的地下通道。坡道与挡墙尺寸为近似。',
        'exteriorView':{'pos':living_view,'angle':math.atan2(dx,-dy),'distance':75,'targetHeight':-2,'polar':0.95},
    })
    data['pois'].append({'name': '语心广场', 'kind': 'landmark', 'pos': [101.5, 89.0],
                         'labelHeight': 2.5, 'nameSource': CAREER_MAP,
                         'desc': '图书馆、凤鸣会堂、德馨楼和语心报告厅围合的主广场。'})
    by_id['osm-313039029'].update(aliases=['综合楼'], aliasSource=CAREER_MAP)
    by_id['amap-113-0']['viewOnly'] = True
    # Exam map marks A–E along the same waterfront spine, from south to north.
    # Use representative roof points aligned with those marks, not surveyed doors.
    for letter, pixel in zip('ABCDE', [(1836, 1333), (1796, 1275), (1746, 1208), (1685, 1129), (1650, 1081)]):
        data['pois'].append({'name': f'实验楼{letter}区', 'kind': 'teaching',
                             'pos': [round(v, 2) for v in project(bounds, [pixel])[0]],
                             'desc': '崇实楼（实验楼）的分区。标注为分区参考位置，非实测入口。',
                             'nameSource': EXAM_MAP, 'aliases': [f'崇实楼{letter}区'],
                             'labelHeight': 24, 'structureId': 'amap-113-0', 'viewOnly': True})
    for part, owner in PART_OWNERS.items():
        by_id[part]['structureId'] = owner


def _on_surface(road):
    return str(road.get('layer', 0)) == '0' and road.get('tunnel', 'no') == 'no' and road.get('bridge', 'no') == 'no'


def apply_path_review(data, bounds, campus):
    roads, graph = data['roads'], data['graph']
    nodes, edges = graph['nodes'], graph['edges']
    shapes = [Polygon(b['poly'], b.get('holes', [])) for b in data['buildings']]
    obstacles = unary_union(shapes + [Polygon(w['poly']) for w in data['waters'] if w['area'] > 300])
    boundary = campus.buffer(-0.8)
    existing_roads = {r.get('osmId'): LineString(r['pts']) for r in roads if _on_surface(r)}
    reviewed_nodes = {}
    for key, width, pixels, join_start, join_end in PATHS:
        coords = project(bounds, pixels)
        joins = []
        for end, way in [(0, join_start), (-1, join_end)]:
            if way is None:
                continue
            line = existing_roads.get(way)
            if line is None:
                raise ValueError(f'{key}: missing surface way {way}')
            candidates = reviewed_nodes.get(way, range(len(nodes)))
            choices = [(Point(nodes[i]).distance(Point(coords[end])), i) for i in candidates
                       if line.distance(Point(nodes[i])) < 0.035]
            distance, node = min(choices, default=(math.inf, -1))
            if distance > 4:
                raise ValueError(f'{key}: junction no longer near traced endpoint')
            coords[end] = tuple(nodes[node])
            joins.append((end, node))
        trace = LineString(coords)
        clear = boundary.difference(obstacles.buffer(width / 2 + 1.6))
        if joins and not clear.covers(trace):
            raise ValueError(f'{key}: traced route no longer clears ground obstacles')
        clipped = trace.intersection(clear)
        # One ID per reviewed segment, including future traces split by clipping.
        for index, segment in enumerate([clipped] if clipped.geom_type == 'LineString' else getattr(clipped, 'geoms', [])):
            if segment.geom_type != 'LineString' or segment.length < 4:
                continue
            result = {'id': key if index == 0 else f'{key}-{index}', 'type': 'service' if key.endswith('-road') else 'pedestrian', 'width': width, 'pts': [[round(x, 2), round(y, 2)] for x, y in segment.coords],
                      'source': 'Esri cached imagery', 'approximate': True, 'displayOnly': not joins}
            if key == 'lake-east-promenade':
                result['source'] += f'; {LAKE_PHOTO}'
            roads.append(result)
            if joins:
                existing_roads[key] = LineString(result['pts'])
                reviewed_nodes[key] = []
                endpoints = {(end if end == 0 else len(coords) - 1): i for end, i in joins}
                previous = None
                for i, p in enumerate(coords):
                    if i in endpoints:
                        node = endpoints[i]
                    else:
                        node = len(nodes)
                        nodes.append([round(v, 3) for v in p])
                    reviewed_nodes[key].append(node)
                    if previous is not None and previous != node:
                        a, b = nodes[previous], nodes[node]
                        count = math.ceil(math.dist(a, b) / 7.99)
                        last = previous
                        for k in range(1, count):
                            middle = len(nodes)
                            nodes.append([round(x + (y - x) * k / count, 3) for x, y in zip(a, b)])
                            edges.append(sorted((last, middle)))
                            last = middle
                        edges.append(sorted((last, node)))
                    previous = node
