import { useState, type ReactNode } from "react";
import type { GraphNode } from "../model/types";
import { LinkifiedType } from "./LinkifiedType";

type SidePanelProps = {
  node: GraphNode;
};

const VISIBLE_ROWS = 20;

export function SidePanel({ node }: SidePanelProps) {
  const fields = node.fields ?? [];
  const methods = node.methods ?? [];
  const values = node.values ?? [];
  const fieldCount = values.length + fields.length;

  return (
    <div className="side-panel">
      <MemberSection
        title="Fields"
        count={fieldCount}
        emptyText="No fields on this node"
      >
        {values.map((value) => (
          <li key={value} className="member-row">
            <span className="member-name">{value}</span>
            <span className="member-sig">enum value</span>
          </li>
        ))}
        {fields.map((field) => (
          <li key={field.n} className="member-row">
            <span className="member-name">
              {field.static ? "static " : ""}
              {field.n}
            </span>
            <LinkifiedType text={field.t} refs={field.refs} />
          </li>
        ))}
      </MemberSection>
      <MemberSection
        title="Methods"
        count={methods.length}
        emptyText="No methods on this node"
      >
        {methods.map((method, index) => (
          <li key={`${method.n}-${index}`} className="member-row">
            <span className="member-name">
              {method.static ? "static " : ""}
              {method.abstract ? "abstract " : ""}
              {method.n}
            </span>
            <span className="member-sig">
              (
              {method.p.map((param, i) => (
                <span key={`${param.n}-${i}`}>
                  {i > 0 && ", "}
                  {param.n}
                  {param.t ? ": " : ""}
                  <LinkifiedType text={param.t} refs={param.refs} />
                </span>
              ))}
              )
              {method.ret ? ": " : ""}
              <LinkifiedType text={method.ret} refs={method.retRefs} />
            </span>
          </li>
        ))}
      </MemberSection>
    </div>
  );
}

type MemberSectionProps = {
  title: string;
  count: number;
  emptyText: string;
  children: ReactNode;
};

function MemberSection({ title, count, emptyText, children }: MemberSectionProps) {
  const [open, setOpen] = useState(true);
  const canToggle = count > 0;

  return (
    <section className="member-section" data-section={title.toLowerCase()}>
      <button
        type="button"
        className="member-section-toggle"
        disabled={!canToggle}
        aria-expanded={open}
        onClick={() => {
          if (canToggle) setOpen((value) => !value);
        }}
      >
        <span className="member-section-title">
          {title}
          {canToggle && <span className="member-section-count">{count}</span>}
        </span>
        {canToggle && (
          <span className="member-section-action">{open ? "Hide" : "Show"}</span>
        )}
      </button>
      {open &&
        (canToggle ? (
          <ul
            className="member-list"
            data-scroll={count > VISIBLE_ROWS ? "true" : "false"}
          >
            {children}
          </ul>
        ) : (
          <div className="empty-hint">{emptyText}</div>
        ))}
    </section>
  );
}
