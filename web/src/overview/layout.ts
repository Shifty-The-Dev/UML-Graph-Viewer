export type Point = { x: number; y: number };

export type LayoutRequest = {
  nodes: { id: string; componentHint?: number }[];
  edges: { s: string; t: string }[];
};

export type LayoutResult = {
  positions: Record<string, Point>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  components: Record<string, number>;
  isolates: Record<string, true>;
};

export type LayoutBox = {
  ids: string[];
  positions: Map<string, Point>;
  width: number;
  height: number;
};

const H_GAP = 18;
const V_GAP = 34;
const ISOLATE_GAP = 10;
const PACK_GAP = 48;
const ELK_LIMIT = 180;
const CHILD_WRAP = 20;

export function layoutGraph(
  request: LayoutRequest,
  elkLayout?: (ids: string[], edges: { s: string; t: string }[]) => Promise<Map<string, Point> | null>,
): Promise<LayoutResult> {
  return runLayout(request, elkLayout);
}

async function runLayout(
  request: LayoutRequest,
  elkLayout?: (ids: string[], edges: { s: string; t: string }[]) => Promise<Map<string, Point> | null>,
): Promise<LayoutResult> {
  const visible = new Set(request.nodes.map((n) => n.id));
  const children = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  for (const id of visible) {
    children.set(id, []);
    parents.set(id, []);
  }
  const localEdges: { s: string; t: string }[] = [];
  for (const edge of request.edges) {
    if (!visible.has(edge.s) || !visible.has(edge.t)) continue;
    children.get(edge.s)!.push(edge.t);
    parents.get(edge.t)!.push(edge.s);
    localEdges.push(edge);
  }

  const groups = connectedGroups(visible, children);
  const isolates: string[] = [];
  const connected: string[][] = [];
  for (const group of groups) {
    if (group.length === 1) isolates.push(group[0]);
    else connected.push(group);
  }

  const boxes: LayoutBox[] = [];

  for (const group of connected) {
    const groupSet = new Set(group);
    const edges = localEdges.filter((e) => groupSet.has(e.s) && groupSet.has(e.t));
    let positions: Map<string, Point> | null = null;
    const wide = hasWideFanout(group, children, groupSet);
    if (elkLayout && group.length <= ELK_LIMIT && !wide) {
      positions = await elkLayout(group, edges);
    }
    if (!positions) positions = layeredLayout(group, parents, children);
    boxes.push(boxFromPositions(group, positions));
  }

  boxes.sort((a, b) => b.ids.length - a.ids.length);
  const isolateSet = new Set(isolates);
  if (isolates.length) {
    const treeWidth = boxes.reduce((width, box) => Math.max(width, box.width), 0);
    boxes.push(gridBox(isolates, ISOLATE_GAP, treeWidth || undefined));
  }
  return packBoxes(boxes, isolateSet);
}

function connectedGroups(visible: Set<string>, children: Map<string, string[]>): string[][] {
  const adj = new Map<string, string[]>();
  for (const id of visible) adj.set(id, []);
  for (const [src, dests] of children) {
    for (const dst of dests) {
      adj.get(src)!.push(dst);
      adj.get(dst)!.push(src);
    }
  }
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const id of visible) {
    if (seen.has(id)) continue;
    const stack = [id];
    seen.add(id);
    const group: string[] = [];
    while (stack.length) {
      const cur = stack.pop()!;
      group.push(cur);
      for (const nxt of adj.get(cur) ?? []) {
        if (!seen.has(nxt)) {
          seen.add(nxt);
          stack.push(nxt);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

function hasWideFanout(
  ids: string[],
  children: Map<string, string[]>,
  idSet: Set<string>,
): boolean {
  return ids.some((id) => {
    const n = (children.get(id) ?? []).filter((child) => idSet.has(child)).length;
    return n > CHILD_WRAP;
  });
}

export function layeredLayout(
  ids: string[],
  parents: Map<string, string[]>,
  children: Map<string, string[]>,
): Map<string, Point> {
  const idSet = new Set(ids);
  const layer = new Map<string, number>();
  const walking = new Set<string>();

  const depthOf = (id: string): number => {
    const cached = layer.get(id);
    if (cached !== undefined) return cached;
    if (walking.has(id)) return 0;
    const localParents = (parents.get(id) ?? []).filter((p) => idSet.has(p));
    if (!localParents.length) {
      layer.set(id, 0);
      return 0;
    }
    walking.add(id);
    const d = 1 + Math.max(...localParents.map(depthOf));
    walking.delete(id);
    layer.set(id, d);
    return d;
  };

  for (const id of ids) depthOf(id);

  const byLayer = new Map<number, string[]>();
  for (const id of ids) {
    const L = layer.get(id) ?? 0;
    const list = byLayer.get(L) ?? [];
    list.push(id);
    byLayer.set(L, list);
  }

  const order = new Map<string, number>();
  for (const arr of byLayer.values()) {
    arr.forEach((id, i) => order.set(id, i));
  }

  const bary = (id: string, neighbors: string[]): number => {
    const ns = neighbors.filter((n) => order.has(n));
    if (!ns.length) return order.get(id) ?? 0;
    return ns.reduce((sum, n) => sum + (order.get(n) ?? 0), 0) / ns.length;
  };

  const layers = [...byLayer.keys()].sort((a, b) => a - b);
  for (let iter = 0; iter < 3; iter += 1) {
    for (const L of layers) {
      const arr = byLayer.get(L)!;
      arr.sort(
        (a, b) =>
          bary(a, (parents.get(a) ?? []).filter((p) => idSet.has(p))) -
          bary(b, (parents.get(b) ?? []).filter((p) => idSet.has(p))),
      );
      arr.forEach((id, i) => order.set(id, i));
    }
    for (const L of [...layers].reverse()) {
      const arr = byLayer.get(L)!;
      arr.sort(
        (a, b) =>
          bary(a, (children.get(a) ?? []).filter((c) => idSet.has(c))) -
          bary(b, (children.get(b) ?? []).filter((c) => idSet.has(c))),
      );
      arr.forEach((id, i) => order.set(id, i));
    }
  }

  const positions = new Map<string, Point>();
  let yBase = 0;
  for (const L of layers) {
    const arr = byLayer.get(L)!;
    const clusters: { key: string; ids: string[] }[] = [];
    for (const id of arr) {
      const key = primaryParent(id, parents, children, idSet);
      const last = clusters[clusters.length - 1];
      if (last && last.key === key) last.ids.push(id);
      else clusters.push({ key, ids: [id] });
    }

    const blocks = clusters.map((cluster) => {
      const cols =
        cluster.ids.length > CHILD_WRAP ? CHILD_WRAP : Math.max(cluster.ids.length, 1);
      return {
        ids: cluster.ids,
        cols,
        rows: Math.ceil(cluster.ids.length / cols),
        width: Math.max(cols - 1, 0) * H_GAP,
      };
    });
    const groupGap = H_GAP * 2;
    const totalWidth =
      blocks.reduce((sum, block) => sum + block.width, 0) +
      Math.max(blocks.length - 1, 0) * groupGap;
    let x = -totalWidth / 2;
    let maxRows = 1;
    for (const block of blocks) {
      block.ids.forEach((id, i) => {
        const col = i % block.cols;
        const row = Math.floor(i / block.cols);
        positions.set(id, { x: x + col * H_GAP, y: yBase + row * V_GAP });
      });
      maxRows = Math.max(maxRows, block.rows);
      x += block.width + groupGap;
    }
    yBase += maxRows * V_GAP;
  }

  for (const L of [...layers].reverse()) {
    for (const id of byLayer.get(L)!) {
      const kids = (children.get(id) ?? []).filter(
        (child) => idSet.has(child) && positions.has(child),
      );
      if (kids.length < 2) continue;
      const xs = kids.map((child) => positions.get(child)!.x);
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
      const point = positions.get(id);
      if (point) positions.set(id, { x: mid, y: point.y });
    }
  }

  return positions;
}

function primaryParent(
  id: string,
  parents: Map<string, string[]>,
  children: Map<string, string[]>,
  idSet: Set<string>,
): string {
  const local = (parents.get(id) ?? []).filter((parent) => idSet.has(parent));
  if (!local.length) return "";
  return local.reduce((best, parent) => {
    const bestCount = (children.get(best) ?? []).filter((child) => idSet.has(child)).length;
    const nextCount = (children.get(parent) ?? []).filter((child) =>
      idSet.has(child),
    ).length;
    return nextCount > bestCount ? parent : best;
  });
}

function gridBox(ids: string[], gap: number, maxWidth?: number): LayoutBox {
  const cols = maxWidth
    ? Math.max(1, Math.floor(maxWidth / gap) || 1)
    : Math.max(1, Math.ceil(Math.sqrt(ids.length * 1.6)));
  const positions = new Map<string, Point>();
  ids.forEach((id, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    positions.set(id, { x: col * gap, y: row * gap });
  });
  return boxFromPositions(ids, positions);
}

function boxFromPositions(ids: string[], positions: Map<string, Point>): LayoutBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of ids) {
    const p = positions.get(id);
    if (!p) continue;
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  const shifted = new Map<string, Point>();
  for (const id of ids) {
    const p = positions.get(id) ?? { x: 0, y: 0 };
    shifted.set(id, { x: p.x - minX, y: p.y - minY });
  }
  return {
    ids,
    positions: shifted,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function packBoxes(boxes: LayoutBox[], isolateIds: Set<string>): LayoutResult {
  const totalArea = boxes.reduce(
    (sum, box) => sum + (box.width + PACK_GAP) * (box.height + PACK_GAP),
    0,
  );
  const targetWidth = Math.max(
    Math.sqrt(totalArea) * 1.35,
    boxes[0] ? boxes[0].width + PACK_GAP : 100,
  );

  let cursorX = 0;
  let cursorY = 0;
  let rowH = 0;
  const positions: Record<string, Point> = {};
  const components: Record<string, number> = {};
  const isolateMarks: Record<string, true> = {};
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  boxes.forEach((box, index) => {
    if (cursorX > 0 && cursorX + box.width > targetWidth) {
      cursorX = 0;
      cursorY += rowH + PACK_GAP;
      rowH = 0;
    }
    for (const id of box.ids) {
      const local = box.positions.get(id) ?? { x: 0, y: 0 };
      const x = local.x + cursorX;
      const y = local.y + cursorY;
      positions[id] = { x, y };
      components[id] = index;
      if (isolateIds.has(id)) isolateMarks[id] = true;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    cursorX += box.width + PACK_GAP;
    rowH = Math.max(rowH, box.height);
  });

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1;
    maxY = 1;
  }

  return {
    positions,
    bounds: { minX, minY, maxX, maxY },
    components,
    isolates: isolateMarks,
  };
}
