from __future__ import annotations

import argparse
import sys
from pathlib import Path

from importer.graphviewer.enrich import enrich
from importer.graphviewer.export import write_json
from importer.graphviewer.plantuml import load


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Import a source graph and write viewer JSON."
    )
    parser.add_argument("source", help="Path to a PlantUML class diagram")
    parser.add_argument(
        "-o",
        "--output",
        required=True,
        help="Destination JSON path (e.g. web/public/graph.json)",
    )
    args = parser.parse_args(argv)

    source = Path(args.source)
    if not source.is_file():
        print(f"source not found: {source}", file=sys.stderr)
        return 1

    graph = load(str(source))
    index = enrich(graph)
    dest = write_json(graph, index, args.output)

    tagged = {"external": 0, "compiler": 0}
    for node in graph.nodes.values():
        for tag in node.tags:
            if tag in tagged:
                tagged[tag] += 1

    print(
        f"wrote {dest}  nodes={len(graph.nodes)}  edges={len(graph.edges)}  "
        f"components={len(index.components)}  "
        f"external={tagged['external']}  compiler={tagged['compiler']}  "
        f"warnings={len(graph.warnings)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
