import ELK from "elkjs/lib/elk.bundled.js";
import { layoutGraph, type LayoutRequest, type Point } from "./layout";

const elk = new ELK();

async function elkLayout(
  ids: string[],
  edges: { s: string; t: string }[],
): Promise<Map<string, Point> | null> {
  try {
    const result = await elk.layout({
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": "DOWN",
        "elk.edgeRouting": "POLYLINE",
        "elk.spacing.nodeNode": "18",
        "elk.layered.spacing.nodeNodeBetweenLayers": "32",
      },
      children: ids.map((id) => ({ id, width: 4, height: 4 })),
      edges: edges.map((edge, i) => ({
        id: `e${i}`,
        sources: [edge.s],
        targets: [edge.t],
      })),
    });
    const positions = new Map<string, Point>();
    for (const child of result.children ?? []) {
      positions.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
    }
    return positions.size ? positions : null;
  } catch {
    return null;
  }
}

self.onmessage = async (event: MessageEvent<LayoutRequest>) => {
  const result = await layoutGraph(event.data, elkLayout);
  self.postMessage(result);
};
