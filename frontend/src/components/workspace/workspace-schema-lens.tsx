"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Icon } from "@/components/icon";
import { EASE_OUT } from "@/components/ui";
import {
  WORKSPACE_TYPE_META,
  type WorkspaceDefinition,
} from "@/lib/workspaces";
import type { Project } from "@/lib/types";

function FactList({ facts }: { facts: Array<{ key: string; value: string }> }) {
  return (
    <dl className="mws-lens-facts">
      {facts.map((fact) => (
        <div key={fact.key}>
          <dt>{fact.key}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Renders a schema-driven workspace definition. The definition is plain data;
 * this component decides how each field looks. Documentation workspaces let
 * the user edit section text, which is saved back into the definition.
 */
export function SchemaWorkspaceLens({
  definition,
  project,
  onClose,
  onUpdateSection,
}: {
  definition: WorkspaceDefinition;
  project: Project;
  onClose: () => void;
  onUpdateSection: (sectionId: string, body: string) => void;
}) {
  const [openDetails, setOpenDetails] = useState(false);
  const meta = WORKSPACE_TYPE_META[definition.type];
  const { initialData } = definition;
  const isDocs = definition.type === "documentation";
  const workspaceNames = new Map(
    (project.workspaces ?? []).map((workspace) => [workspace.id, workspace.name]),
  );
  const counts = [
    initialData.sections.length ? `${initialData.sections.length} sections` : "",
    initialData.services.length
      ? `${initialData.services.length} ${initialData.services.length === 1 ? "service" : "services"}`
      : "",
    initialData.facts.length ? `${initialData.facts.length} facts` : "",
  ].filter(Boolean);
  const hasContent =
    initialData.sections.length > 0 ||
    initialData.services.length > 0 ||
    initialData.facts.length > 0 ||
    initialData.tasks.length > 0 ||
    definition.configuration.length > 0 ||
    definition.requiredComponents.length > 0;

  return (
    <motion.aside
      className="mws-lens mws-lens-schema"
      aria-label={`${definition.name} workspace details`}
      initial={{ opacity: 0, x: -14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -14 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
    >
      <div className="mws-lens-head">
        <span className="mws-lens-ico" aria-hidden="true">
          <Icon name={meta.icon} size={16} />
        </span>
        <div className="mws-lens-heading">
          <span className="mono-label">{meta.label.toUpperCase()}</span>
          <h2>{definition.name}</h2>
        </div>
        <button
          type="button"
          className="icon-button mws-lens-close"
          onClick={onClose}
          aria-label="Hide workspace details"
          data-tip="Hide details"
          data-tip-pos="bottom"
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="mws-lens-meta">
        {counts.length ? counts.join(" · ") : "Workspace definition"}
      </div>

      <div className="mws-lens-body">
        <p className="mws-lens-desc">{definition.description}</p>

        {definition.dependencies.length > 0 && (
          <div className="mws-lens-rel">
            <span className="mono-label">DEPENDS ON</span>
            <div className="mws-lens-chips">
              {definition.dependencies.map((dep) => (
                <span key={dep}>{workspaceNames.get(dep) ?? dep}</span>
              ))}
            </div>
          </div>
        )}

        {initialData.sections.length > 0 && (
          <div className="mws-schema-sections">
            {isDocs ? (
              <div className="mws-docs">
                {initialData.sections.map((section, index) => (
                  <div className="mws-doc" key={section.id}>
                    <label htmlFor={`mws-ws-doc-${section.id}`}>
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      {section.title}
                    </label>
                    <textarea
                      id={`mws-ws-doc-${section.id}`}
                      className="form-textarea"
                      rows={index === 0 ? 6 : 4}
                      value={section.body}
                      placeholder="Describe this part of the system."
                      onChange={(event) =>
                        onUpdateSection(section.id, event.target.value)
                      }
                    />
                    {section.items.length > 0 && (
                      <ul className="mws-schema-list">
                        {section.items.map((item, i) => (
                          <li key={`${section.id}-${i}`}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              initialData.sections.map((section) => (
                <section className="mws-schema-section" key={section.id}>
                  <h3>{section.title}</h3>
                  {section.body && <p>{section.body}</p>}
                  {section.items.length > 0 && (
                    <ul className="mws-schema-list">
                      {section.items.map((item, i) => (
                        <li key={`${section.id}-${i}`}>{item}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))
            )}
          </div>
        )}

        {initialData.facts.length > 0 && (
          <section className="mws-schema-block">
            <span className="mono-label">KEY FACTS</span>
            <FactList facts={initialData.facts} />
          </section>
        )}

        {initialData.services.length > 0 && (
          <section className="mws-schema-block">
            <span className="mono-label">SERVICES</span>
            <ul className="mws-schema-services">
              {initialData.services.map((service) => (
                <li key={service.name}>
                  <strong>{service.name}</strong>
                  {service.purpose && <p>{service.purpose}</p>}
                  {service.technology && <small>{service.technology}</small>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {initialData.tasks.length > 0 && (
          <section className="mws-schema-block">
            <span className="mono-label">NEXT ACTIONS</span>
            <ul className="mws-schema-tasks">
              {initialData.tasks.map((task, index) => (
                <li key={`${task}-${index}`}>
                  <span aria-hidden="true" />
                  {task}
                </li>
              ))}
            </ul>
          </section>
        )}

        {!hasContent && (
          <div className="mws-lens-empty">
            <span aria-hidden="true">
              <Icon name="layers" size={18} />
            </span>
            <p>This workspace has no details yet. Use the input below to add or change it.</p>
          </div>
        )}

        {(definition.requiredComponents.length > 0 ||
          definition.relationships.length > 0 ||
          definition.configuration.length > 0) && (
          <div className="mws-schema-more">
            <button
              type="button"
              className="mws-schema-toggle"
              onClick={() => setOpenDetails((open) => !open)}
              aria-expanded={openDetails}
            >
              <Icon name={openDetails ? "chevron-down" : "chevron-right"} size={12} />
              Components and configuration
            </button>
            {openDetails && (
              <div className="mws-schema-more-body">
                {definition.requiredComponents.length > 0 && (
                  <div className="mws-lens-rel">
                    <span className="mono-label">REQUIRED COMPONENTS</span>
                    <div className="mws-lens-chips">
                      {definition.requiredComponents.map((component) => (
                        <span key={component}>{component}</span>
                      ))}
                    </div>
                  </div>
                )}
                {definition.relationships.length > 0 && (
                  <div className="mws-lens-rel">
                    <span className="mono-label">RELATIONSHIPS</span>
                    <ul className="mws-schema-list">
                      {definition.relationships.map((relation, index) => (
                        <li key={`${relation}-${index}`}>{relation}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {definition.configuration.length > 0 && (
                  <div className="mws-lens-rel">
                    <span className="mono-label">CONFIGURATION</span>
                    <FactList facts={definition.configuration} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </motion.aside>
  );
}
