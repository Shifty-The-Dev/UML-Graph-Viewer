import { type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { nodePath } from "../model/graph";
import type { TypeRef } from "../model/types";

type LinkifiedTypeProps = {
  text?: string;
  refs?: TypeRef[];
};

export function LinkifiedType({ text, refs }: LinkifiedTypeProps) {
  const navigate = useNavigate();
  if (!text) return null;
  const links = [...(refs ?? [])]
    .filter((ref) => ref.r)
    .sort((a, b) => a.a - b.a);
  if (!links.length) return <span className="type-expr">{text}</span>;

  const parts: ReactNode[] = [];
  let cursor = 0;
  links.forEach((ref, index) => {
    const start = Math.max(ref.a, cursor);
    if (start > cursor) {
      parts.push(<span key={`t${cursor}`}>{text.slice(cursor, start)}</span>);
    }
    if (ref.b > start && ref.r) {
      const target = ref.r;
      parts.push(
        <button
          key={`l${index}`}
          type="button"
          className="type-link"
          onClick={() => navigate(nodePath(target))}
        >
          {text.slice(start, ref.b)}
        </button>,
      );
      cursor = ref.b;
    }
  });
  if (cursor < text.length) {
    parts.push(<span key={`t${cursor}`}>{text.slice(cursor)}</span>);
  }
  return <span className="type-expr">{parts}</span>;
}
