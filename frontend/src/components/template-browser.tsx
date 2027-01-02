"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/icon";
import { MiniArchitecture } from "@/components/mini-architecture";
import { cx } from "@/components/ui";
import {
  PROJECT_TEMPLATES,
  TEMPLATE_CATALOGUE_VERSION,
  buildTemplateProposal,
  initialTemplateSelection,
  resolveTemplateComponents,
  templateById,
  type ProjectTemplate,
  type TemplateCustomization,
} from "@/lib/template-catalogue";
import { NODE_META } from "@/components/workspace/workspace-meta";
import {
  validateProposal,
  type PlanningProposal,
} from "@/lib/workspaces";

export function TemplateBrowser({
  initialTemplateId,
  onProposal,
}: {
  initialTemplateId?: string;
  onProposal: (proposal: PlanningProposal) => void;
}) {
  const firstTemplate =
    (initialTemplateId ? templateById(initialTemplateId) : undefined) ?? PROJECT_TEMPLATES[0];
  const [selectedId, setSelectedId] = useState(firstTemplate.id);
  const [customization, setCustomization] = useState<TemplateCustomization>(() =>
    initialTemplateSelection(firstTemplate),
  );
  const [error, setError] = useState("");

  const template: ProjectTemplate = templateById(selectedId) ?? PROJECT_TEMPLATES[0];
  const draft = useMemo(
    () => buildTemplateProposal(template, customization),
    [template, customization],
  );
  const activeComponents = useMemo(
    () => resolveTemplateComponents(template, customization),
    [template, customization],
  );
  const activeIds = new Set(activeComponents.map((component) => component.id));

  const chooseTemplate = (next: ProjectTemplate) => {
    setSelectedId(next.id);
    setCustomization(initialTemplateSelection(next));
    setError("");
  };

  const toggleComponent = (id: string) => {
    const current = new Set(activeComponents.map((component) => component.id));
    if (current.has(id)) current.delete(id);
    else current.add(id);
    const optionValues = { ...customization.optionValues };
    if (!current.has(id)) {
      // A disabled component also turns off any option that adds it.
      for (const option of template.options) {
        if (option.addsComponents.includes(id) && optionValues[option.id]) {
          optionValues[option.id] = false;
          for (const added of option.addsComponents) {
            if (added !== id) current.delete(added);
          }
        }
      }
    }
    setCustomization({ ...customization, selectedComponentIds: Array.from(current), optionValues });
    setError("");
  };

  const toggleOption = (optionId: string) => {
    const option = template.options.find((entry) => entry.id === optionId);
    if (!option) return;
    const nextValue = !customization.optionValues[optionId];
    const optionValues = { ...customization.optionValues, [optionId]: nextValue };
    const current = new Set(activeComponents.map((component) => component.id));
    if (nextValue) {
      for (const added of option.addsComponents) current.add(added);
    } else {
      // Keep components that were selected independently of this option.
      const providedByOther = new Set(
        template.options
          .filter((entry) => entry.id !== optionId && optionValues[entry.id])
          .flatMap((entry) => entry.addsComponents),
      );
      for (const added of option.addsComponents) {
        if (!providedByOther.has(added) && !template.components.some((component) => component.id === added && !component.optional)) {
          current.delete(added);
        }
      }
    }
    setCustomization({ ...customization, optionValues, selectedComponentIds: Array.from(current) });
    setError("");
  };

  const continueToReview = () => {
    if (customization.name.trim().length < 2) {
      setError("Give the project a name of at least 2 characters.");
      return;
    }
    if (activeComponents.length === 0) {
      setError("Include at least one component in the template.");
      return;
    }
    const checked = validateProposal({
      ...draft,
      name: customization.name.trim(),
    });
    if (!checked.ok) {
      setError(checked.errors[0] ?? "The template proposal is not valid.");
      return;
    }
    setError("");
    onProposal(checked.value);
  };

  return (
    <div className="template-browser">
      <div className="template-list" role="listbox" aria-label="Template categories">
        <div className="template-list-head">
          <span className="mono-label">CATALOGUE v{TEMPLATE_CATALOGUE_VERSION}</span>
          <span className="template-count">{PROJECT_TEMPLATES.length} TEMPLATES</span>
        </div>
        {PROJECT_TEMPLATES.map((entry) => {
          const active = entry.id === template.id;
          return (
            <button
              key={entry.id}
              type="button"
              role="option"
              aria-selected={active}
              className={cx("template-list-item", active && "is-active")}
              onClick={() => chooseTemplate(entry)}
            >
              <span className="template-list-copy">
                <strong>{entry.name}</strong>
                <small>{entry.stack.slice(0, 3).map((item) => item.name).join(" · ")}</small>
              </span>
              <Icon name="chevron-right" size={13} />
            </button>
          );
        })}
      </div>

      <div className="template-detail">
        <header className="template-head">
          <div>
            <span className="mono-label">
              {template.category.toUpperCase()} · v{template.version}
            </span>
            <h3>{template.name}</h3>
            <p>{template.description}</p>
          </div>
        </header>

        <div className="template-preview-row">
          <div className="template-preview" aria-label="Architecture preview">
            <span className="mono-label">ARCHITECTURE PREVIEW</span>
            <div className="plan-arch-preview template-arch">
              <MiniArchitecture
                items={draft.architecture.nodes}
                edges={draft.architecture.edges}
              />
            </div>
            <p className="template-preview-note">
              {draft.architecture.nodes.length} components · {draft.architecture.edges.length} relationships ·{" "}
              {template.stack.length} stack choices
            </p>
          </div>

          <div className="template-side">
            <div className="template-field">
              <label className="form-label" htmlFor="template-project-name">
                Project name
              </label>
              <input
                id="template-project-name"
                className="form-input"
                type="text"
                value={customization.name}
                maxLength={60}
                onChange={(event) => {
                  setCustomization({ ...customization, name: event.target.value });
                  if (error) setError("");
                }}
              />
            </div>
            <div className="template-block">
              <span className="mono-label">TECHNOLOGY STACK</span>
              <ul className="template-stack">
                {template.stack.map((item) => (
                  <li key={item.name}>
                    <strong>{item.name}</strong>
                    <span>{item.role}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <section className="template-block">
          <div className="template-block-head">
            <span className="mono-label">INCLUDED COMPONENTS</span>
            <span className="template-count">{activeComponents.length} SELECTED</span>
          </div>
          <ul className="template-components">
            {template.components.map((component) => {
              const checked = activeIds.has(component.id);
              return (
                <li key={component.id} className={cx("template-component", checked && "is-checked")}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleComponent(component.id)}
                    />
                    <span className="template-component-ico" aria-hidden="true">
                      <Icon name={NODE_META[component.type].icon} size={13} />
                    </span>
                    <span className="template-component-copy">
                      <strong>{component.name}</strong>
                      <small>{component.description}</small>
                    </span>
                    <span className="template-type">{NODE_META[component.type].label}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        {template.options.length > 0 && (
          <section className="template-block">
            <span className="mono-label">CONFIGURABLE OPTIONS</span>
            <div className="template-options">
              {template.options.map((option) => (
                <label key={option.id} className="template-option">
                  <input
                    type="checkbox"
                    checked={Boolean(customization.optionValues[option.id])}
                    onChange={() => toggleOption(option.id)}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.description}</small>
                  </span>
                </label>
              ))}
            </div>
          </section>
        )}

        <div className="template-info-grid">
          <section className="template-block">
            <span className="mono-label">RELATIONSHIPS</span>
            <ul className="template-relations">
              {draft.architecture.edges.map((edge) => (
                <li key={edge.id}>
                  {template.components.find((component) => component.id === edge.from)?.name ?? edge.from} →{" "}
                  {template.components.find((component) => component.id === edge.to)?.name ?? edge.to}
                  {edge.label ? ` · ${edge.label}` : ""}
                </li>
              ))}
              {draft.architecture.edges.length === 0 && <li>No relationship between the selected components.</li>}
            </ul>
          </section>
          <section className="template-block">
            <span className="mono-label">REQUIREMENTS</span>
            <ul className="template-relations">
              {draft.understanding.functional.map((item, index) => (
                <li key={`req-${index}`}>{item}</li>
              ))}
              {draft.understanding.nonFunctional.map((item, index) => (
                <li key={`nfr-${index}`}>{item}</li>
              ))}
            </ul>
          </section>
          <section className="template-block">
            <span className="mono-label">SECURITY CONSIDERATIONS</span>
            <ul className="template-relations">
              {draft.understanding.security.map((item, index) => (
                <li key={`sec-${index}`}>{item}</li>
              ))}
            </ul>
          </section>
          <section className="template-block">
            <span className="mono-label">INITIAL TASKS</span>
            <ul className="template-relations">
              {template.tasks.map((taskName, index) => (
                <li key={`task-${index}`}>{taskName}</li>
              ))}
            </ul>
          </section>
        </div>

        {error && (
          <p className="plan-alert" role="alert">
            <Icon name="alert" size={14} />
            {error}
          </p>
        )}

        <div className="import-actions template-actions">
          <p className="plan-hint">
            Continue to review the generated proposal. Edit components, refine it, then approve it to create the project.
          </p>
          <button type="button" className="button button-light btn-sm" onClick={continueToReview}>
            Continue to review
            <Icon name="arrow-right" size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
