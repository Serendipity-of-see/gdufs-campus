"""Regression checks for source topology and coordinate conversion."""
import sys
import unittest
import json
from pathlib import Path

from shapely.geometry import box, Polygon

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from coordinates import gcj_to_wgs, wgs_to_gcj
from road_network import build_road_network


def way(identifier, nodes, points, **tags):
    return {'id': identifier, 'nodes': nodes,
            'geometry': [{'lat': y, 'lon': x} for x, y in points],
            'tags': {'highway': 'footway', **tags}}


class DataToolsTests(unittest.TestCase):
    def test_football_pitches_are_centered_inside_their_tracks(self):
        data = json.loads((Path(__file__).resolve().parents[1] / 'public/data/campus.json').read_text(encoding='utf-8'))
        for pitch in [p for p in data['leisure'] if p.get('sport') == 'soccer']:
            track = next(t for t in data['leisure'] if t['kind'] == 'track' and t['name'] == pitch['name'])
            self.assertEqual(pitch['field']['center'], track['field']['center'])
            self.assertAlmostEqual(pitch['field']['angle'], track['field']['angle'])
            self.assertTrue(Polygon(track['poly']).buffer(-6).covers(Polygon(pitch['poly'])))

    def test_coordinate_roundtrip(self):
        point = (23.067813, 113.39117)
        restored = gcj_to_wgs(*wgs_to_gcj(*point))
        for actual, expected in zip(restored, point):
            self.assertAlmostEqual(actual, expected, places=8)

    def test_overpass_is_not_a_junction(self):
        ways = [way(1, [1, 2], [(-10, 0), (10, 0)]),
                way(2, [3, 4], [(0, -10), (0, 10)], layer='-1')]
        _, graph = build_road_network(ways, box(-20, -20, 20, 20), lambda lat, lon: (lon, lat))
        adjacency = {i: set() for i in range(len(graph['nodes']))}
        for a, b in graph['edges']:
            adjacency[a].add(b)
            adjacency[b].add(a)
        seen, pending = set(), [0]
        while pending:
            node = pending.pop()
            if node not in seen:
                seen.add(node)
                pending.extend(adjacency[node] - seen)
        self.assertLess(len(seen), len(graph['nodes']))

    def test_shared_osm_node_connects_and_foot_permission_overrides_access(self):
        ways = [way(1, [1, 2], [(0, 0), (10, 0)], access='no', foot='yes'),
                way(2, [2, 3], [(10, 0), (10, 10)], layer='-1'),
                way(3, [3, 4], [(10, 10), (20, 10)], foot='no')]
        roads, graph = build_road_network(ways, box(-20, -20, 30, 30), lambda lat, lon: (lon, lat))
        self.assertEqual({r['osmId'] for r in roads}, {1, 2})
        shared = graph['nodes'].index([10.0, 0.0])
        self.assertEqual(sum(shared in edge for edge in graph['edges']), 2)
        self.assertTrue(all(0 <= n < len(graph['nodes']) for edge in graph['edges'] for n in edge))


if __name__ == '__main__':
    unittest.main()
