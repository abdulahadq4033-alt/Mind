"use client";

import { motion } from "motion/react";
import { Icon, type IconName } from "@/components/icon";
import { EASE_OUT } from "@/components/ui";
import { VIEW_LABELS } from "@/components/workspace/workspace-meta";
import type { Project, WorkspaceView } from "@/lib/types";

const VIEW_ICONS: Record<Exclude<WorkspaceView, "architecture">, IconName> = {
  database: "database",
  apis: "plug",
  security: "shield",
  infrastructure: "cloud",
  documentation: "book",
  ai: "spark",
  auth: "key",
  frontend: "layout",
  testing: "check",
  integrations: "link",
  monitoring: "eye",
  custom: "box",
};

const VIEW_TITLES: Record<Exclude<WorkspaceView, "architecture">, string> = {
  database: "Data model",
  apis: "API surface",
  security: "Security posture",
  infrastructure: "Runtime map",
  documentation: "Working notes",
  ai: "AI pipeline",
  auth: "Identity and access",
  frontend: "Interface map",
  testing: "Test coverage",
  integrations: "Connected services",
  monitoring: "Signals and alerts",
  custom: "Workspace notes",
};

function LensEmpty({ text }: { text: string }) {
  return (
    <div className="mws-lens-empty">
      <span aria-hidden="true">
        <Icon name="layers" size={18} />
      </span>
      <p>{text}</p>
    </div>
  );
}

export function WorkspaceLens({
  view,
  project,
  onClose,
  onUpdateDoc,
}: {
  view: Exclude<WorkspaceView, "architecture">;
  project: Project;
  onClose: () => void;
  onUpdateDoc: (docId: string, body: string) => void;
}) {
  const { plan } = project;
  const meta = (() => {
    switch (view) {
      case "database":
        return `${plan.tables.length} ${plan.tables.length === 1 ? "table" : "tables"}`;
      case "apis":
        return `${plan.endpoints.length} ${plan.endpoints.length === 1 ? "endpoint" : "endpoints"}`;
      case "security":
        return `${plan.security.length} controls`;
      case "infrastructure":
        return `${plan.infrastructure.length} services`;
      case "documentation":
        return `${plan.docs.length} sections`;
    }
  })();

  return (
    <motion.aside
      className="mws-lens"
      aria-label={`${VIEW_LABELS[view]} view details`}
      initial={{ opacity: 0, x: -14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -14 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
    >
      <div className="mws-lens-head">
        <span className="mws-lens-ico" aria-hidden="true">
          <Icon name={VIEW_ICONS[view]} size={16} />
        </span>
        <div className="mws-lens-heading">
          <span className="mono-label">{VIEW_LABELS[view].toUpperCase()}</span>
          <h2>{VIEW_TITLES[view]}</h2>
        </div>
        <button
          type="button"
          className="icon-button mws-lens-close"
          onClick={onClose}
          aria-label="Hide view details"
          data-tip="Hide details"
          data-tip-pos="bottom"
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="mws-lens-meta">{meta}</div>

      <div className="mws-lens-body">
        {view === "database" &&
          (plan.tables.length === 0 ? (
            <LensEmpty text="No tables yet. Add a database component to this canvas." />
          ) : (
            <ul className="mws-lens-tables">
              {plan.tables.map((table) => (
                <li key={table.name}>
                  <div className="mws-lens-table-head">
                    <Icon name="database" size={13} />
                    <strong>{table.name}</strong>
                  </div>
                  <div className="mws-lens-cols">
                    {table.columns.map((column) => (
                      <span key={column}>{column}</span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          ))}

        {view === "apis" &&
          (plan.endpoints.length === 0 ? (
            <LensEmpty text="No endpoints yet. Add an API component to this canvas." />
          ) : (
            <ul className="mws-lens-endpoints">
              {plan.endpoints.map((endpoint) => (
                <li key={`${endpoint.method}-${endpoint.path}`}>
                  <span className="mws-method" data-method={endpoint.method}>
                    {endpoint.method}
                  </span>
                  <div>
                    <code>{endpoint.path}</code>
                    <p>{endpoint.summary}</p>
                  </div>
                </li>
              ))}
            </ul>
          ))}

        {view === "security" &&
          (plan.security.length === 0 ? (
            <LensEmpty text="No security controls yet." />
          ) : (
            <dl className="mws-lens-facts">
              {plan.security.map((entry) => (
                <div key={entry.label}>
                  <dt>{entry.label}</dt>
                  <dd>{entry.value}</dd>
                </div>
              ))}
            </dl>
          ))}

        {view === "infrastructure" &&
          (plan.infrastructure.length === 0 ? (
            <LensEmpty text="No runtime details yet." />
          ) : (
            <dl className="mws-lens-facts">
              {plan.infrastructure.map((entry) => (
                <div key={entry.label}>
                  <dt>{entry.label}</dt>
                  <dd>{entry.value}</dd>
                </div>
              ))}
            </dl>
          ))}

        {view === "documentation" &&
          (plan.docs.length === 0 ? (
            <LensEmpty text="No document sections yet." />
          ) : (
            <div className="mws-docs">
              {plan.docs.map((doc, index) => (
                <div className="mws-doc" key={doc.id}>
                  <label htmlFor={`mws-doc-${doc.id}`}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    {doc.title}
                  </label>
                  <textarea
                    id={`mws-doc-${doc.id}`}
                    className="form-textarea"
                    rows={index === 0 ? 6 : 4}
                    value={doc.body}
                    placeholder={
                      index === 0
                        ? "Describe the system in a few sentences."
                        : "Add a decision or an open question."
                    }
                    onChange={(event) => onUpdateDoc(doc.id, event.target.value)}
                  />
                </div>
              ))}
            </div>
          ))}
      </div>
    </motion.aside>
  );
}
