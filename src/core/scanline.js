// Reuse a polygon's horizontal crossings for every sample in a collision-grid row.
// Keep the walker's original even/odd rule and numerical boundary convention.
export function polygonScanline(poly, y) {
  const crossings = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y)) crossings.push((xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi);
  }
  return crossings.sort((a, b) => a - b);
}

export function scanlineContains(crossings, x) {
  let lo = 0, hi = crossings.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (crossings[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return (crossings.length - lo) % 2 === 1;
}
