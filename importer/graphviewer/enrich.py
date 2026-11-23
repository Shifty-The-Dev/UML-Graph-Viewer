"""Post-import enrichment: labels, type-ref resolution, tags, hierarchy index.

Runs after any importer. The viewer never sees an un-enriched Graph.
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass, field

from .model import (
    INHERITS,
    NESTS,
    TAG_COMPILER,
    TAG_EXTERNAL,
    Component,
    Graph,
    Node,
    TypeRef,
)

# C# compiler encoding of '<' is `_003C`; decoded names start with `<>`.
_UNICODE_ESCAPE = re.compile(r"_([0-9A-Fa-f]{4})")
_BACKTICK_ARITY = re.compile(r"`(\d+)$")
_COMPILER_NAME = re.compile(
    r"(?:_003C|<>c|<>f__|DisplayClass|<>y__|d__\d+)",
    re.IGNORECASE,
)


@dataclass
class GraphIndex:
    parents: dict[str, list[str]] = field(default_factory=dict)
    children: dict[str, list[str]] = field(default_factory=dict)
    nested: dict[str, list[str]] = field(default_factory=dict)
    components: list[Component] = field(default_factory=list)

    def to_json(self) -> dict:
        return {
            "parents": self.parents,
            "children": self.children,
            "nested": self.nested,
            "components": [c.to_json() for c in self.components],
        }


def enrich(graph: Graph) -> GraphIndex:
    """Mutate `graph` in place and return the navigation index."""
    for node in graph.nodes.values():
        node.label = display_label(node)

    resolve_type_refs(graph)
    index = build_index(graph)
    tag_nodes(graph)
    return index


def display_label(node: Node) -> str:
    decoded = decode_compiler_name(node.name)
    base = _BACKTICK_ARITY.sub("", decoded)
    if node.generics:
        return f"{base}<{node.generics}>"
    return base or node.name


def decode_compiler_name(name: str) -> str:
    def repl(match: re.Match[str]) -> str:
        return chr(int(match.group(1), 16))

    return _UNICODE_ESCAPE.sub(repl, name)


def resolve_type_refs(graph: Graph) -> None:
    lookup = _TypeLookup(graph)
    for node in graph.nodes.values():
        for fld in node.fields:
            _resolve_list(fld.type_refs, lookup)
        for method in node.methods:
            _resolve_list(method.return_refs, lookup)
            for param in method.params:
                _resolve_list(param.type_refs, lookup)


def _resolve_list(refs: list[TypeRef], lookup: "_TypeLookup") -> None:
    for ref in refs:
        ref.target = lookup.resolve(ref.token, ref.arity)


class _TypeLookup:
    def __init__(self, graph: Graph) -> None:
        self._exact = set(graph.nodes)
        self._base_arity: dict[tuple[str, int], str] = {}
        self._base: dict[str, str] = {}
        for nid in graph.nodes:
            m = _BACKTICK_ARITY.search(nid)
            if m:
                base = nid[: m.start()]
                arity = int(m.group(1))
                self._base_arity[(base, arity)] = nid
                self._base.setdefault(base, nid)
            else:
                self._base.setdefault(nid, nid)

    def resolve(self, token: str, arity: int) -> str | None:
        if token in self._exact:
            return token
        if arity and (token, arity) in self._base_arity:
            return self._base_arity[(token, arity)]
        if "." in token:
            return self.resolve(token.rsplit(".", 1)[-1], arity)
        if arity == 0 and token in self._base:
            # Prefer an exact non-generic when both exist.
            candidate = self._base[token]
            return candidate if candidate == token else None
        return None


def build_index(graph: Graph) -> GraphIndex:
    parents: dict[str, list[str]] = defaultdict(list)
    children: dict[str, list[str]] = defaultdict(list)
    nested: dict[str, list[str]] = defaultdict(list)

    for edge in graph.edges:
        if edge.kind == INHERITS:
            if edge.target not in children[edge.source]:
                children[edge.source].append(edge.target)
            if edge.source not in parents[edge.target]:
                parents[edge.target].append(edge.source)
        elif edge.kind == NESTS:
            if edge.target not in nested[edge.source]:
                nested[edge.source].append(edge.target)
            owned = graph.nodes.get(edge.target)
            if owned is not None and edge.source not in owned.owners:
                owned.owners.append(edge.source)

    _sort_id_lists(parents, graph)
    _sort_id_lists(children, graph)
    _sort_id_lists(nested, graph)

    components = _build_components(graph, parents, children)
    _assign_depth_descendants(graph, parents, children)

    graph.components = components
    return GraphIndex(
        parents=dict(parents),
        children=dict(children),
        nested=dict(nested),
        components=components,
    )


def _sort_id_lists(mapping: dict[str, list[str]], graph: Graph) -> None:
    def key(nid: str) -> str:
        node = graph.nodes.get(nid)
        return (node.label or nid).lower() if node else nid.lower()

    for ids in mapping.values():
        ids.sort(key=key)


def _build_components(
    graph: Graph,
    parents: dict[str, list[str]],
    children: dict[str, list[str]],
) -> list[Component]:
    adj: dict[str, set[str]] = defaultdict(set)
    for src, dests in children.items():
        for dst in dests:
            adj[src].add(dst)
            adj[dst].add(src)

    seen: set[str] = set()
    raw: list[tuple[list[str], list[str]]] = []
    for nid in graph.nodes:
        if nid in seen:
            continue
        stack = [nid]
        seen.add(nid)
        members: list[str] = []
        while stack:
            cur = stack.pop()
            members.append(cur)
            for nxt in adj.get(cur, ()):
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        roots = [n for n in members if not parents.get(n)]
        if not roots:
            roots = [members[0]]
        raw.append((members, roots))

    raw.sort(key=lambda pair: (-len(pair[0]), pair[1][0].lower()))
    components: list[Component] = []
    for cid, (members, roots) in enumerate(raw):
        label_node = graph.nodes.get(roots[0])
        label = label_node.label if label_node else roots[0]
        if len(roots) > 1:
            label = f"{label} +{len(roots) - 1}"
        components.append(
            Component(id=cid, label=label, roots=sorted(roots), size=len(members))
        )
        for nid in members:
            graph.nodes[nid].component = cid
    return components


def _assign_depth_descendants(
    graph: Graph,
    parents: dict[str, list[str]],
    children: dict[str, list[str]],
) -> None:
    depth_memo: dict[str, int] = {}
    depth_walk: set[str] = set()

    def depth_of(nid: str) -> int:
        if nid in depth_memo:
            return depth_memo[nid]
        if nid in depth_walk:
            return 0
        ps = parents.get(nid)
        if not ps:
            depth_memo[nid] = 0
            return 0
        depth_walk.add(nid)
        d = 1 + max(depth_of(p) for p in ps)
        depth_walk.discard(nid)
        depth_memo[nid] = d
        return d

    desc_memo: dict[str, int] = {}
    desc_walk: set[str] = set()

    def desc_of(nid: str) -> int:
        if nid in desc_memo:
            return desc_memo[nid]
        if nid in desc_walk:
            return 0
        desc_walk.add(nid)
        total = 0
        for child in children.get(nid, ()):
            total += 1 + desc_of(child)
        desc_walk.discard(nid)
        desc_memo[nid] = total
        return total

    for nid, node in graph.nodes.items():
        node.depth = depth_of(nid)
        node.descendants = desc_of(nid)


def tag_nodes(graph: Graph) -> None:
    for node in graph.nodes.values():
        if node.decl_count == 0:
            node.tags.add(TAG_EXTERNAL)
        decoded = decode_compiler_name(node.name)
        if _COMPILER_NAME.search(node.name) or _COMPILER_NAME.search(decoded):
            node.tags.add(TAG_COMPILER)
