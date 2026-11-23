import {
  INHERITS,
  NOISE_TAGS,
  type GraphEdge,
  type GraphIndex,
  type GraphNode,
  type GraphPayload,
} from "./types";

export function isNoise(node: GraphNode): boolean {
  return (node.tags ?? []).some((tag) =>
    (NOISE_TAGS as readonly string[]).includes(tag),
  );
}

export function isVisible(node: GraphNode, showNoise: boolean): boolean {
  return showNoise || !isNoise(node);
}

export function nodePath(id: string): string {
  return `/n/${encodeURIComponent(id)}`;
}

export function kindLabel(kind: string): string {
  switch (kind) {
    case "abstract":
      return "abstract";
    case "interface":
      return "interface";
    case "struct":
      return "struct";
    case "enum":
      return "enum";
    case "unknown":
      return "external";
    default:
      return "class";
  }
}

export function parentsOf(id: string, index: GraphIndex): string[] {
  return index.parents[id] ?? [];
}

export function childrenOf(id: string, index: GraphIndex): string[] {
  return index.children[id] ?? [];
}

export function nestedOf(id: string, index: GraphIndex): string[] {
  return index.nested[id] ?? [];
}

export type SiblingGroup = {
  parentId: string;
  siblings: string[];
};

export function siblingGroups(id: string, index: GraphIndex): SiblingGroup[] {
  return parentsOf(id, index)
    .map((parentId) => ({
      parentId,
      siblings: childrenOf(parentId, index).filter((sid) => sid !== id),
    }))
    .filter((group) => group.siblings.length > 0);
}

export function siblingIds(id: string, index: GraphIndex): Set<string> {
  const ids = new Set<string>();
  for (const group of siblingGroups(id, index)) {
    for (const sid of group.siblings) ids.add(sid);
  }
  return ids;
}

export function inheritanceEdges(payload: GraphPayload): GraphEdge[] {
  return payload.edges.filter((edge) => edge.k === INHERITS);
}

export function relatedIds(id: string, payload: GraphPayload): Set<string> {
  const related = new Set<string>([id]);
  for (const parent of parentsOf(id, payload.index)) related.add(parent);
  for (const child of childrenOf(id, payload.index)) related.add(child);
  for (const nested of nestedOf(id, payload.index)) related.add(nested);
  const node = payload.nodes[id];
  for (const owner of node?.owners ?? []) related.add(owner);
  return related;
}

export function visibleNodeIds(
  payload: GraphPayload,
  showNoise: boolean,
): string[] {
  const ids: string[] = [];
  for (const [id, node] of Object.entries(payload.nodes)) {
    if (isVisible(node, showNoise)) ids.push(id);
  }
  return ids;
}

export type SearchHit = {
  id: string;
  label: string;
  kind: string;
  parentLabel?: string;
  score: number;
};

export function searchNodes(
  payload: GraphPayload,
  query: string,
  showNoise: boolean,
  limit = 20,
): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const node of Object.values(payload.nodes)) {
    if (!isVisible(node, showNoise)) continue;
    const score = nodeSearchScore(q, node);
    if (score <= 0) continue;
    const firstParent = parentsOf(node.id, payload.index)[0];
    hits.push({
      id: node.id,
      label: node.label,
      kind: node.kind,
      parentLabel: firstParent
        ? payload.nodes[firstParent]?.label
        : undefined,
      score,
    });
  }
  hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return hits.slice(0, limit);
}

export function matchingNodeIds(
  payload: GraphPayload,
  query: string,
  showNoise: boolean,
): Set<string> {
  const q = query.trim().toLowerCase();
  const matches = new Set<string>();
  if (!q) return matches;
  for (const node of Object.values(payload.nodes)) {
    if (!isVisible(node, showNoise)) continue;
    if (nodeSearchScore(q, node) > 0) matches.add(node.id);
  }
  return matches;
}

function nodeSearchScore(query: string, node: GraphNode): number {
  return fuzzyScore(query, node.label.toLowerCase(), node.id.toLowerCase());
}

function fuzzyScore(query: string, label: string, id: string): number {
  if (label === query || id === query) return 1000;
  const labelIdx = label.indexOf(query);
  if (labelIdx === 0) return 800 - label.length;
  if (labelIdx > 0) return 600 - labelIdx;
  const idIdx = id.indexOf(query);
  if (idIdx === 0) return 500 - id.length;
  if (idIdx > 0) return 400 - idIdx;
  return subsequenceScore(query, label);
}

function subsequenceScore(query: string, text: string): number {
  let ti = 0;
  let score = 200;
  let prev = -2;
  for (let i = 0; i < query.length; i += 1) {
    const ch = query[i];
    const found = text.indexOf(ch, ti);
    if (found === -1) return 0;
    score -= found - ti;
    if (found === prev + 1) score += 8;
    prev = found;
    ti = found + 1;
  }
  return score;
}

export function componentColor(componentId: number): string {
  const hue = (componentId * 47) % 360;
  return `hsl(${hue} 52% 62%)`;
}

export function kindColor(kind: string): string {
  switch (kind) {
    case "abstract":
      return "var(--kind-abstract)";
    case "interface":
      return "var(--kind-interface)";
    case "struct":
      return "var(--kind-struct)";
    case "enum":
      return "var(--kind-enum)";
    case "unknown":
      return "var(--kind-unknown)";
    default:
      return "var(--kind-class)";
  }
}
