"use client";

import { useEffect, useId, useState } from "react";
import { motion } from "motion/react";
import { Icon } from "@/components/icon";
import { cx, EASE_OUT } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import {
  CONTEXT_ATTACHMENT_TYPES,
  contextRegistryService,
  type ContextAttachmentItem,
  type ContextAttachmentType,
  type ContextVersionItem,
} from "@/lib/context-registry-service";
import { formatRelative } from "@/lib/format";
import {
  intelligenceService,
  type ArchitectureFindingItem,
  type DatasetSummaryItem,
  type IntelligenceStatus,
  type MLModelSummaryItem,
  type SemanticSearchHit,
} from "@/lib/intelligence-service";
import {
  NODE_META,
  NODE_TYPES,
} from "@/components/workspace/workspace-meta";
import type {
  CanvasComment,
  CanvasGroup,
  CanvasItem,
  CanvasNode,
  CanvasNote,
  Project,
} from "@/lib/types";

type UpdateItem = (
  id: string,
  updater: (item: CanvasItem) => CanvasItem,
  historyKey?: string,
) => void;

function isNode(item: CanvasItem): item is CanvasNode {
  return item.kind === "node";
}

function kindLabel(item: CanvasItem): string {
  switch (item.kind) {
    case "node":
      return `COMPONENT / ${NODE_META[item.type].label.toUpperCase()}`;
    case "text":
      return "TEXT BLOCK";
    case "note":
      return "NOTE";
    case "comment":
      return "COMMENT";
    case "group":
      return "GROUP";
  }
}

function CollapseButton({ onCollapse }: { onCollapse: () => void }) {
  return (
    <button
      type="button"
      className="icon-button mws-insp-collapse"
      onClick={onCollapse}
      aria-label="Collapse inspector"
      data-tip="Collapse inspector"
      data-tip-pos="left"
    >
      <Icon name="panel" size={16} />
    </button>
  );
}

export function WorkspaceInspector({
  project,
  selectedIds,
  onCollapse,
  onSelect,
  onUpdateItem,
  onDeleteSelection,
  onGroupSelection,
}: {
  project: Project;
  selectedIds: string[];
  onCollapse: () => void;
  onSelect: (ids: string[]) => void;
  onUpdateItem: UpdateItem;
  onDeleteSelection: () => void;
  onGroupSelection: () => void;
}) {
  const baseId = useId();
  const selected = project.items.filter((item) => selectedIds.includes(item.id));
  const item = selected.length === 1 ? selected[0] : null;

  const nodeById = new Map<string, CanvasNode>();
  project.items.forEach((entry) => {
    if (entry.kind === "node") nodeById.set(entry.id, entry);
  });

  return (
    <motion.aside
      className="mws-inspector"
      aria-label="Contextual inspector"
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
    >
      <div className="mws-insp-top">
        <span className="mono-label">
          {item
            ? kindLabel(item)
            : selected.length > 1
              ? `SELECTION / ${selected.length} ITEMS`
              : "INSPECTOR"}
        </span>
        <CollapseButton onCollapse={onCollapse} />
      </div>

      {!item && selected.length === 0 && (
        <div className="mws-insp-empty">
          <span className="mws-insp-empty-ico" aria-hidden="true">
            <Icon name="cursor" size={20} />
          </span>
          <h3>Nothing selected.</h3>
          <p>Select a component or note to see its details and connections.</p>
          <div className="mws-insp-facts">
            <span>
              <strong>{project.items.filter((entry) => entry.kind === "node").length}</strong>
              components
            </span>
            <span>
              <strong>{project.edges.length}</strong>
              connections
            </span>
          </div>
          <ProjectIntelligencePanel projectId={project.id} />
        </div>
      )}

      {!item && selected.length > 1 && (
        <div className="mws-insp-body">
          <h3 className="mws-insp-title">{selected.length} items selected</h3>
          <p className="mws-insp-copy">Move them together, group them, or remove them.</p>
          <ul className="mws-insp-multi">
            {selected.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="mws-insp-multi-item"
                  onClick={() => onSelect([entry.id])}
                >
                  <Icon
                    name={
                      entry.kind === "node"
                        ? NODE_META[entry.type].icon
                        : entry.kind === "text"
                          ? "type"
                          : entry.kind === "note"
                            ? "note"
                            : entry.kind === "comment"
                              ? "comment"
                              : "group"
                    }
                    size={14}
                  />
                  <span>
                    {entry.kind === "node"
                      ? entry.name
                      : entry.kind === "text"
                        ? entry.text.slice(0, 34) || "Text block"
                        : entry.kind === "note"
                          ? entry.title
                          : entry.kind === "comment"
                            ? entry.text.slice(0, 34) || "Comment"
                            : entry.title}
                  </span>
                  <Icon name="chevron-right" size={13} />
                </button>
              </li>
            ))}
          </ul>
          <div className="mws-insp-actions">
            <button
              type="button"
              className="button button-ghost btn-sm"
              onClick={onGroupSelection}
            >
              <Icon name="group" size={14} />
              Group selection
            </button>
            <button
              type="button"
              className="mws-danger-link"
              onClick={onDeleteSelection}
            >
              <Icon name="trash" size={14} />
              Delete selection
            </button>
          </div>
        </div>
      )}

      {item && isNode(item) && (
        <NodeInspector
          item={item}
          project={project}
          nodeById={nodeById}
          baseId={baseId}
          onSelect={onSelect}
          onUpdateItem={onUpdateItem}
          onDeleteSelection={onDeleteSelection}
        />
      )}

      {item && item.kind === "text" && (
        <div className="mws-insp-body">
          <textarea
            className="form-textarea mws-insp-textarea"
            rows={6}
            value={item.text}
            aria-label="Text content"
            placeholder="Write a short note for the canvas."
            onChange={(event) =>
              onUpdateItem(
                item.id,
                (current) =>
                  current.kind === "text"
                    ? { ...current, text: event.target.value }
                    : current,
                `text:${item.id}`,
              )
            }
          />
          <p className="mws-insp-hint">Shown directly on the canvas.</p>
          <div className="mws-insp-foot">
            <button
              type="button"
              className="mws-danger-link"
              onClick={onDeleteSelection}
            >
              <Icon name="trash" size={14} />
              Delete text
            </button>
          </div>
        </div>
      )}

      {item && item.kind === "note" && (
        <NoteInspector
          item={item}
          baseId={baseId}
          onUpdateItem={onUpdateItem}
          onDeleteSelection={onDeleteSelection}
        />
      )}

      {item && item.kind === "comment" && (
        <CommentInspector
          item={item}
          baseId={baseId}
          onUpdateItem={onUpdateItem}
          onDeleteSelection={onDeleteSelection}
        />
      )}

      {item && item.kind === "group" && (
        <GroupInspector
          item={item}
          baseId={baseId}
          onUpdateItem={onUpdateItem}
          onDeleteSelection={onDeleteSelection}
        />
      )}
    </motion.aside>
  );
}

function NodeInspector({
  item,
  project,
  nodeById,
  baseId,
  onSelect,
  onUpdateItem,
  onDeleteSelection,
}: {
  item: CanvasNode;
  project: Project;
  nodeById: Map<string, CanvasNode>;
  baseId: string;
  onSelect: (ids: string[]) => void;
  onUpdateItem: UpdateItem;
  onDeleteSelection: () => void;
}) {
  const patch = (
    changes: Partial<Pick<CanvasNode, "name" | "description" | "type">>,
    historyKey?: string,
  ) => {
    onUpdateItem(
      item.id,
      (current) => (current.kind === "node" ? { ...current, ...changes } : current),
      historyKey,
    );
  };

  const setProperties = (
    properties: CanvasNode["properties"],
    historyKey?: string,
  ) => {
    onUpdateItem(
      item.id,
      (current) =>
        current.kind === "node" ? { ...current, properties } : current,
      historyKey,
    );
  };

  const outgoing = project.edges
    .filter((edge) => edge.from === item.id)
    .map((edge) => nodeById.get(edge.to))
    .filter((node): node is CanvasNode => Boolean(node));

  const incoming = project.edges
    .filter((edge) => edge.to === item.id)
    .map((edge) => nodeById.get(edge.from))
    .filter((node): node is CanvasNode => Boolean(node));

  return (
    <div className="mws-insp-body">
      <input
        className="mws-insp-name"
        type="text"
        value={item.name}
        maxLength={48}
        aria-label="Component name"
        onChange={(event) =>
          patch({ name: event.target.value }, `name:${item.id}`)
        }
      />

      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-type`}>
          Type
        </label>
        <div className="mws-select">
          <select
            id={`${baseId}-type`}
            value={item.type}
            onChange={(event) =>
              patch({ type: event.target.value as CanvasNode["type"] })
            }
          >
            {NODE_TYPES.map((meta) => (
              <option key={meta.type} value={meta.type}>
                {meta.label}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" size={14} />
        </div>
      </div>

      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-desc`}>
          Description
        </label>
        <textarea
          id={`${baseId}-desc`}
          className="form-textarea"
          rows={3}
          value={item.description}
          aria-label="Component description"
          placeholder="What does this component own?"
          onChange={(event) =>
            patch({ description: event.target.value }, `desc:${item.id}`)
          }
        />
      </div>

      <section className="mws-insp-section">
        <div className="mws-insp-section-head">
          <span className="mono-label">PROPERTIES</span>
          <button
            type="button"
            className="mws-insp-add"
            onClick={() =>
              setProperties([...item.properties, { key: "Property", value: "" }])
            }
          >
            <Icon name="plus" size={12} />
            Add
          </button>
        </div>
        {item.properties.length === 0 ? (
          <p className="mws-conn-empty">No properties yet.</p>
        ) : (
          <div className="mws-prop-list">
            {item.properties.map((property, index) => (
              <div className="mws-prop-row" key={index}>
                <input
                  className="mws-prop-input is-key"
                  type="text"
                  value={property.key}
                  aria-label={`Property ${index + 1} name`}
                  onChange={(event) =>
                    setProperties(
                      item.properties.map((entry, entryIndex) =>
                        entryIndex === index
                          ? { ...entry, key: event.target.value }
                          : entry,
                      ),
                      `prop:${item.id}:${index}:key`,
                    )
                  }
                />
                <input
                  className="mws-prop-input"
                  type="text"
                  value={property.value}
                  placeholder="Value"
                  aria-label={`Property ${index + 1} value`}
                  onChange={(event) =>
                    setProperties(
                      item.properties.map((entry, entryIndex) =>
                        entryIndex === index
                          ? { ...entry, value: event.target.value }
                          : entry,
                      ),
                      `prop:${item.id}:${index}:value`,
                    )
                  }
                />
                <button
                  type="button"
                  className="mws-prop-remove"
                  onClick={() =>
                    setProperties(
                      item.properties.filter((_, entryIndex) => entryIndex !== index),
                    )
                  }
                  aria-label={`Remove property ${index + 1}`}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {item.config.length > 0 && (
        <section className="mws-insp-section">
          <div className="mws-insp-section-head">
            <span className="mono-label">CONFIGURATION</span>
          </div>
          <dl className="mws-config-list">
            {item.config.map((entry, index) => (
              <div key={`${entry.key}-${index}`}>
                <dt>{entry.key}</dt>
                <dd>{entry.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="mws-insp-section">
        <div className="mws-insp-section-head">
          <span className="mono-label">CONNECTIONS</span>
        </div>
        <div className="mws-conn-group">
          <span className="mws-conn-label">
            Outgoing <i>{outgoing.length}</i>
          </span>
          {outgoing.length === 0 ? (
            <p className="mws-conn-empty">No outgoing connections.</p>
          ) : (
            <ul className="mws-conn-list">
              {outgoing.map((node) => (
                <li key={node.id}>
                  <button
                    type="button"
                    className="mws-conn-item"
                    onClick={() => onSelect([node.id])}
                  >
                    <Icon name={NODE_META[node.type].icon} size={13} />
                    <span>{node.name}</span>
                    <Icon name="arrow-right" size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mws-conn-group">
          <span className="mws-conn-label">
            Incoming <i>{incoming.length}</i>
          </span>
          {incoming.length === 0 ? (
            <p className="mws-conn-empty">No incoming connections.</p>
          ) : (
            <ul className="mws-conn-list">
              {incoming.map((node) => (
                <li key={node.id}>
                  <button
                    type="button"
                    className="mws-conn-item"
                    onClick={() => onSelect([node.id])}
                  >
                    <Icon name={NODE_META[node.type].icon} size={13} />
                    <span>{node.name}</span>
                    <Icon name="arrow-left" size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="mws-insp-section">
        <div className="mws-insp-section-head">
          <span className="mono-label">CONTEXT REGISTRY</span>
        </div>
        <NodeContextRegistryPanel projectId={project.id} nodeId={item.id} />
      </section>

      <div className="mws-insp-foot">
        <button type="button" className="mws-danger-link" onClick={onDeleteSelection}>
          <Icon name="trash" size={14} />
          Delete component
        </button>
      </div>
    </div>
  );
}

function ProjectIntelligencePanel({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const [status, setStatus] = useState<IntelligenceStatus | null>(null);
  const [datasets, setDatasets] = useState<DatasetSummaryItem[]>([]);
  const [models, setModels] = useState<MLModelSummaryItem[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SemanticSearchHit[]>([]);
  const [findings, setFindings] = useState<ArchitectureFindingItem[]>([]);
  const [trainNote, setTrainNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    Promise.all([
      intelligenceService.getStatus(user.id, projectId),
      intelligenceService.listDatasets(user.id, projectId),
      intelligenceService.listModels(user.id, projectId),
    ])
      .then(([st, ds, md]) => {
        if (!active) return;
        setStatus(st);
        setDatasets(ds);
        setModels(md);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
    };
  }, [user?.id, projectId]);

  const handleSearch = async () => {
    if (!user?.id || !query.trim()) return;
    setBusy(true);
    try {
      const res = await intelligenceService.searchCode(user.id, projectId, query.trim());
      setHits(res.results);
    } catch {
      setHits([]);
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyze = async () => {
    if (!user?.id) return;
    setBusy(true);
    try {
      const res = await intelligenceService.analyzeArchitecture(user.id, projectId);
      setFindings(res.findings);
    } catch {
      setFindings([]);
    } finally {
      setBusy(false);
    }
  };

  const handleTrainPromise = async () => {
    if (!user?.id) return;
    setBusy(true);
    setTrainNote("");
    try {
      const res = await intelligenceService.trainPromiseModels(user.id, projectId);
      if (res.trained) {
        setTrainNote(`PROMISE XGBoost trained (F1: ${String(res.xgboost_metrics?.f1 ?? "n/a")})`);
        const md = await intelligenceService.listModels(user.id, projectId);
        setModels(md);
      } else {
        setTrainNote(res.message || "Dataset unavailable.");
      }
    } catch {
      setTrainNote("Training failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mws-insp-section" style={{ width: "100%", textAlign: "left", marginTop: 12 }}>
      <div className="mws-insp-section-head">
        <span className="mono-label">PROJECT INTELLIGENCE</span>
      </div>
      {status ? (
        <div style={{ fontSize: 11.5, opacity: 0.85, display: "flex", flexDirection: "column", gap: 4 }}>
          <span>Indexed files: <strong>{status.indexed_file_count}</strong> ({status.chunk_count} chunks)</span>
          <span>Datasets registered: <strong>{datasets.length}</strong> · Models: <strong>{models.length}</strong></span>
          <span>
            Risk ML: {models.length > 0 ? `${models[0].name} v${models[0].version}` : status.risk_prediction.available ? status.risk_prediction.status : "Unavailable (needs PROMISE or labeled telemetry)"}
          </span>
        </div>
      ) : (
        <p className="mws-conn-empty">Intelligence status unavailable.</p>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <input
          className="mws-input"
          placeholder="Semantic code search…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="mws-insp-add" disabled={busy || !query.trim()} onClick={handleSearch}>
          Search
        </button>
      </div>
      <button type="button" className="mws-insp-add" style={{ marginTop: 6 }} disabled={busy} onClick={handleAnalyze}>
        Run architecture analysis
      </button>
      <button type="button" className="mws-insp-add" style={{ marginTop: 6 }} disabled={busy} onClick={handleTrainPromise}>
        Train PROMISE Defect Model
      </button>
      {trainNote && <p style={{ fontSize: 11, marginTop: 6, opacity: 0.85 }}>{trainNote}</p>}
      {hits.map((h) => (
        <div key={h.chunk_id} style={{ fontSize: 11, marginTop: 6, opacity: 0.85 }}>
          <strong>{h.file_path}</strong>:{h.start_line}-{h.end_line} ({h.score})
        </div>
      ))}
      {findings.map((f, idx) => (
        <div key={idx} style={{ fontSize: 11, marginTop: 6, opacity: 0.85 }}>
          [{f.severity}] {f.component}: {f.description}
        </div>
      ))}
    </section>
  );
}

function NodeContextRegistryPanel({
  projectId,
  nodeId,
}: {
  projectId: string;
  nodeId: string;
}) {
  const { user } = useAuth();
  const [attachments, setAttachments] = useState<ContextAttachmentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<ContextAttachmentType>("specification");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [externalRef, setExternalRef] = useState("");
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Record<string, ContextVersionItem[]>>({});

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setLoading(true);
    setError(null);
    contextRegistryService
      .listNodeAttachments(user.id, projectId, nodeId)
      .then((items) => {
        if (active) setAttachments(items);
      })
      .catch(() => {
        if (active) setAttachments([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, projectId, nodeId]);

  const handleAttach = async () => {
    if (!user?.id || !title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const created = await contextRegistryService.createAttachment(user.id, projectId, {
        node_id: nodeId,
        attachment_type: type,
        title: title.trim(),
        content: content.trim() || undefined,
        external_ref: externalRef.trim() || undefined,
      });
      setAttachments((prev) => [...prev, created]);
      setTitle("");
      setContent("");
      setExternalRef("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not attach context.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (attachmentId: string) => {
    if (!user?.id) return;
    try {
      await contextRegistryService.deleteAttachment(user.id, projectId, attachmentId);
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove attachment.");
    }
  };

  const handleToggleVersions = async (attachmentId: string) => {
    if (!user?.id) return;
    if (versions[attachmentId]) {
      setVersions((prev) => {
        const next = { ...prev };
        delete next[attachmentId];
        return next;
      });
      return;
    }
    try {
      const list = await contextRegistryService.listVersions(user.id, projectId, attachmentId);
      setVersions((prev) => ({ ...prev, [attachmentId]: list }));
    } catch {
      /* Ignore history fetch failure. */
    }
  };

  return (
    <div className="mws-ctx-registry">
      {loading && <p className="mws-conn-empty">Loading attached context…</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      {!loading && attachments.length === 0 && (
        <p className="mws-conn-empty">No typed context attachments yet.</p>
      )}
      {attachments.map((att) => (
        <div key={att.id} className="mws-prop-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <strong style={{ fontSize: 12 }}>{att.title}</strong>
            <span className="mono-label" style={{ fontSize: 10 }}>
              {att.attachment_type} · v{att.version}
            </span>
          </div>
          {att.content && <p style={{ fontSize: 11.5, opacity: 0.85, margin: 0 }}>{att.content}</p>}
          {att.external_ref && <p style={{ fontSize: 11, opacity: 0.7, margin: 0 }}>{att.external_ref}</p>}
          <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
            <button type="button" className="mws-text-action" onClick={() => handleToggleVersions(att.id)}>
              {versions[att.id] ? "Hide history" : "History"}
            </button>
            <button type="button" className="mws-text-action" onClick={() => handleDelete(att.id)}>
              Remove
            </button>
          </div>
          {versions[att.id] && (
            <ul style={{ margin: "4px 0 0", paddingLeft: 14, fontSize: 11, opacity: 0.8 }}>
              {versions[att.id].map((v) => (
                <li key={v.id}>
                  v{v.version} by {v.actor} — {v.reason || "Updated"}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
        <select
          className="mws-input"
          aria-label="Context attachment type"
          value={type}
          onChange={(e) => setType(e.target.value as ContextAttachmentType)}
        >
          {CONTEXT_ATTACHMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          className="mws-input"
          placeholder="Attachment title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="mws-input"
          placeholder="External URL / repo / tool ref (optional)"
          value={externalRef}
          onChange={(e) => setExternalRef(e.target.value)}
        />
        <textarea
          className="mws-textarea"
          rows={2}
          placeholder="Specification, code snippet, or schema notes"
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <button
          type="button"
          className="mws-insp-add"
          disabled={saving || !title.trim()}
          onClick={handleAttach}
        >
          {saving ? "Attaching…" : "+ Attach context"}
        </button>
      </div>
    </div>
  );
}

function NoteInspector({
  item,
  baseId,
  onUpdateItem,
  onDeleteSelection,
}: {
  item: CanvasNote;
  baseId: string;
  onUpdateItem: UpdateItem;
  onDeleteSelection: () => void;
}) {
  const patch = (changes: Partial<Pick<CanvasNote, "title" | "body">>, key: string) =>
    onUpdateItem(
      item.id,
      (current) => (current.kind === "note" ? { ...current, ...changes } : current),
      key,
    );

  return (
    <div className="mws-insp-body">
      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-note-title`}>
          Title
        </label>
        <input
          id={`${baseId}-note-title`}
          className="form-input compact"
          type="text"
          value={item.title}
          maxLength={48}
          onChange={(event) =>
            patch({ title: event.target.value }, `note-title:${item.id}`)
          }
        />
      </div>
      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-note-body`}>
          Note
        </label>
        <textarea
          id={`${baseId}-note-body`}
          className="form-textarea"
          rows={5}
          value={item.body}
          placeholder="Add context for your team."
          onChange={(event) =>
            patch({ body: event.target.value }, `note-body:${item.id}`)
          }
        />
      </div>
      <div className="mws-insp-foot">
        <button type="button" className="mws-danger-link" onClick={onDeleteSelection}>
          <Icon name="trash" size={14} />
          Delete note
        </button>
      </div>
    </div>
  );
}

function CommentInspector({
  item,
  baseId,
  onUpdateItem,
  onDeleteSelection,
}: {
  item: CanvasComment;
  baseId: string;
  onUpdateItem: UpdateItem;
  onDeleteSelection: () => void;
}) {
  const toggleResolved = () =>
    onUpdateItem(item.id, (current) =>
      current.kind === "comment"
        ? { ...current, resolved: !current.resolved }
        : current,
    );

  return (
    <div className="mws-insp-body">
      <div className="mws-comment-meta-row">
        <span className="cc-avatar mws-insp-avatar">
          {item.author
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() ?? "")
            .join("") || "M"}
        </span>
        <span>
          <strong>{item.author}</strong>
          <small>{formatRelative(item.createdAt)}</small>
        </span>
        <span
          className={cx("mws-pin-state", item.resolved && "is-resolved")}
        >
          {item.resolved ? "RESOLVED" : "OPEN"}
        </span>
      </div>
      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-comment`}>
          Comment
        </label>
        <textarea
          id={`${baseId}-comment`}
          className="form-textarea"
          rows={4}
          value={item.text}
          onChange={(event) =>
            onUpdateItem(
              item.id,
              (current) =>
                current.kind === "comment"
                  ? { ...current, text: event.target.value }
                  : current,
              `comment:${item.id}`,
            )
          }
        />
      </div>
      <div className="mws-insp-actions">
        <button
          type="button"
          className="button button-ghost btn-sm"
          onClick={toggleResolved}
        >
          <Icon name="check" size={14} />
          {item.resolved ? "Reopen comment" : "Mark resolved"}
        </button>
        <button type="button" className="mws-danger-link" onClick={onDeleteSelection}>
          <Icon name="trash" size={14} />
          Delete comment
        </button>
      </div>
    </div>
  );
}

function GroupInspector({
  item,
  baseId,
  onUpdateItem,
  onDeleteSelection,
}: {
  item: CanvasGroup;
  baseId: string;
  onUpdateItem: UpdateItem;
  onDeleteSelection: () => void;
}) {
  return (
    <div className="mws-insp-body">
      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-group-title`}>
          Group name
        </label>
        <input
          id={`${baseId}-group-title`}
          className="form-input compact"
          type="text"
          value={item.title}
          maxLength={48}
          onChange={(event) =>
            onUpdateItem(
              item.id,
              (current) =>
                current.kind === "group"
                  ? { ...current, title: event.target.value }
                  : current,
              `group:${item.id}`,
            )
          }
        />
      </div>
      <div className="mws-insp-facts">
        <span>
          <strong>{Math.round(item.w)}</strong>
          wide
        </span>
        <span>
          <strong>{Math.round(item.h)}</strong>
          high
        </span>
      </div>
      <p className="mws-insp-hint">Drag the group label to move the frame.</p>
      <div className="mws-insp-foot">
        <button type="button" className="mws-danger-link" onClick={onDeleteSelection}>
          <Icon name="trash" size={14} />
          Delete group
        </button>
      </div>
    </div>
  );
}
