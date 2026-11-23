import { useGraph } from "../app/GraphProvider";
import { isNoise, kindColor, kindLabel } from "../model/graph";
import { SidePanel } from "./SidePanel";

type DetailDockProps = {
  nodeId: string;
};

export function DetailDock({ nodeId }: DetailDockProps) {
  const { payload, showNoise } = useGraph();
  const node = payload?.nodes[nodeId];
  if (!payload || !node) {
    return (
      <aside className="detail-dock">
        <div className="detail-head">
          <div className="name">Unknown node</div>
          <div className="detail-id">{nodeId}</div>
        </div>
      </aside>
    );
  }

  const accent = kindColor(node.kind);
  const hidden = !showNoise && isNoise(node);

  return (
    <aside className="detail-dock" style={{ ["--accent" as string]: accent }}>
      <div className="detail-head">
        <div className="badge-row">
          <span className="badge">{kindLabel(node.kind)}</span>
          {hidden && <span className="badge hidden-chip">hidden by filter</span>}
        </div>
        <div className="name" title={node.id}>
          {node.label}
        </div>
        {node.label !== node.id && <div className="detail-id">{node.id}</div>}
      </div>
      <SidePanel key={node.id} node={node} />
    </aside>
  );
}
