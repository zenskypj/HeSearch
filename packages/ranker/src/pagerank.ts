// リンクグラフ上の PageRank。nofollow リンクは事前に除外される。
// 出力は最大値 1.0 に正規化する。

export interface GraphEdge {
  from: number;
  to: number;
}

export interface PageRankOptions {
  damping?: number;
  iterations?: number;
  tolerance?: number;
}

export function computePageRank(
  nodeIds: readonly number[],
  edges: readonly GraphEdge[],
  opts: PageRankOptions = {},
): Map<number, number> {
  const damping = opts.damping ?? 0.85;
  const iterations = opts.iterations ?? 30;
  const tolerance = opts.tolerance ?? 1e-6;

  const n = nodeIds.length;
  const rank = new Map<number, number>();
  const out = new Map<number, number[]>();
  if (n === 0) return rank;

  const nodeSet = new Set(nodeIds);
  for (const id of nodeIds) {
    rank.set(id, 1 / n);
    out.set(id, []);
  }
  for (const e of edges) {
    if (e.from === e.to) continue;
    if (!nodeSet.has(e.from) || !nodeSet.has(e.to)) continue;
    out.get(e.from)!.push(e.to);
  }

  for (let iter = 0; iter < iterations; iter++) {
    let dangling = 0;
    for (const id of nodeIds) {
      if (out.get(id)!.length === 0) dangling += rank.get(id)!;
    }
    const base = (1 - damping) / n + (damping * dangling) / n;
    const next = new Map<number, number>();
    for (const id of nodeIds) next.set(id, base);
    for (const id of nodeIds) {
      const links = out.get(id)!;
      if (links.length === 0) continue;
      const share = (damping * rank.get(id)!) / links.length;
      for (const to of links) next.set(to, next.get(to)! + share);
    }
    let diff = 0;
    for (const id of nodeIds) diff += Math.abs(next.get(id)! - rank.get(id)!);
    for (const [k, v] of next) rank.set(k, v);
    if (diff < tolerance) break;
  }

  let max = 0;
  for (const v of rank.values()) if (v > max) max = v;
  if (max > 0) for (const [k, v] of rank) rank.set(k, v / max);
  return rank;
}
