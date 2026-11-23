"""Serialize an enriched Graph to the viewer's JSON payload."""

from __future__ import annotations

import json
from pathlib import Path

from .enrich import GraphIndex
from .model import Graph


def to_payload(graph: Graph, index: GraphIndex) -> dict:
    return {
        "source": graph.source,
        "nodes": {nid: node.to_json() for nid, node in graph.nodes.items()},
        "edges": [e.to_json() for e in graph.edges],
        "index": index.to_json(),
        "warnings": list(graph.warnings),
    }


def write_json(graph: Graph, index: GraphIndex, path: str | Path) -> Path:
    dest = Path(path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    payload = to_payload(graph, index)
    dest.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return dest
