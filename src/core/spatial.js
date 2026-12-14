// A continuous roof can span separate ground-floor wings. Columns are
// handled independently because they require a smaller collision margin.
export function groundRings(b) {
  if (b.groundOpen) return [];
  return b.groundPolys ?? [b.groundPoly ?? b.poly];
}

export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
