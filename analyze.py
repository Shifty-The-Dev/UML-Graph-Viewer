import re, collections, statistics, json

src = open('include.puml', encoding='utf-8').read().splitlines()

decl_re = re.compile(r'^(abstract class|abstract|class|interface|enum|struct)\s+(.*)$')
edge_re = re.compile(r'^(.*?)\s+(<\|--|-->|--)\s+(.*)$')

def clean_name(s):
    s = s.strip()
    # strip trailing stereotypes and generic param decls and body brace
    s = re.sub(r'\{\s*$', '', s).strip()
    s = re.sub(r'(<<[^>]*>>\s*)+$', '', s).strip()
    s = re.sub(r'<[^<>]*>$', '', s).strip()  # <T>
    if s.startswith('"'):
        m = re.match(r'"([^"]*)"', s)
        s = m.group(1)
    return s.strip()

decls = {}          # name -> kind
kinds = collections.Counter()
members = collections.Counter()   # name -> member count
methods = collections.Counter()
fields = collections.Counter()
edges = []
in_body = None
depth = 0
dupes = collections.Counter()

for raw in src:
    line = raw.rstrip()
    s = line.strip()
    if not s or s.startswith("'") or s.startswith('@'):
        continue
    if in_body:
        if s == '}':
            in_body = None
            continue
        members[in_body] += 1
        if '(' in s:
            methods[in_body] += 1
        else:
            fields[in_body] += 1
        continue
    m = decl_re.match(s)
    if m and not edge_re.match(s):
        kind, rest = m.group(1), m.group(2)
        if kind == 'abstract' and rest.startswith('class '):
            rest = rest[len('class '):]
            kind = 'abstract class'
        name = clean_name(rest)
        if name in decls:
            dupes[name] += 1
        decls[name] = kind
        kinds[kind] += 1
        if rest.rstrip().endswith('{'):
            in_body = name
        continue
    m = edge_re.match(s)
    if m:
        a, arrow, b = clean_name(m.group(1)), m.group(2), m.group(3)
        # right side may be: "label" Target  or Target
        b = b.strip()
        btoks = None
        mm = re.match(r'^"([^"]*)"\s+(.*)$', b)
        if mm:
            b = mm.group(2)
        b = clean_name(b)
        edges.append((a, arrow, b))

print('=== declarations ===')
for k, v in kinds.most_common():
    print(f'{k:16} {v}')
print('unique declared names:', len(decls))
print('duplicate decls:', sum(dupes.values()), 'e.g.', dupes.most_common(5))

print('\n=== edges ===')
ec = collections.Counter(a for _, a, _ in edges)
print(dict(ec), 'total', len(edges))

names = set(decls)
undeclared = set()
for a, _, b in edges:
    if a not in names: undeclared.add(a)
    if b not in names: undeclared.add(b)
print('endpoints never declared:', len(undeclared), list(sorted(undeclared))[:10])

# inheritance: parent <|-- child
parents = collections.defaultdict(set)
children = collections.defaultdict(set)
for a, arrow, b in edges:
    if arrow == '<|--':
        parents[b].add(a); children[a].add(b)

allnodes = names | undeclared
print('\n=== inheritance shape ===')
print('nodes with >=1 parent:', len(parents))
pc = collections.Counter(len(v) for v in parents.values())
print('parent-count distribution:', sorted(pc.items()))
print('multi-parent nodes:', sum(v for k, v in pc.items() if k > 1))
print('roots (no parent):', len(allnodes) - len(parents))
print('leaves (no children):', len(allnodes) - len(children))
top_fanout = sorted(children.items(), key=lambda kv: -len(kv[1]))[:12]
print('top inheritance fan-out:', [(k, len(v)) for k, v in top_fanout])

# assoc fan-out
assoc_out = collections.Counter()
assoc_in = collections.Counter()
for a, arrow, b in edges:
    if arrow == '-->':
        assoc_out[a] += 1; assoc_in[b] += 1
print('\n=== association fan-out (-->) ===')
print('top out:', assoc_out.most_common(10))
print('top in:', assoc_in.most_common(10))

# cycles in inheritance?
color = {}
cyc = []
def dfs(n):
    stack = [(n, iter(children.get(n, ())))]
    color[n] = 1
    while stack:
        node, it = stack[-1]
        nxt = next(it, None)
        if nxt is None:
            color[node] = 2; stack.pop(); continue
        c = color.get(nxt, 0)
        if c == 1:
            cyc.append((node, nxt))
        elif c == 0:
            color[nxt] = 1
            stack.append((nxt, iter(children.get(nxt, ()))))
for n in allnodes:
    if color.get(n, 0) == 0:
        dfs(n)
print('\ninheritance cycles found:', len(cyc), cyc[:5])

# depth of inheritance DAG from roots
roots = [n for n in allnodes if n not in parents]
depthmap = {}
import sys
sys.setrecursionlimit(100000)
def d(n, seen=()):
    if n in depthmap: return depthmap[n]
    if n in seen: return 0
    best = 0
    for c in children.get(n, ()):  # longest path
        best = max(best, 1 + d(c, seen + (n,)))
    depthmap[n] = best
    return best
maxd = max((d(r), r) for r in roots) if roots else (0, None)
print('max inheritance depth from a root:', maxd)

# member stats
mv = list(members.values())
print('\n=== members ===')
print('classes with bodies:', len(members), 'total members:', sum(mv))
print('median', statistics.median(mv), 'mean', round(statistics.mean(mv), 1), 'max', max(mv))
print('top member counts:', members.most_common(8))
print('total methods', sum(methods.values()), 'fields/props', sum(fields.values()))

# connected components over undirected all-edge graph
adj = collections.defaultdict(set)
for a, _, b in edges:
    adj[a].add(b); adj[b].add(a)
seen = set(); comps = []
for n in allnodes:
    if n in seen: continue
    stack = [n]; seen.add(n); size = 0
    while stack:
        x = stack.pop(); size += 1
        for y in adj.get(x, ()):
            if y not in seen:
                seen.add(y); stack.append(y)
    comps.append(size)
comps.sort(reverse=True)
print('\n=== components (all edges, undirected) ===')
print('count', len(comps), 'largest', comps[:8], 'isolated(size1)', comps.count(1))

# name mangling / uniqueness concerns
mangled = [n for n in allnodes if '_003C' in n or '`' in n]
print('\nmangled/generic names:', len(mangled), mangled[:5])
