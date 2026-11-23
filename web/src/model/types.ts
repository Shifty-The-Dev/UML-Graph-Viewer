export type TypeRef = {
  t: string;
  a: number;
  b: number;
  r?: string;
};

export type Field = {
  n: string;
  t?: string;
  refs?: TypeRef[];
  s?: string[];
  static?: boolean;
  from?: string;
};

export type Param = {
  n: string;
  t: string;
  refs?: TypeRef[];
};

export type Method = {
  n: string;
  p: Param[];
  ret?: string;
  retRefs?: TypeRef[];
  s?: string[];
  static?: boolean;
  abstract?: boolean;
};

export type GraphNode = {
  id: string;
  name: string;
  label: string;
  kind: string;
  g?: string;
  owners?: string[];
  s?: string[];
  tags?: string[];
  fields?: Field[];
  methods?: Method[];
  values?: string[];
  c?: number;
};

export type GraphEdge = {
  s: string;
  t: string;
  k: string;
  l?: string;
};

export type GraphComponent = {
  id: number;
  label: string;
  roots: string[];
  size: number;
};

export type GraphIndex = {
  parents: Record<string, string[]>;
  children: Record<string, string[]>;
  nested: Record<string, string[]>;
  components: GraphComponent[];
};

export type GraphPayload = {
  source: string;
  nodes: Record<string, GraphNode>;
  edges: GraphEdge[];
  index: GraphIndex;
  warnings: string[];
};

export const INHERITS = "inherits";
export const NESTS = "nests";

export const TAG_EXTERNAL = "external";
export const TAG_COMPILER = "compiler";

export const NOISE_TAGS = [TAG_EXTERNAL, TAG_COMPILER] as const;
