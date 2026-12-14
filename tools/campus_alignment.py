"""Local corrections in east/north metres. Keep the raw OSM caches intact."""
import math

from shapely.geometry import Polygon

# Shared node edits apply to every incident way, including pedestrian crossings.
# Estimated from the cached raster and clearance to the reviewed building walls.
NODES = {
    2618125717: (-99, -776), 11984526400: (-68, -781), 4592853088: (89, -789),
    2618125719: (-124, -849), 2618125714: (3, -609), 3189625491: (8,-556),
    2618125725: (-10, -639), 2618125721: (6.4, -528),
    2618125722: (98, -528), 2618125723: (104, -592), 2618125724: (104, -639),
    3189625592: (-64, -255), 2618125729: (-144, -254),
    12959908040: (6, -707.6), 12959908039: (14, -712),
    12864293746: (64, 314), 12959172030: (58, 343), 12864293799: (-31, 449),
    12958944859: (114, -176), 12958944860: (87, -130),
    6110327051: (147.29, -362.64), 8050991338: (93.88, -408.52),
    6110327054: (154.32, -311.51), 13341705183: (154.32, -290.11),
}

# The two sides of 广外西路 have separate OSM node sequences.
WEST = {1387049720, 1387049721}
SECTIONS = [(-855, 0), (-833, 7), (-793, 18), (-750, 20), (-710, 21),
            (-660, 22), (-640, 9), (-625, 0), (-575, 3), (-525, 11),
            (-470, 12), (-400, 12), (-250, 12), (-203, 7), (-167, 0)]


def west_offset(y):
    for (a, da), (b, db) in zip(SECTIONS, SECTIONS[1:]):
        if a <= y < b:
            return da + (db-da)*(y-a)/(b-a)
    return 0


def campus_aligner(elements):
    west_ids = {n for way in elements if way['id'] in WEST for n in way['nodes']}

    def align(way, ids, points):
        pts = [(x-west_offset(y), y) if n in west_ids else NODES.get(n, (x,y))
               for n, (x,y) in zip(ids, points)]
        return aligned_way(way, ids, points, pts)
    return align


def align_boundary(data):
    part = next(p for p in data['campusPolys'] if p['name'] == '生活区')
    ring = part['outer']
    start = ring.index([-200.3, -841.4])
    end = ring.index([-155.9, -199.6])
    ring[start:end] = [
        [-201, -841], [-198, -833], [-193, -797], [-181, -751],
        [-171, -716], [-146, -657], [-124, -641], [-112, -634],
        [-103.3, -613], [-104.1, -600.8], [-95, -535], [-94, -494],
        [-102, -451], [-117, -399], [-126, -360], [-142, -302],
        [-158, -242], [-158, -217],
    ]
    # Preserve openings where the road crosses the generated perimeter.
    part['roadOpenings'] = [[-1.31, -274.5], [-108.3, -625]]
    ring.insert(start, [-166, -862])
    for p in ring:
        if p[0] in (195.3,159.0,98.4):
            p[0] -= 2
        elif p[0] in (128.1,128.5,126.3):
            p[0] -= 4


def aligned_way(way, ids, points, pts):
    """Insert way-local bends before clipping, drawing and interpolating edges."""
    key = way['id']
    bends = {}
    if key in WEST:
        # Interpolate both carriageways over the same cross sections.
        for i, ((x, y), (u, v)) in enumerate(zip(points, points[1:])):
            middle = [(x+(u-x)*(t-y)/(v-y)-d, t) for t, d in SECTIONS
                      if min(y,v)+2 < t < max(y,v)-2]
            if middle:
                bends[i] = middle if v > y else middle[::-1]
    elif key == 1410302044:
        # Retain the east walk as an alternative to the A arcade shortcut.
        # Only the plaza crossing is below grade. Stay clear of C's corner.
        pts, ids = pts[:-1], ids[:-1]  # south walk already supplies the last leg
        bends = {1: [(154.87,-274), (191,-274), (201,-266), (201,-248),
                     (194,-242), (155,-242)],
                 3: [(113,-157), (104,-145)]}
        way = {**way, 'tags': {**way['tags'], 'layer': '0'}}
    elif key == 1410302050:
        # Forecourt landing directly in front of the library stairs.
        pts += [(54, 18), (44.84, 9.18)]
        ids = [*ids, 'forecourt', 'library-landing']
    elif key == 1410275260:
        # Link to the upper landing, not sideways through a retaining wall.
        ids = [*ids[:2], 'plaza-east', 'plaza-north', 13341705183]
        pts = [*pts[:2], (179,-316), (179,-284), NODES[13341705183]]
    elif key == 864205125:
        ids = [13341705183, 'upper-east', ids[-1]]
        pts = [NODES[13341705183], (179,-284), pts[-1]]
        way = {**way, 'tags': {**way['tags'], 'layer': '0', 'highway': 'footway'}}
    elif key == 1410302051:
        # The spur above the living-area ramp cannot enter through its wall.
        pts = [pts[0], (52,-462), (43,-459), (41.12,-451.37)]
        ids = [ids[0], 'east', 'north', 6110327049]
    result = []
    for i, pair in enumerate(zip(ids, pts)):
        result.append(pair)
        for j, p in enumerate(bends.get(i, [])):
            result.append(((key, i, j), p))
    return way, *map(list, zip(*result))


def align_library(data):
    # Library-local XZ: long plaza facade, lake bevel, oblique south and west
    # elevations. The same ring drives the plinth, hit-testing and collision.
    ring = [[-52,30],[-52,20],[-46,10],[-32,-6],[13,-51],
            [37,-32],[37,-23],[59,-6],[59,15],[68,15],[68,30]]
    norm = math.hypot(.61,.79)
    poly = [[round((-.61*x+.79*z)/norm, 2), round((.79*x+.61*z)/norm, 2)] for x,z in ring]
    shape = Polygon(poly)
    lib = next(b for b in data['buildings'] if b.get('isLib'))
    lib.update(localXZ=ring, poly=poly, center=[round(v,2) for v in shape.centroid.coords[0]],
               area=round(shape.area,1))
    lib['source']['footprintReview'] = 'Esri cached imagery + library facade photos, approximate'
    poi = next(p for p in data['pois'] if p['name'] == '图书馆')
    poi.update(desc='广场一侧以四根通高圆柱、三段雨棚和竖向遮阳板为特征。屋面和侧立面依据历史影像估建。')


def connect_paths(data):
    roads, graph = data['roads'], data['graph']
    west = next(r for r in roads if r.get('id') == 'west-sports-road')
    stand = next(r for r in roads if r.get('osmId') == 1410329674)
    nodes = graph['nodes']
    def endpoint(p):
        index = min(range(len(nodes)), key=lambda i: math.dist(nodes[i], p))
        if math.dist(nodes[index], p) > 0.02:
            raise ValueError(f'Missing path junction near {p}')
        return index
    # Join the gate approach, the stair landing and the courtyard to existing
    # junctions. Both ends of each walk must share nodes with the older roads.
    gate = next(r for r in roads if r.get('id') == 'a-gate-west-road')
    landing = endpoint([154.87, -274])
    for key, start, end in [('a-gate-approach', endpoint(gate['pts'][1]), landing),
                            ('a-arcade-walk', landing, endpoint([155, -242]))]:
        line = [nodes[start], nodes[end]]
        roads.append(dict(id=key, type='footway', width=4, pts=line,
                          source='Campus directions, approximate alignment'))
        append_edges(graph, line, start, end)

    start, end = endpoint(west['pts'][-1]), endpoint(stand['pts'][0])
    # Approach the south end of the stand from the bridge, not its midpoint.
    next(p for p in data['pois'] if p['name'] == '真草场')['nav'] = nodes[end]
    line = [nodes[start], [16, 274], [28, 275], [49, 299], nodes[end]]
    roads.append(dict(id='sports-bridge', type='service', width=6, bridge='yes',
                      pts=line, source='Esri cached imagery + campus directions'))
    append_edges(graph, line, start, end)
    # Paved walk across the forecourt towards the main gate.
    start = endpoint([64.86,26.94])
    line = [nodes[start], [104,63], [126,92], [156,110], [211,151], [241.7,188]]
    end = len(nodes)
    nodes.append(line[-1])
    roads.append(dict(id='plaza-gate-walk', type='pedestrian', width=4, pts=line,
                      source='Esri cached imagery, approximate'))
    append_edges(graph, line, start, end)


def append_edges(graph, line, start, end):
    nodes = graph['nodes']
    previous = start
    for i, (a,b) in enumerate(zip(line,line[1:])):
        count = math.ceil(math.dist(a,b)/8)
        for k in range(1, count+1):
            current = end if i == len(line)-2 and k == count else len(nodes)
            if current == len(nodes):
                nodes.append([round(x+(y-x)*k/count,3) for x,y in zip(a,b)])
            graph['edges'].append(sorted([previous,current]))
            previous = current
