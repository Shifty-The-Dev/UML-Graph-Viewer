import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGraph } from "../app/GraphProvider";
import { kindLabel, nodePath, searchNodes } from "../model/graph";

export function SearchBar() {
  const { payload, showNoise, searchQuery, setSearchQuery } = useGraph();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchQueryRef = useRef(searchQuery);
  const openRef = useRef(open);
  searchQueryRef.current = searchQuery;
  openRef.current = open;

  const hits = useMemo(() => {
    if (!payload) return [];
    return searchNodes(payload, searchQuery, showNoise);
  }, [payload, searchQuery, showNoise]);

  useEffect(() => {
    setActive(0);
  }, [searchQuery]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const dismissSearch = () => {
    if (!searchQueryRef.current && !openRef.current) return;
    setSearchQuery("");
    setOpen(false);
  };

  useEffect(() => {
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) dismissSearch();
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const go = (id: string) => {
    dismissSearch();
    navigate(nodePath(id));
  };

  return (
    <div className="search" ref={rootRef}>
      <input
        ref={inputRef}
        value={searchQuery}
        placeholder="Search nodes  (Ctrl+K)"
        onChange={(event) => {
          setSearchQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          requestAnimationFrame(() => {
            if (rootRef.current?.contains(document.activeElement)) return;
            dismissSearch();
          });
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((i) => Math.min(i + 1, Math.max(hits.length - 1, 0)));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (event.key === "Enter" && hits[active]) {
            event.preventDefault();
            go(hits[active].id);
          } else if (event.key === "Escape") {
            event.stopPropagation();
            dismissSearch();
            inputRef.current?.blur();
          }
        }}
      />
      {open && searchQuery.trim() && (
        <ul className="search-results">
          {hits.length === 0 && (
            <li className="empty-hint">No visible matches</li>
          )}
          {hits.map((hit, index) => (
            <li key={hit.id}>
              <button
                type="button"
                data-active={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => go(hit.id)}
              >
                <span>{hit.label}</span>
                <span className="search-hit-meta">
                  <span>{kindLabel(hit.kind)}</span>
                  {hit.parentLabel && <span>{hit.parentLabel}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
