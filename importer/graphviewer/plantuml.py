"""PlantUML class-diagram importer.

Produces a format-neutral Graph. Two quirks of the source drive most of the
work here:

- Reference-typed fields exist only as relations (`A --> "Name" B`), while
  primitive and generic-typed members exist only inside the type body. Neither
  list alone is complete, so both are merged into one field list per node.
- Names are the only identity. Repeated declarations are merged, matching
  PlantUML's own semantics: a type declared 500 times is one entity, and a
  bodyless forward declaration is the same entity as its later definition.
"""

from __future__ import annotations

import re

from .model import (
    AGGREGATES,
    INHERITS,
    KIND_ABSTRACT,
    KIND_CLASS,
    KIND_ENUM,
    KIND_INTERFACE,
    KIND_STRUCT,
    KIND_UNKNOWN,
    NESTS,
    REFERENCES,
    Edge,
    Field,
    Graph,
    Method,
    Node,
    Param,
)
from .typeexpr import parse_type, split_name_type, split_params, strip_initializer

_KIND_BY_KEYWORD = {
    "class": KIND_CLASS,
    "abstract class": KIND_ABSTRACT,
    "abstract": KIND_ABSTRACT,
    "interface": KIND_INTERFACE,
    "enum": KIND_ENUM,
    "struct": KIND_STRUCT,
}

_DECL = re.compile(
    r"^(?P<kw>abstract\s+class|abstract|class|interface|enum|struct)\s+(?P<rest>.+)$"
)

# Relationship operators, longest first so `<|--` never matches as `--`.
_ARROWS: tuple[tuple[str, str], ...] = (
    ("<|--", INHERITS),
    ("+--", NESTS),
    ("o->", AGGREGATES),
    ("-->", REFERENCES),
)

_STEREOTYPE = re.compile(r"<<\s*([^>]+?)\s*>>")
_MEMBER = re.compile(r"^(?P<vis>[+\-#~])\s*(?P<body>.*)$")
_MODIFIER = re.compile(r"^\{\s*(static|abstract)\s*\}\s*")
_ENUM_VALUE = re.compile(r"^(?P<name>[A-Za-z_][A-Za-z0-9_]*)\s*(=\s*[^,]+)?,?$")

_VISIBILITY = {"+": "public", "-": "private", "#": "protected", "~": "internal"}


def _strip_stereotypes(text: str) -> tuple[str, list[str]]:
    found = [m.group(1).strip() for m in _STEREOTYPE.finditer(text)]
    return _STEREOTYPE.sub(" ", text).strip(), found


def _unquote(text: str) -> str:
    text = text.strip()
    if len(text) >= 2 and text[0] == '"' and text.endswith('"'):
        return text[1:-1].strip()
    return text


def _split_generics(name: str) -> tuple[str, str]:
    """Separate a trailing generic parameter list: `Foo<T>` -> (`Foo`, `T`)."""
    name = name.strip()
    if name.endswith(">"):
        depth = 0
        for i in range(len(name) - 1, -1, -1):
            c = name[i]
            if c == ">":
                depth += 1
            elif c == "<":
                depth -= 1
                if depth == 0:
                    return name[:i].strip(), name[i + 1 : -1].strip()
    return name, ""


def _operand(text: str) -> str:
    """Normalize one side of a relationship into a node name."""
    text = text.strip()
    if text.startswith('"'):
        end = text.find('"', 1)
        if end != -1:
            return text[1:end].strip()
    name, _ = _split_generics(text)
    return name.strip()


class PlantUmlImporter:
    name = "plantuml"

    def __init__(self) -> None:
        self.graph = Graph(source="")
        # Field lists recovered from relations, keyed by owning node name.
        self._edge_fields: dict[str, list[Field]] = {}

    # ------------------------------------------------------------------ parse

    def load(self, path: str) -> Graph:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            text = fh.read()
        self.graph.source = path
        self.parse(text)
        return self.finish()

    def parse(self, text: str) -> None:
        current: Node | None = None
        for raw in text.splitlines():
            line = raw.strip()
            if not line or line.startswith("'") or line.startswith("@"):
                continue

            if current is not None:
                if line == "}":
                    current = None
                else:
                    self._parse_member(current, line)
                continue

            if line == "}":
                continue

            edge = self._parse_relationship(line)
            if edge:
                continue

            current = self._parse_declaration(line)

    def _parse_declaration(self, line: str) -> Node | None:
        m = _DECL.match(line)
        if not m:
            self.graph.warnings.append(f"unparsed line: {line[:120]}")
            return None

        keyword = re.sub(r"\s+", " ", m.group("kw").strip())
        rest = m.group("rest").strip()

        has_body = rest.endswith("{")
        if has_body:
            rest = rest[:-1].strip()

        rest, stereotypes = _strip_stereotypes(rest)

        if rest.startswith('"'):
            end = rest.find('"', 1)
            name = rest[1:end].strip()
            trailing = rest[end + 1 :].strip()
            _, generics = _split_generics("X" + trailing) if trailing else ("", "")
        else:
            name, generics = _split_generics(rest)

        if not name:
            return None

        node = Node(
            id=name,
            name=name,
            kind=_KIND_BY_KEYWORD.get(keyword, KIND_CLASS),
            generics=generics,
            stereotypes=stereotypes,
            decl_count=1,
        )
        merged = self.graph.add_node(node)
        return merged if has_body else None

    def _parse_relationship(self, line: str) -> bool:
        for token, kind in _ARROWS:
            idx = line.find(f" {token} ")
            if idx == -1:
                continue
            left = line[:idx]
            right = line[idx + len(token) + 2 :]

            source = _operand(left)

            # Inheritance carries the base's generic arguments as a quoted
            # label on the left; relations carry the member name on the right.
            label = ""
            right = right.strip()
            if right.startswith('"'):
                end = right.find('"', 1)
                if end != -1:
                    candidate = right[1:end]
                    remainder = right[end + 1 :].strip()
                    if remainder:
                        label = candidate
                        right = remainder
            target = _operand(right)

            if not source or not target:
                return True

            self.graph.get_or_create(source, kind=KIND_UNKNOWN)
            self.graph.get_or_create(target, kind=KIND_UNKNOWN)

            field_name = label
            if kind in (REFERENCES, AGGREGATES) and label:
                field_name, args = _split_generics(label)
                self._record_edge_field(source, field_name, target, args)

            self.graph.edges.append(
                Edge(source=source, target=target, kind=kind, label=field_name)
            )
            if kind == NESTS:
                owned = self.graph.nodes[target]
                if source not in owned.owners:
                    owned.owners.append(source)
            return True
        return False

    def _record_edge_field(self, owner: str, name: str, target: str, args: str) -> None:
        """Rebuild a field declaration that only survives as a relation.

        `A --> "Items<int,Foo>" "Dictionary`2"` means A has a member `Items` of
        type `Dictionary<int, Foo>`.
        """
        base = re.sub(r"`\d+$", "", target)
        type_expr = f"{base}<{args}>" if args else base
        self._edge_fields.setdefault(owner, []).append(
            Field(
                name=name or base,
                type=type_expr,
                type_refs=parse_type(type_expr),
                origin="edge",
            )
        )

    def _parse_member(self, node: Node, line: str) -> None:
        m = _MEMBER.match(line)
        if not m:
            value = _ENUM_VALUE.match(line)
            if value:
                name = value.group("name")
                if name not in node.values:
                    node.values.append(name)
            else:
                self.graph.warnings.append(f"unparsed member in {node.id}: {line[:100]}")
            return

        body = m.group("body").strip()

        static = False
        abstract = False
        while True:
            mod = _MODIFIER.match(body)
            if not mod:
                break
            if mod.group(1) == "static":
                static = True
            else:
                abstract = True
            body = body[mod.end() :].strip()

        body, stereotypes = _strip_stereotypes(body)
        body = body.strip()
        if not body:
            return
        static = static or "static" in stereotypes
        abstract = abstract or "abstract" in stereotypes

        signature, return_type = split_name_type(body)
        return_type = strip_initializer(return_type)
        if "(" in signature:
            self._add_method(node, signature, return_type, stereotypes, static, abstract)
        else:
            node.fields.append(
                Field(
                    name=signature,
                    type=return_type,
                    type_refs=parse_type(return_type),
                    stereotypes=stereotypes,
                    static=static,
                    origin="body",
                )
            )

    def _add_method(
        self,
        node: Node,
        signature: str,
        return_type: str,
        stereotypes: list[str],
        static: bool,
        abstract: bool,
    ) -> None:
        open_paren = signature.find("(")
        close_paren = signature.rfind(")")
        name = signature[:open_paren].strip()
        inner = signature[open_paren + 1 : close_paren] if close_paren > open_paren else ""

        params: list[Param] = []
        for chunk in split_params(inner):
            if not chunk:
                continue
            pname, ptype = split_name_type(chunk)
            params.append(Param(name=pname, type=ptype, type_refs=parse_type(ptype)))

        node.methods.append(
            Method(
                name=name,
                params=params,
                returns=return_type,
                return_refs=parse_type(return_type),
                stereotypes=stereotypes,
                static=static,
                abstract=abstract,
            )
        )

    # ----------------------------------------------------------------- finish

    def finish(self) -> Graph:
        """Merge relation-derived fields in and tidy up the edge list."""
        for owner, fields in self._edge_fields.items():
            node = self.graph.nodes.get(owner)
            if node is None:
                continue
            known = {f.name for f in node.fields}
            for f in fields:
                if f.name not in known:
                    node.fields.append(f)
                    known.add(f.name)

        for node in self.graph.nodes.values():
            node.fields.sort(key=lambda f: f.name.lower())
            node.methods.sort(key=lambda m: m.name.lower())

        self.graph.dedupe_edges()
        self.graph.drop_dangling_edges()
        return self.graph


def load(path: str) -> Graph:
    return PlantUmlImporter().load(path)
