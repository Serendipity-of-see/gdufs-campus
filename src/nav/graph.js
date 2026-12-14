/**
 * 步行导航：基于 OSM 校内道路构建的路网 + A* 寻路。
 * 数据里的 graph.nodes 是 [x, y]（数据坐标），graph.edges 是 [a, b] 索引对。
 */
export function createNavGraph(data) {
  const nodes = data.graph.nodes;
  const edges = data.graph.edges;
  const adj = nodes.map(() => []);
  for (const [a, b] of edges) {
    const dx = nodes[a][0] - nodes[b][0];
    const dy = nodes[a][1] - nodes[b][1];
    const w = Math.hypot(dx, dy);
    adj[a].push([b, w]);
    adj[b].push([a, w]);
  }
  // Isolated track loops and incomplete source stubs cannot serve as campus
  // destinations. Place snapping uses the largest connected walking network.
  const components = new Int32Array(nodes.length).fill(-1);
  const sizes = [];
  for (let i = 0; i < nodes.length; i++) {
    if (components[i] >= 0) continue;
    const component = sizes.length, pending = [i];
    components[i] = component;
    let size = 0;
    while (pending.length) {
      const current = pending.pop();
      size++;
      for (const [next] of adj[current]) {
        if (components[next] >= 0) continue;
        components[next] = component;
        pending.push(next);
      }
    }
    sizes.push(size);
  }
  const mainComponent = sizes.indexOf(Math.max(...sizes));

  // 简易空间网格，加速「最近节点」查询
  const CELL = 40;
  const grid = new Map();
  nodes.forEach((n, i) => {
    const k = `${Math.floor(n[0] / CELL)}_${Math.floor(n[1] / CELL)}`;
    (grid.get(k) || grid.set(k, []).get(k)).push(i);
  });

  function nearestNode(x, y, maxR = 260, accept = null) {
    const ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
    const rings = Math.ceil(maxR / CELL);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= rings; r++) {
      for (let i = ci - r; i <= ci + r; i++) {
        for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
          const list = grid.get(`${i}_${j}`);
          if (!list) continue;
          for (const idx of list) {
            if (accept && !accept(nodes[idx], idx)) continue;
            const d = Math.hypot(nodes[idx][0] - x, nodes[idx][1] - y);
            if (d <= maxR && d < bd) { bd = d; best = idx; }
          }
        }
      }
      // Stop only when the closest possible point outside the searched box
      // cannot beat the current result (the query may be at a cell edge).
      const outsideDistance = Math.min(
        x - (ci - r) * CELL, (ci + r + 1) * CELL - x,
        y - (cj - r) * CELL, (cj + r + 1) * CELL - y,
      );
      if (best >= 0 && bd <= outsideDistance) break;
    }
    return best >= 0 ? { index: best, dist: bd } : null;
  }

  /** A*：返回节点索引序列 */
  function astar(start, goal) {
    if (!nodes[start] || !nodes[goal]) return null;
    if (start === goal) return [start];
    const n = nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const [gx, gy] = nodes[goal];
    // 二叉堆
    const heap = [];
    const push = (f, i) => {
      heap.push([f, i]);
      let k = heap.length - 1;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heap[p][0] <= heap[k][0]) break;
        [heap[p], heap[k]] = [heap[k], heap[p]];
        k = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = k * 2 + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };
    g[start] = 0;
    push(Math.hypot(nodes[start][0] - gx, nodes[start][1] - gy), start);
    while (heap.length) {
      const [, cur] = pop();
      if (cur === goal) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      for (const [nb, w] of adj[cur]) {
        if (closed[nb]) continue;
        const ng = g[cur] + w;
        if (ng < g[nb]) {
          g[nb] = ng;
          came[nb] = cur;
          push(ng + Math.hypot(nodes[nb][0] - gx, nodes[nb][1] - gy), nb);
        }
      }
    }
    if (came[goal] === -1) return null;
    const path = [goal];
    let c = goal;
    while (c !== start) { c = came[c]; path.push(c); }
    path.reverse();
    return path;
  }

  /**
   * 规划路径。
   * @returns {{pts:Array<[number,number]>, length:number}|null}
   */
  function route(fromXY, toXY) {
    const a = nearestNode(fromXY[0], fromXY[1]);
    const b = nearestNode(toXY[0], toXY[1]);
    if (!a || !b) return null;
    const idx = astar(a.index, b.index);
    if (!idx) return null;
    const pts = [fromXY.slice()];
    for (const i of idx) pts.push([nodes[i][0], nodes[i][1]]);
    pts.push(toXY.slice());
    // 去掉过近的重复点
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = out[out.length - 1];
      if (Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]) > 0.6) out.push(pts[i]);
    }
    let len = 0;
    for (let i = 1; i < out.length; i++) {
      len += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
    }
    return { pts: out, length: len };
  }

  return { nodes, edges, adj, route, nearestNode, astar,
    isInMainNetwork: (index) => components[index] === mainComponent };
}
