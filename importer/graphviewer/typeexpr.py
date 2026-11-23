"""Type-expression tokenizer.

Every type token in an expression is independently navigable, so
`Task<IReadOnlyList<CardPileAddResult>>` yields three tokens rather than one.
Offsets are recorded against the original string so the viewer can wrap each
token in a link without reconstructing the expression.
"""

from __future__ import annotations

import re

from .model import TypeRef

# Qualified names appear in a few labels, e.g. MegaCrit.Sts2.Objects.EventInfo.
_IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_.]*")

# Tokens that can never name a node; skipping them keeps refs meaningful.
_KEYWORDS = frozenset(
    {
        "void", "var", "dynamic", "object", "string", "bool", "byte", "sbyte",
        "char", "short", "ushort", "int", "uint", "long", "ulong", "float",
        "double", "decimal", "nint", "nuint", "in", "out", "ref", "params",
        "this", "new", "null", "T",
    }
)


def _match_angle(text: str, open_idx: int) -> int:
    """Index of the '>' closing the '<' at open_idx, or -1 if unbalanced."""
    depth = 0
    for i in range(open_idx, len(text)):
        c = text[i]
        if c == "<":
            depth += 1
        elif c == ">":
            depth -= 1
            if depth == 0:
                return i
    return -1


def _arity(text: str, open_idx: int, close_idx: int) -> int:
    """Count top-level generic arguments between angle brackets."""
    depth = 0
    args = 1
    for i in range(open_idx + 1, close_idx):
        c = text[i]
        if c == "<":
            depth += 1
        elif c == ">":
            depth -= 1
        elif c == "," and depth == 0:
            args += 1
    return args


def strip_initializer(text: str) -> str:
    """Drop a default value so `string = \"attack\"` is just the type."""
    depth = 0
    quote: str | None = None
    for i, c in enumerate(text):
        if quote:
            if c == quote and text[i - 1] != "\\":
                quote = None
            continue
        if c in "\"'":
            quote = c
            continue
        if c in "<([":
            depth += 1
        elif c in ">)]":
            depth -= 1
        elif c == "=" and depth == 0:
            return text[:i].strip()
    return text.strip()


def parse_type(expr: str) -> list[TypeRef]:
    """Extract every navigable type token from a type expression."""
    expr = strip_initializer(expr)
    if not expr:
        return []
    refs: list[TypeRef] = []
    for m in _IDENT.finditer(expr):
        token = m.group(0)
        if token in _KEYWORDS:
            continue
        arity = 0
        nxt = m.end()
        if nxt < len(expr) and expr[nxt] == "<":
            close = _match_angle(expr, nxt)
            if close != -1:
                arity = _arity(expr, nxt, close)
        refs.append(TypeRef(token=token, start=m.start(), end=m.end(), arity=arity))
    return refs


def split_params(text: str) -> list[str]:
    """Split a parameter list on top-level commas only.

    `a:Dictionary<int,string>, b:int` must not split inside the generic.
    """
    parts: list[str] = []
    depth = 0
    current: list[str] = []
    for c in text:
        if c in "<([":
            depth += 1
        elif c in ">)]":
            depth -= 1
        if c == "," and depth == 0:
            parts.append("".join(current).strip())
            current = []
            continue
        current.append(c)
    tail = "".join(current).strip()
    if tail:
        parts.append(tail)
    return parts


def split_name_type(text: str) -> tuple[str, str]:
    """Split `name:Type` on the first top-level colon."""
    depth = 0
    for i, c in enumerate(text):
        if c in "<([":
            depth += 1
        elif c in ">)]":
            depth -= 1
        elif c == ":" and depth == 0:
            return text[:i].strip(), text[i + 1 :].strip()
    return text.strip(), ""
