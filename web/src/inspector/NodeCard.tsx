import { Link } from "react-router-dom";
import { kindColor, kindLabel, nodePath } from "../model/graph";
import type { GraphNode } from "../model/types";

type NodeCardProps = {
  node: GraphNode;
  center?: boolean;
  hiddenByFilter?: boolean;
};

export function NodeCard({ node, center = false, hiddenByFilter = false }: NodeCardProps) {
  const accent = kindColor(node.kind);
  const inner = (
    <>
      <div className="badge-row">
        <span className="badge">{kindLabel(node.kind)}</span>
        {hiddenByFilter && <span className="badge hidden-chip">hidden by filter</span>}
      </div>
      <div className="name" title={node.id}>
        {node.label}
      </div>
    </>
  );

  if (center) {
    return (
      <div className="node-card center" style={{ ["--accent" as string]: accent }}>
        {inner}
      </div>
    );
  }

  return (
    <Link
      className="node-card"
      style={{ ["--accent" as string]: accent }}
      to={nodePath(node.id)}
      title={node.id}
    >
      {inner}
    </Link>
  );
}
