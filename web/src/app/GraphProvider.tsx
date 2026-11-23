import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { GraphPayload } from "../model/types";

type GraphState = {
  payload: GraphPayload | null;
  error: string | null;
  showNoise: boolean;
  setShowNoise: (next: boolean) => void;
  focusId: string | null;
  setFocusId: (id: string | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
};

const GraphContext = createContext<GraphState | null>(null);

export function GraphProvider({ children }: { children: ReactNode }) {
  const [payload, setPayload] = useState<GraphPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNoise, setShowNoise] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/graph.json")
      .then((res) => {
        if (!res.ok) {
          throw new Error(
            "graph.json is missing. Run python -m importer include.puml -o web/public/graph.json",
          );
        }
        return res.json() as Promise<GraphPayload>;
      })
      .then((data) => {
        if (!cancelled) setPayload(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load graph");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(
    () => ({
      payload,
      error,
      showNoise,
      setShowNoise,
      focusId,
      setFocusId,
      searchQuery,
      setSearchQuery,
    }),
    [payload, error, showNoise, focusId, searchQuery],
  );

  return <GraphContext.Provider value={value}>{children}</GraphContext.Provider>;
}

export function useGraph(): GraphState {
  const ctx = useContext(GraphContext);
  if (!ctx) throw new Error("useGraph must be used within GraphProvider");
  return ctx;
}
