"use client";

import { useId } from "react";
import { motion } from "motion/react";
import { Icon } from "@/components/icon";
import { cx, EASE_OUT } from "@/components/ui";
import { formatRelative } from "@/lib/format";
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

      <div className="mws-insp-foot">
        <button type="button" className="mws-danger-link" onClick={onDeleteSelection}>
          <Icon name="trash" size={14} />
          Delete component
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
