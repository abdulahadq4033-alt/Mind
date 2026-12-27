"use client";

import { useId } from "react";
import { motion } from "motion/react";
import { Icon } from "@/components/icon";
import { cx, EASE_OUT } from "@/components/ui";
import {
  SCHEMA_COLUMN_TYPES,
  createDefaultColumn,
  uniqueColumnName,
} from "@/lib/schema";
import type {
  DatabaseSchema,
  RelationCardinality,
  SchemaColumn,
  SchemaRelationship,
  SchemaTable,
} from "@/lib/types";

export type DbSelection =
  | { kind: "table"; id: string }
  | { kind: "relationship"; id: string }
  | null;

type SchemaChange = (
  updater: (schema: DatabaseSchema) => DatabaseSchema,
  historyKey?: string,
) => void;

const CARDINALITIES: Array<{
  value: RelationCardinality;
  label: string;
  hint: string;
}> = [
  { value: "1:1", label: "1:1", hint: "One-to-one" },
  { value: "1:N", label: "1:N", hint: "One-to-many" },
  { value: "N:M", label: "N:M", hint: "Many-to-many" },
];

export function mapTables(
  schema: DatabaseSchema,
  updater: (tables: SchemaTable[]) => SchemaTable[],
): DatabaseSchema {
  return { ...schema, tables: updater(schema.tables) };
}

function updateTable(
  schema: DatabaseSchema,
  tableId: string,
  updater: (table: SchemaTable) => SchemaTable,
): DatabaseSchema {
  return mapTables(schema, (tables) =>
    tables.map((table) => (table.id === tableId ? updater(table) : table)),
  );
}

export function DatabaseInspector({
  schema,
  selection,
  onCollapse,
  onChange,
  onSelect,
}: {
  schema: DatabaseSchema;
  selection: DbSelection;
  onCollapse: () => void;
  onChange: SchemaChange;
  onSelect: (selection: DbSelection) => void;
}) {
  const baseId = useId();

  if (!selection) return null;

  if (selection.kind === "table") {
    const table = schema.tables.find((entry) => entry.id === selection.id);
    if (!table) return null;
    return (
      <InspectorFrame
        title={`TABLE / ${table.name || "UNTITLED"}`}
        label="Table inspector"
        onCollapse={onCollapse}
      >
        <TableInspector
          table={table}
          schema={schema}
          baseId={baseId}
          onChange={onChange}
          onSelect={onSelect}
        />
      </InspectorFrame>
    );
  }

  const relationship = schema.relationships.find(
    (entry) => entry.id === selection.id,
  );
  if (!relationship) return null;
  const parent = schema.tables.find(
    (entry) => entry.id === relationship.parentTableId,
  );
  const child = schema.tables.find(
    (entry) => entry.id === relationship.childTableId,
  );
  if (!parent || !child) return null;

  return (
    <InspectorFrame
      title="RELATIONSHIP"
      label="Relationship inspector"
      onCollapse={onCollapse}
    >
      <RelationshipInspector
        relationship={relationship}
        parent={parent}
        child={child}
        baseId={baseId}
        onChange={onChange}
        onSelect={onSelect}
      />
    </InspectorFrame>
  );
}

function InspectorFrame({
  title,
  label,
  onCollapse,
  children,
}: {
  title: string;
  label: string;
  onCollapse: () => void;
  children: React.ReactNode;
}) {
  return (
    <motion.aside
      className="mws-inspector mws-dbi"
      aria-label={label}
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.24, ease: EASE_OUT }}
    >
      <div className="mws-insp-top">
        <span className="mono-label">{title}</span>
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
      </div>
      {children}
    </motion.aside>
  );
}

function TableInspector({
  table,
  schema,
  baseId,
  onChange,
  onSelect,
}: {
  table: SchemaTable;
  schema: DatabaseSchema;
  baseId: string;
  onChange: SchemaChange;
  onSelect: (selection: DbSelection) => void;
}) {
  const patchTable = (
    updater: (table: SchemaTable) => SchemaTable,
    historyKey?: string,
  ) => {
    onChange(
      (current) => updateTable(current, table.id, updater),
      historyKey,
    );
  };

  const patchColumn = (
    columnId: string,
    updater: (column: SchemaColumn) => SchemaColumn,
    historyKey?: string,
  ) => {
    patchTable(
      (current) => ({
        ...current,
        columns: current.columns.map((column) =>
          column.id === columnId ? updater(column) : column,
        ),
      }),
      historyKey,
    );
  };

  const addColumn = () => {
    patchTable((current) => ({
      ...current,
      columns: [
        ...current.columns,
        createDefaultColumn(
          current.id,
          uniqueColumnName(current.columns, "column"),
        ),
      ],
    }));
  };

  const removeColumn = (columnId: string) => {
    onChange((current) => {
      const nextTables = current.tables.map((entry) =>
        entry.id !== table.id
          ? entry
          : {
              ...entry,
              columns: entry.columns.filter((column) => column.id !== columnId),
            },
      );
      const nextRelationships = current.relationships.map((relationship) =>
        relationship.childTableId === table.id &&
        relationship.childColumnId === columnId
          ? { ...relationship, childColumnId: null }
          : relationship,
      );
      return { tables: nextTables, relationships: nextRelationships };
    });
  };

  const removeTable = () => {
    onChange((current) => ({
      tables: current.tables.filter((entry) => entry.id !== table.id),
      relationships: current.relationships.filter(
        (relationship) =>
          relationship.parentTableId !== table.id &&
          relationship.childTableId !== table.id,
      ),
    }));
    onSelect(null);
  };

  return (
    <div className="mws-insp-body mws-dbi-body">
      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-table-name`}>
          Table name
        </label>
        <input
          id={`${baseId}-table-name`}
          className="mws-insp-name is-compact"
          type="text"
          value={table.name}
          maxLength={48}
          spellCheck={false}
          autoComplete="off"
          placeholder="table_name"
          onChange={(event) =>
            patchTable(
              (current) => ({ ...current, name: event.target.value }),
              `dbtable:${table.id}:name`,
            )
          }
        />
      </div>

      <section className="mws-insp-section">
        <div className="mws-insp-section-head">
          <span className="mono-label">
            COLUMNS <i className="mws-dbi-count">{table.columns.length}</i>
          </span>
          <button type="button" className="mws-insp-add" onClick={addColumn}>
            <Icon name="plus" size={12} />
            Add column
          </button>
        </div>

        {table.columns.length === 0 ? (
          <p className="mws-conn-empty">No columns yet. Add the first column.</p>
        ) : (
          <div className="mws-dbi-cols">
            {table.columns.map((column) => (
              <div className="mws-dbi-col" key={column.id}>
                <div className="mws-dbi-col-top">
                  <button
                    type="button"
                    className={cx("mws-dbi-toggle", column.primaryKey && "is-active")}
                    aria-label={`Primary key: ${column.name || "column"}`}
                    aria-pressed={column.primaryKey}
                    title="Primary key"
                    onClick={() =>
                      patchColumn(column.id, (current) => {
                        const next = !current.primaryKey;
                        return {
                          ...current,
                          primaryKey: next,
                          nullable: next ? false : current.nullable,
                        };
                      })
                    }
                  >
                    <Icon name="key" size={12} />
                  </button>
                  <button
                    type="button"
                    className={cx("mws-dbi-toggle", column.foreignKey && "is-active")}
                    aria-label={`Foreign key: ${column.name || "column"}`}
                    aria-pressed={column.foreignKey}
                    title="Foreign key"
                    onClick={() =>
                      patchColumn(column.id, (current) => ({
                        ...current,
                        foreignKey: !current.foreignKey,
                      }))
                    }
                  >
                    <Icon name="relation" size={12} />
                  </button>
                  <input
                    className="mws-dbi-input"
                    type="text"
                    value={column.name}
                    maxLength={48}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label="Column name"
                    placeholder="column_name"
                    onChange={(event) =>
                      patchColumn(
                        column.id,
                        (current) => ({
                          ...current,
                          name: event.target.value,
                        }),
                        `dbcol:${column.id}:name`,
                      )
                    }
                  />
                  <button
                    type="button"
                    className="mws-dbi-remove"
                    aria-label={`Remove column ${column.name || "unnamed"}`}
                    title="Remove column"
                    onClick={() => removeColumn(column.id)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>

                <div className="mws-dbi-col-mid">
                  <select
                    className="mws-dbi-select"
                    value={column.type}
                    aria-label={`Data type for ${column.name || "column"}`}
                    onChange={(event) =>
                      patchColumn(column.id, (current) => ({
                        ...current,
                        type: event.target
                          .value as SchemaColumn["type"],
                      }))
                    }
                  >
                    {SCHEMA_COLUMN_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={cx("mws-dbi-chip", column.nullable && "is-active")}
                    aria-label={`Nullable: ${column.name || "column"}`}
                    aria-pressed={column.nullable}
                    title="Nullable"
                    onClick={() =>
                      patchColumn(column.id, (current) => ({
                        ...current,
                        nullable: current.primaryKey ? false : !current.nullable,
                      }))
                    }
                  >
                    NULL
                  </button>
                  <button
                    type="button"
                    className={cx("mws-dbi-chip", column.unique && "is-active")}
                    aria-label={`Unique: ${column.name || "column"}`}
                    aria-pressed={column.unique}
                    title="Unique constraint"
                    onClick={() =>
                      patchColumn(column.id, (current) => ({
                        ...current,
                        unique: !current.unique,
                      }))
                    }
                  >
                    UNIQUE
                  </button>
                </div>

                <input
                  className="mws-dbi-input is-default"
                  type="text"
                  value={column.defaultValue}
                  maxLength={64}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label={`Default value for ${column.name || "column"}`}
                  placeholder="Default value (optional)"
                  onChange={(event) =>
                    patchColumn(
                      column.id,
                      (current) => ({
                        ...current,
                        defaultValue: event.target.value,
                      }),
                      `dbcol:${column.id}:default`,
                    )
                  }
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="mws-insp-foot">
        <button type="button" className="mws-danger-link" onClick={removeTable}>
          <Icon name="trash" size={14} />
          Delete table
        </button>
      </div>
    </div>
  );
}

function RelationshipInspector({
  relationship,
  parent,
  child,
  baseId,
  onChange,
  onSelect,
}: {
  relationship: SchemaRelationship;
  parent: SchemaTable;
  child: SchemaTable;
  baseId: string;
  onChange: SchemaChange;
  onSelect: (selection: DbSelection) => void;
}) {
  const patchRelationship = (
    updater: (relationship: SchemaRelationship) => SchemaRelationship,
  ) => {
    onChange((current) => ({
      ...current,
      relationships: current.relationships.map((entry) =>
        entry.id === relationship.id ? updater(entry) : entry,
      ),
    }));
  };

  const setForeignKeyColumn = (columnId: string) => {
    const nextColumnId = columnId || null;
    const previousColumnId = relationship.childColumnId;
    onChange((current) => {
      const nextRelationships = current.relationships.map((entry) =>
        entry.id === relationship.id
          ? { ...entry, childColumnId: nextColumnId }
          : entry,
      );
      const nextTables = current.tables.map((table) => {
        if (table.id !== child.id) return table;
        return {
          ...table,
          columns: table.columns.map((column) => {
            if (column.id === nextColumnId) {
              return { ...column, foreignKey: true };
            }
            if (
              column.id === previousColumnId &&
              previousColumnId !== nextColumnId &&
              !nextRelationships.some(
                (entry) =>
                  entry.childTableId === child.id &&
                  entry.childColumnId === column.id &&
                  entry.id !== relationship.id,
              )
            ) {
              return { ...column, foreignKey: false };
            }
            return column;
          }),
        };
      });
      return { tables: nextTables, relationships: nextRelationships };
    });
  };

  const removeRelationship = () => {
    onChange((current) => {
      const nextRelationships = current.relationships.filter(
        (entry) => entry.id !== relationship.id,
      );
      const nextTables = current.tables.map((table) => {
        if (table.id !== child.id || !relationship.childColumnId) return table;
        const columnId = relationship.childColumnId;
        const stillReferenced = nextRelationships.some(
          (entry) =>
            entry.childTableId === child.id && entry.childColumnId === columnId,
        );
        if (stillReferenced) return table;
        return {
          ...table,
          columns: table.columns.map((column) =>
            column.id === columnId ? { ...column, foreignKey: false } : column,
          ),
        };
      });
      return { tables: nextTables, relationships: nextRelationships };
    });
    onSelect(null);
  };

  return (
    <div className="mws-insp-body mws-dbi-body">
      <div className="mws-dbi-rel">
        <span className="mws-dbi-rel-table">
          <Icon name="database" size={13} />
          {parent.name || "untitled"}
        </span>
        <span className="mws-dbi-rel-link" aria-hidden="true">
          <Icon name="relation" size={16} />
        </span>
        <span className="mws-dbi-rel-table">
          <Icon name="database" size={13} />
          {child.name || "untitled"}
        </span>
      </div>

      <div className="mws-insp-field">
        <span className="mws-field-label" id={`${baseId}-card`}>
          Cardinality
        </span>
        <div
          className="mws-dbi-seg"
          role="group"
          aria-labelledby={`${baseId}-card`}
        >
          {CARDINALITIES.map((entry) => (
            <button
              key={entry.value}
              type="button"
              className={cx(
                "mws-dbi-seg-btn",
                relationship.cardinality === entry.value && "is-active",
              )}
              aria-pressed={relationship.cardinality === entry.value}
              title={entry.hint}
              onClick={() =>
                patchRelationship((current) => ({
                  ...current,
                  cardinality: entry.value,
                }))
              }
            >
              {entry.label}
            </button>
          ))}
        </div>
        <p className="field-helper">
          {CARDINALITIES.find(
            (entry) => entry.value === relationship.cardinality,
          )?.hint ?? ""}
          {relationship.cardinality === "N:M"
            ? " — add a join table to resolve it."
            : "."}
        </p>
      </div>

      <div className="mws-insp-field">
        <label className="mws-field-label" htmlFor={`${baseId}-fk`}>
          Foreign key column in {child.name || "child table"}
        </label>
        <div className="mws-select">
          <select
            id={`${baseId}-fk`}
            value={relationship.childColumnId ?? ""}
            onChange={(event) => setForeignKeyColumn(event.target.value)}
          >
            <option value="">None</option>
            {child.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.name || "(unnamed)"} · {column.type}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" size={14} />
        </div>
        <p className="mws-insp-hint">
          {relationship.childColumnId
            ? "This column references the parent table key."
            : "Choose a child column to mark it as a foreign key."}
        </p>
      </div>

      <div className="mws-insp-foot">
        <button
          type="button"
          className="mws-danger-link"
          onClick={removeRelationship}
        >
          <Icon name="trash" size={14} />
          Delete relationship
        </button>
      </div>
    </div>
  );
}
