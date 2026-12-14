"""Build walking topology from OSM node identity, never planar crossings."""
import math
from collections.abc import Callable
from typing import Any

from shapely.geometry import LineString, Point
from shapely.geometry.base import BaseGeometry


def build_road_network(
    elements: list[dict[str, Any]],
    zone: BaseGeometry,
    local: Callable[[float, float], tuple[float, float]],
    align: Callable | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Clip source ways, preserve pedestrian tags and subdivide at most 8 m."""
    roads, nodes, lookup, edges = [], [], {}, set()

    def node(key: tuple, point: tuple[float, float]) -> int:
        if key not in lookup:
            lookup[key] = len(nodes)
            nodes.append([round(v, 3) for v in point])
        return lookup[key]

    for way in elements:
        tags = way.get('tags', {})
        foot = tags.get('foot', tags.get('access', 'yes'))
        geometry, source_ids = way.get('geometry', []), way.get('nodes', [])
        if (tags.get('highway') in (None, 'motorway', 'motorway_link', 'construction', 'proposed')
                or tags.get('area') == 'yes' or foot in ('no', 'private', 'use_sidepath')
                or len(geometry) < 2 or len(geometry) != len(source_ids)):
            continue
        points = [local(p['lat'], p['lon']) for p in geometry]
        if align:
            way, source_ids, points = align(way, source_ids, points)
            tags = way['tags']
        clipped_way = LineString(points).intersection(zone)
        lines = [clipped_way] if clipped_way.geom_type == 'LineString' else getattr(clipped_way, 'geoms', [])
        for line in lines:
            if line.geom_type == 'LineString' and line.length > 0:
                roads.append({'osmId': way['id'], 'type': tags['highway'], 'name': tags.get('name'),
                              'pts': [[round(x, 2), round(y, 2)] for x, y in line.coords],
                              **{k: tags[k] for k in ('access', 'foot', 'layer', 'bridge', 'tunnel') if k in tags}})
        for index, (a, b) in enumerate(zip(points, points[1:])):
            segment = LineString([a, b])
            if segment.length < 1e-8:
                continue
            clipped = segment.intersection(zone)
            parts = [clipped] if clipped.geom_type == 'LineString' else getattr(clipped, 'geoms', [])
            for part in parts:
                if part.geom_type != 'LineString' or part.length < 1e-8:
                    continue
                count = max(1, math.ceil(part.length / 8))
                ids = []
                for i in range(count + 1):
                    p = part.interpolate(i / count, normalized=True)
                    # Only actual OSM node IDs connect ways, including bridge
                    # and tunnel entrances. Interpolated points are way-local.
                    if p.distance(Point(a)) < 1e-7:
                        key = ('osm', source_ids[index])
                    elif p.distance(Point(b)) < 1e-7:
                        key = ('osm', source_ids[index + 1])
                    else:
                        key = ('sample', way['id'], index, round(segment.project(p), 6))
                    ids.append(node(key, (p.x, p.y)))
                edges.update(tuple(sorted((a_id, b_id))) for a_id, b_id in zip(ids, ids[1:]) if a_id != b_id)
    return roads, {'nodes': nodes, 'edges': sorted(edges)}
