"""Format-neutral graph model.

Nothing in here knows about PlantUML. Importers produce a Graph; exporters and
layout consume one. Adding a new source format means writing a new importer
only.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Iterable, Iterator


# Edge kinds, ordered from strongest structural meaning to weakest.
INHERITS = "inherits"    # base type -> derived type
NESTS = "nests"          # owner -> nested type
AGGREGATES = "aggregates"  # owner -> owned field type
REFERENCES = "references"  # owner -> referenced field type

# Only INHERITS forms the navigable hierarchy; the rest are shown as relations.
HIERARCHY_KINDS = (INHERITS,)

KIND_CLASS = "class"
KIND_ABSTRACT = "abstract"
KIND_INTERFACE = "interface"
KIND_STRUCT = "struct"
KIND_ENUM = "enum"
KIND_UNKNOWN = "unknown"

# Tags marking nodes the viewer hides by default.
TAG_EXTERNAL = "external"    # referenced but never declared (framework types)
TAG_COMPILER = "compiler"    # compiler-generated, not authored by a human


@dataclass
class TypeRef:
    """One clickable token inside a type expression.

    `start`/`end` are offsets into the owning type string so the viewer can
    linkify tokens in place without re-parsing. `target` is the resolved node
    id, or None when the type isn't in the graph.
    """

    token: str
    start: int
    end: int
    arity: int = 0
    target: str | None = None

    def to_json(self) -> dict:
        d: dict = {"t": self.token, "a": self.start, "b": self.end}
        if self.target:
            d["r"] = self.target
        return d


@dataclass
class Field:
    name: str
    type: str = ""
    type_refs: list[TypeRef] = field(default_factory=list)
    stereotypes: list[str] = field(default_factory=list)
    static: bool = False
    # "body" = declared inline in the type; "edge" = recovered from a relation.
    origin: str = "body"

    def to_json(self) -> dict:
        d: dict = {"n": self.name}
        if self.type:
            d["t"] = self.type
        if self.type_refs:
            d["refs"] = [r.to_json() for r in self.type_refs]
        if self.stereotypes:
            d["s"] = self.stereotypes
        if self.static:
            d["static"] = True
        if self.origin != "body":
            d["from"] = self.origin
        return d


@dataclass
class Param:
    name: str
    type: str = ""
    type_refs: list[TypeRef] = field(default_factory=list)

    def to_json(self) -> dict:
        d: dict = {"n": self.name, "t": self.type}
        if self.type_refs:
            d["refs"] = [r.to_json() for r in self.type_refs]
        return d


@dataclass
class Method:
    name: str
    params: list[Param] = field(default_factory=list)
    returns: str = ""
    return_refs: list[TypeRef] = field(default_factory=list)
    stereotypes: list[str] = field(default_factory=list)
    static: bool = False
    abstract: bool = False

    def to_json(self) -> dict:
        d: dict = {"n": self.name, "p": [p.to_json() for p in self.params]}
        if self.returns:
            d["ret"] = self.returns
        if self.return_refs:
            d["retRefs"] = [r.to_json() for r in self.return_refs]
        if self.stereotypes:
            d["s"] = self.stereotypes
        if self.static:
            d["static"] = True
        if self.abstract:
            d["abstract"] = True
        return d


@dataclass
class Node:
    id: str
    name: str
    kind: str = KIND_CLASS
    # Generic parameter list as declared, e.g. "T" for List`1<T>.
    generics: str = ""
    # Declaring types, for nested types. More than one means distinct nested
    # types collapsed under a shared simple name; the source has no namespace
    # information to tell them apart, so the viewer surfaces the ambiguity
    # rather than inventing an attribution.
    owners: list[str] = field(default_factory=list)
    stereotypes: list[str] = field(default_factory=list)
    tags: set[str] = field(default_factory=set)
    fields: list[Field] = field(default_factory=list)
    methods: list[Method] = field(default_factory=list)
    values: list[str] = field(default_factory=list)  # enum members
    # How many source declarations collapsed into this node. >1 is normal:
    # forward declarations and repeated framework generics both merge here.
    decl_count: int = 0
    # Human-facing name, e.g. List<T> instead of List`1. Set by enrich.
    label: str = ""

    # Assigned by hierarchy indexing, not by the viewer layout.
    component: int = -1
    depth: int = 0
    descendants: int = 0

    @property
    def member_count(self) -> int:
        return len(self.fields) + len(self.methods) + len(self.values)

    def to_json(self) -> dict:
        d: dict = {
            "id": self.id,
            "name": self.name,
            "label": self.label or self.name,
            "kind": self.kind,
        }
        if self.generics:
            d["g"] = self.generics
        if self.owners:
            d["owners"] = list(self.owners)
        if self.stereotypes:
            d["s"] = list(self.stereotypes)
        if self.tags:
            d["tags"] = sorted(self.tags)
        if self.fields:
            d["fields"] = [f.to_json() for f in self.fields]
        if self.methods:
            d["methods"] = [m.to_json() for m in self.methods]
        if self.values:
            d["values"] = list(self.values)
        if self.component >= 0:
            d["c"] = self.component
        return d


@dataclass
class Edge:
    source: str
    target: str
    kind: str
    label: str = ""

    def to_json(self) -> dict:
        d: dict = {"s": self.source, "t": self.target, "k": self.kind}
        if self.label:
            d["l"] = self.label
        return d


@dataclass
class Component:
    """A connected group under the hierarchy relation.

    These stand in for the module grouping the source format doesn't provide.
    """

    id: int
    label: str = ""
    roots: list[str] = field(default_factory=list)
    size: int = 0
    x: float = 0.0
    y: float = 0.0
    w: float = 0.0
    h: float = 0.0

    def to_json(self) -> dict:
        return {
            "id": self.id,
            "label": self.label,
            "roots": self.roots,
            "size": self.size,
        }


@dataclass
class Graph:
    nodes: dict[str, Node] = field(default_factory=dict)
    edges: list[Edge] = field(default_factory=list)
    components: list[Component] = field(default_factory=list)
    source: str = ""
    warnings: list[str] = field(default_factory=list)

    def add_node(self, node: Node) -> Node:
        existing = self.nodes.get(node.id)
        if existing is None:
            self.nodes[node.id] = node
            return node
        return merge_nodes(existing, node)

    def get_or_create(self, node_id: str, **kw) -> Node:
        node = self.nodes.get(node_id)
        if node is None:
            node = Node(id=node_id, name=kw.pop("name", node_id), **kw)
            self.nodes[node_id] = node
        return node

    def edges_of(self, kind: str) -> Iterator[Edge]:
        return (e for e in self.edges if e.kind == kind)

    def dedupe_edges(self) -> int:
        """Collapse identical relations, which repeated declarations produce."""
        seen: set[tuple[str, str, str, str]] = set()
        kept: list[Edge] = []
        for e in self.edges:
            key = (e.source, e.target, e.kind, e.label)
            if key in seen:
                continue
            seen.add(key)
            kept.append(e)
        removed = len(self.edges) - len(kept)
        self.edges = kept
        return removed

    def drop_dangling_edges(self) -> int:
        kept = [e for e in self.edges if e.source in self.nodes and e.target in self.nodes]
        removed = len(self.edges) - len(kept)
        self.edges = kept
        return removed


def merge_nodes(target: Node, incoming: Node) -> Node:
    """Fold a repeated declaration into the node already in the graph.

    The source format merges by name, so this mirrors its semantics rather than
    approximating them. A bodyless forward declaration contributes nothing but
    its declaration count; a real body fills in whatever is still missing.
    """

    target.decl_count += max(incoming.decl_count, 1)
    if incoming.kind != KIND_UNKNOWN:
        # A declaration always beats the placeholder a relation created, and a
        # specific kind beats the generic `class` default.
        if target.kind == KIND_UNKNOWN or (
            target.kind == KIND_CLASS and incoming.kind != KIND_CLASS
        ):
            target.kind = incoming.kind
    if not target.generics:
        target.generics = incoming.generics
    for o in incoming.owners:
        if o not in target.owners:
            target.owners.append(o)
    for s in incoming.stereotypes:
        if s not in target.stereotypes:
            target.stereotypes.append(s)
    target.tags |= incoming.tags
    if incoming.fields and not target.fields:
        target.fields = incoming.fields
    elif incoming.fields:
        known = {f.name for f in target.fields}
        target.fields.extend(f for f in incoming.fields if f.name not in known)
    if incoming.methods and not target.methods:
        target.methods = incoming.methods
    elif incoming.methods:
        known = {(m.name, len(m.params)) for m in target.methods}
        target.methods.extend(
            m for m in incoming.methods if (m.name, len(m.params)) not in known
        )
    if incoming.values and not target.values:
        target.values = incoming.values
    return target


def counts_by(items: Iterable[str]) -> dict[str, int]:
    out: dict[str, int] = {}
    for x in items:
        out[x] = out.get(x, 0) + 1
    return out
