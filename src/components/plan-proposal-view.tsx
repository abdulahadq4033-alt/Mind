"use client";

import { useState, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { MiniArchitecture } from "@/components/mini-architecture";
import { cx } from "@/components/ui";
import {
  WORKSPACE_TYPES,
  WORKSPACE_TYPE_META,
  createBlankWorkspace,
  slugify,
  type PlanningProposal,
  type WorkspaceDefinition,
  type WorkspaceType,
} from "@/lib/workspaces";

function PlanList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="plan-list">
      <h4>{title}</h4>
      <ul>
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function PlanProposalView({
  proposal,
  onChange,
  onRefine,
  onReplan,
  error,
}: {
  proposal: PlanningProposal;
  onChange: (proposal: PlanningProposal) => void;
  onRefine: (prompt: string) => Promise<{ proposal: PlanningProposal; note: string }>;
  onReplan: (answers: string) => void;
  error: string;
}) {
  const [refinePrompt, setRefinePrompt] = useState("");
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState("");
  const [refineNote, setRefineNote] = useState(proposal.lastChange ?? "");
  const [answers, setAnswers] = useState("");

  const nameOf = (id: string) =>
    proposal.workspaces.find((workspace) => workspace.id === id)?.name || id;

  const updateWorkspace = (id: string, patch: Partial<WorkspaceDefinition>) => {
    onChange({
      ...proposal,
      workspaces: proposal.workspaces.map((workspace) =>
        workspace.id === id ? { ...workspace, ...patch } : workspace,
      ),
    });
  };

  const removeWorkspace = (id: string) => {
    const target = proposal.workspaces.find((workspace) => workspace.id === id);
    if (!target || target.type === "architecture" || proposal.workspaces.length <= 1) {
      return;
    }
    const remaining = proposal.workspaces
      .filter((workspace) => workspace.id !== id)
      .map((workspace) => ({
        ...workspace,
        dependencies: workspace.dependencies.filter((dep) => dep !== id),
        relationships: workspace.relationships.filter(
          (relation) => !relation.toLowerCase().includes(target.name.toLowerCase()),
        ),
      }));
    const nodeId = `ws-${id}`;
    onChange({
      ...proposal,
      workspaces: remaining,
      dependencies: proposal.dependencies.filter((dep) => dep.from !== id && dep.to !== id),
      architecture: {
        ...proposal.architecture,
        nodes: proposal.architecture.nodes.filter((node) => node.id !== nodeId),
        edges: proposal.architecture.edges.filter(
          (edge) => edge.from !== nodeId && edge.to !== nodeId,
        ),
      },
    });
  };

  const addWorkspace = () => {
    const blank = createBlankWorkspace(proposal.workspaces.map((workspace) => workspace.id));
    onChange({
      ...proposal,
      workspaces: [...proposal.workspaces, { ...blank, name: "New workspace" }],
    });
  };

  const changeType = (workspace: WorkspaceDefinition, type: WorkspaceType) => {
    const used = new Set(
      proposal.workspaces
        .filter((item) => item.id !== workspace.id)
        .map((item) => item.id),
    );
    let id = workspace.id;
    if (workspace.id === "new-workspace" || workspace.id === workspace.type) {
      const base: string = type;
      if (!used.has(base)) {
        id = base;
      } else {
        let n = 2;
        while (used.has(`${base}-${n}`)) n += 1;
        id = `${base}-${n}`;
      }
    }
    onChange({
      ...proposal,
      workspaces: proposal.workspaces.map((item) =>
        item.id === workspace.id ? { ...item, id, type } : item,
      ),
      dependencies: proposal.dependencies.map((dep) => ({
        ...dep,
        from: dep.from === workspace.id ? id : dep.from,
        to: dep.to === workspace.id ? id : dep.to,
      })),
    });
  };

  const submitRefine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = refinePrompt.trim();
    if (!prompt || refining) return;
    setRefining(true);
    setRefineError("");
    setRefineNote("");
    try {
      const result = await onRefine(prompt);
      onChange(result.proposal);
      setRefinePrompt("");
      setRefineNote(result.note);
    } catch (cause) {
      setRefineError(
        cause instanceof Error ? cause.message : "Could not refine the plan. Try again.",
      );
    } finally {
      setRefining(false);
    }
  };

  const researchLive = proposal.research.status === "live";
  const researchLabel = researchLive
    ? "Live sources checked"
    : proposal.research.status === "none"
      ? "Search returned no matches"
      : "No live sources";
  const nodeNames = new Map(proposal.architecture.nodes.map((node) => [node.id, node.name]));
  const tech = proposal.understanding;

  return (
    <div className="plan-view">
      {error && (
        <p className="plan-alert" role="alert">
          <Icon name="alert" size={14} />
          {error}
        </p>
      )}

      <section className="plan-block plan-head">
        <div className="plan-name-field">
          <label className="form-label" htmlFor="plan-project-name">
            Project name
          </label>
          <input
            id="plan-project-name"
            className="form-input"
            type="text"
            value={proposal.name}
            maxLength={60}
            onChange={(event) => onChange({ ...proposal, name: event.target.value })}
          />
        </div>
        <div className="plan-badges">
          <span className="plan-badge">{proposal.category}</span>
          <span className={cx("plan-badge", proposal.engine.mode === "model" ? "is-model" : "is-local")}>
            <Icon name="spark" size={12} />
            {proposal.engine.label}
          </span>
          <span className={cx("plan-badge", researchLive && "is-live")}>
            <Icon name="globe" size={12} />
            {researchLabel}
          </span>
        </div>
        <p className="plan-engine-note">{proposal.engine.note}</p>
      </section>

      {tech.followUps.length > 0 && (
        <section className="plan-block plan-followups" aria-labelledby="plan-followups-title">
          <h3 id="plan-followups-title">A few details would improve this plan</h3>
          <p>These answers change the architecture. You can answer now or skip and edit later.</p>
          <ul>
            {tech.followUps.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
          <label className="form-label" htmlFor="plan-followup-answers">
            Your answers <span className="form-optional">Optional</span>
          </label>
          <textarea
            id="plan-followup-answers"
            className="form-textarea"
            rows={3}
            value={answers}
            placeholder="Answer in a sentence or two…"
            onChange={(event) => setAnswers(event.target.value)}
          />
          <button
            type="button"
            className="button button-ghost btn-sm"
            disabled={answers.trim().length < 2}
            onClick={() => onReplan(answers.trim())}
          >
            Update plan with answers
            <Icon name="arrow-right" size={14} />
          </button>
        </section>
      )}

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Understanding</h3>
          <span className="mono-label">WHAT MIND HEARD</span>
        </div>
        <p className="plan-summary">{tech.summary}</p>
        <div className="plan-grid">
          <PlanList title="Core functionality" items={tech.coreFunctionality} />
          <PlanList title="Functional requirements" items={tech.functional} />
          <PlanList title="Non-functional requirements" items={tech.nonFunctional} />
          <PlanList title="Data" items={tech.data} />
          <PlanList title="Security" items={tech.security} />
          <PlanList title="Integrations" items={tech.integrations} />
          <PlanList title="Infrastructure" items={tech.infrastructure} />
          <PlanList title="Scalability" items={tech.scalability} />
        </div>
      </section>

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Architecture overview</h3>
          <span className="mono-label">
            {proposal.architecture.nodes.length} COMPONENTS · {proposal.architecture.edges.length} CONNECTIONS
          </span>
        </div>
        <p className="plan-summary">{proposal.architecture.summary}</p>
        <div className="plan-arch">
          <div className="plan-arch-preview" aria-hidden="true">
            <MiniArchitecture
              items={proposal.architecture.nodes}
              edges={proposal.architecture.edges}
            />
          </div>
          <div className="plan-arch-copy">
            <h4>Components</h4>
            <ul className="plan-components">
              {proposal.architecture.nodes.map((node) => (
                <li key={node.id}>
                  <strong>{node.name}</strong>
                  <span>{node.description}</span>
                </li>
              ))}
            </ul>
            {proposal.architecture.edges.length > 0 && (
              <>
                <h4>Connections</h4>
                <ul className="plan-connections">
                  {proposal.architecture.edges.map((edge) => (
                    <li key={edge.id}>
                      {nodeNames.get(edge.from) ?? edge.from} → {nodeNames.get(edge.to) ?? edge.to}
                      {edge.label ? ` · ${edge.label}` : ""}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Proposed workspaces</h3>
          <button type="button" className="button button-ghost btn-sm plan-add-ws" onClick={addWorkspace}>
            <Icon name="plus" size={14} />
            Add workspace
          </button>
        </div>
        <p className="plan-hint">
          Rename, retype, rewrite, add, or remove workspaces. Every workspace opens as a real tab after creation.
        </p>
        <div className="plan-workspaces">
          {proposal.workspaces.map((workspace, index) => (
            <article key={workspace.id} className="plan-ws">
              <div className="plan-ws-head">
                <span className="plan-ws-index">{String(index + 1).padStart(2, "0")}</span>
                <input
                  className="form-input plan-ws-name"
                  type="text"
                  value={workspace.name}
                  maxLength={60}
                  aria-label={`Workspace ${index + 1} name`}
                  onChange={(event) => updateWorkspace(workspace.id, { name: event.target.value })}
                />
                <div className="mws-select plan-ws-type">
                  <select
                    aria-label={`${workspace.name || "Workspace"} type`}
                    value={workspace.type}
                    onChange={(event) => changeType(workspace, event.target.value as WorkspaceType)}
                  >
                    {WORKSPACE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {WORKSPACE_TYPE_META[type].label}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron-down" size={13} />
                </div>
                <button
                  type="button"
                  className="icon-button plan-ws-remove"
                  aria-label={`Remove ${workspace.name || "workspace"}`}
                  disabled={workspace.type === "architecture" || proposal.workspaces.length <= 1}
                  title={
                    workspace.type === "architecture"
                      ? "The Architecture workspace is required."
                      : "Remove workspace"
                  }
                  onClick={() => removeWorkspace(workspace.id)}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
              <textarea
                className="form-textarea plan-ws-desc"
                rows={2}
                value={workspace.description}
                maxLength={600}
                aria-label={`${workspace.name || "Workspace"} description`}
                onChange={(event) =>
                  updateWorkspace(workspace.id, { description: event.target.value })
                }
              />
              <div className="plan-ws-meta">
                {workspace.requiredComponents.length > 0 && (
                  <div>
                    <span className="mono-label">COMPONENTS</span>
                    <div className="plan-chips">
                      {workspace.requiredComponents.map((component) => (
                        <span key={component}>{component}</span>
                      ))}
                    </div>
                  </div>
                )}
                {workspace.dependencies.length > 0 && (
                  <div>
                    <span className="mono-label">DEPENDS ON</span>
                    <div className="plan-chips">
                      {workspace.dependencies.map((dep) => (
                        <span key={dep}>{nameOf(dep)}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {workspace.initialData.sections.length > 0 && (
                <details className="plan-ws-details">
                  <summary>
                    Initial data · {workspace.initialData.sections.length}{" "}
                    {workspace.initialData.sections.length === 1 ? "section" : "sections"}
                  </summary>
                  <div className="plan-ws-details-body">
                    {workspace.initialData.sections.map((section) => (
                      <div key={section.id} className="plan-ws-section">
                        <strong>{section.title}</strong>
                        {section.body && <p>{section.body}</p>}
                        {section.items.length > 0 && (
                          <ul>
                            {section.items.map((item, i) => (
                              <li key={`${section.id}-${i}`}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                    {workspace.initialData.facts.length > 0 && (
                      <dl className="plan-ws-facts">
                        {workspace.initialData.facts.map((fact) => (
                          <div key={fact.key}>
                            <dt>{fact.key}</dt>
                            <dd>{fact.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                </details>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Suggested technologies</h3>
          <span className="mono-label">{proposal.technologies.length} CHOICES</span>
        </div>
        <ul className="plan-tech">
          {proposal.technologies.map((technology) => (
            <li key={technology.name}>
              <div>
                <strong>{technology.name}</strong>
                <span>{technology.role}</span>
              </div>
              <p>{technology.reason}</p>
            </li>
          ))}
        </ul>
        {proposal.dependencies.length > 0 && (
          <>
            <h4>Workspace dependencies</h4>
            <ul className="plan-deps">
              {proposal.dependencies.map((dep, index) => (
                <li key={`${dep.from}-${dep.to}-${index}`}>
                  <strong>{nameOf(dep.from)}</strong> → <strong>{nameOf(dep.to)}</strong>
                  {dep.note ? ` · ${dep.note}` : ""}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Real-world references</h3>
          <span className={cx("plan-badge", researchLive && "is-live")}>{researchLabel}</span>
        </div>
        <p className="plan-research-summary">
          <Icon name="globe" size={14} />
          <span>{proposal.research.summary}</span>
        </p>
        {proposal.research.queries.length > 0 && (
          <p className="plan-queries">
            Searches: {proposal.research.queries.map((query) => `“${query}”`).join(" · ")}
          </p>
        )}
        {proposal.research.references.length > 0 ? (
          <div className="plan-refs">
            {proposal.research.references.map((ref) => (
              <article key={ref.id} className="plan-ref">
                <div className="plan-ref-head">
                  <span className="plan-ref-source">
                    {ref.source === "github" ? "GITHUB REPOSITORY" : "OFFICIAL DOCS"}
                  </span>
                  <a
                    className="plan-ref-title"
                    href={ref.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {ref.title}
                    <Icon name="external" size={12} />
                  </a>
                </div>
                {ref.meta && <span className="plan-ref-meta">{ref.meta}</span>}
                <dl>
                  <div>
                    <dt>Pattern</dt>
                    <dd>{ref.pattern}</dd>
                  </div>
                  <div>
                    <dt>Why it applies</dt>
                    <dd>{ref.why}</dd>
                  </div>
                  <div>
                    <dt>Limits and trade-offs</dt>
                    <dd>
                      <ul>
                        {ref.limitations.map((limit, index) => (
                          <li key={index}>{limit}</li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <p className="plan-refs-empty">
            No references are shown because live research did not return verified sources. Nothing is invented to fill the gap.
          </p>
        )}
      </section>

      <section className="plan-block plan-refine">
        <div className="plan-block-head">
          <h3>Refine this plan</h3>
          <span className="mono-label">PLAIN LANGUAGE</span>
        </div>
        <p className="plan-hint">
          Ask for a change in your own words. For example: “Add a monitoring workspace that tracks uptime and error rates and connect it to infrastructure.”
        </p>
        <form className="plan-refine-form" onSubmit={submitRefine} noValidate>
          <input
            className="form-input"
            type="text"
            value={refinePrompt}
            placeholder="Add a monitoring workspace and connect it to infrastructure"
            aria-label="Describe a change to the plan"
            disabled={refining}
            onChange={(event) => setRefinePrompt(event.target.value)}
          />
          <button
            type="submit"
            className="button button-light btn-sm"
            disabled={refining || refinePrompt.trim().length < 3}
          >
            {refining ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Refining…
              </>
            ) : (
              <>
                Refine plan
                <Icon name="arrow-right" size={14} />
              </>
            )}
          </button>
        </form>
        {refineError && (
          <p className="field-error" role="alert">
            {refineError}
          </p>
        )}
        {refineNote && (
          <p className="plan-refine-note" role="status">
            <Icon name="check" size={13} />
            {refineNote}
          </p>
        )}
      </section>
    </div>
  );
}
