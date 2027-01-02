import type {
  DatabaseSchema,
  ProjectPlan,
  SchemaColumn,
  SchemaColumnType,
  SchemaRelationship,
  SchemaTable,
} from "@/lib/types";

export const SCHEMA_COLUMN_TYPES: SchemaColumnType[] = [
  "UUID",
  "VARCHAR",
  "TEXT",
  "INTEGER",
  "BIGINT",
  "BOOLEAN",
  "TIMESTAMP",
  "DATE",
  "DECIMAL",
  "JSON",
  "SERIAL",
];

export const SQL_TYPE: Record<SchemaColumnType, string> = {
  UUID: "UUID",
  VARCHAR: "VARCHAR(255)",
  TEXT: "TEXT",
  INTEGER: "INTEGER",
  BIGINT: "BIGINT",
  BOOLEAN: "BOOLEAN",
  TIMESTAMP: "TIMESTAMP",
  DATE: "DATE",
  DECIMAL: "NUMERIC(12,2)",
  JSON: "JSONB",
  SERIAL: "SERIAL",
};

function slugIdent(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "item"
  );
}

function singular(value: string): string {
  const lower = value.toLowerCase();
  if (lower.endsWith("ies")) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("ses") || lower.endsWith("xes")) return lower.slice(0, -2);
  if (lower.endsWith("s") && !lower.endsWith("ss")) return lower.slice(0, -1);
  return lower;
}

const SHORT_TABLES: Record<string, string> = {
  org: "organizations",
  organization: "organizations",
  user: "users",
  account: "accounts",
  member: "memberships",
  project: "projects",
  task: "tasks",
};

function inferType(name: string, index: number): SchemaColumnType {
  const lower = name.toLowerCase();
  if (index === 0 && lower === "id") return "UUID";
  if (lower.endsWith("_id") || lower === "id") return "UUID";
  if (
    lower.endsWith("_at") ||
    lower.endsWith("_date") ||
    lower.endsWith("starts_at") ||
    lower === "date"
  ) {
    return "TIMESTAMP";
  }
  if (lower.endsWith("_cents")) return "INTEGER";
  if (
    lower.endsWith("_count") ||
    lower.endsWith("_bytes") ||
    lower.endsWith("_out") ||
    lower.endsWith("_in") ||
    lower === "attempts" ||
    lower === "tokens" ||
    lower === "dimensions" ||
    lower === "replicas" ||
    lower === "pool" ||
    lower === "seats" ||
    lower === "quota"
  ) {
    return "INTEGER";
  }
  if (
    lower === "description" ||
    lower === "body" ||
    lower === "summary" ||
    lower === "notes" ||
    lower === "scopes" ||
    lower === "metadata"
  ) {
    return "TEXT";
  }
  if (lower === "config" || lower === "payload" || lower === "settings") {
    return "JSON";
  }
  if (lower.startsWith("is_") || lower.startsWith("has_") || lower === "enabled") {
    return "BOOLEAN";
  }
  if (lower.endsWith("_price") || lower.endsWith("_rate")) return "DECIMAL";
  return "VARCHAR";
}

function makeColumn(
  tableId: string,
  name: string,
  index: number,
): SchemaColumn {
  const clean = slugIdent(name);
  const isPrimary = index === 0 && clean === "id";
  return {
    id: `col-${tableId}-${clean}`,
    name: clean,
    type: inferType(clean, index),
    primaryKey: isPrimary,
    foreignKey: false,
    nullable: !isPrimary,
    unique: false,
    defaultValue: "",
  };
}

/**
 * Build a visual schema from the older table summary. Existing projects keep
 * working because their plan tables are converted on load.
 */
export function deriveSchema(plan: ProjectPlan): DatabaseSchema {
  const tables: SchemaTable[] = [];
  const relationships: SchemaRelationship[] = [];
  const planTables = Array.isArray(plan?.tables) ? plan.tables : [];

  planTables.forEach((spec, tableIndex) => {
    const rawSpec = spec as unknown as {
      name?: unknown;
      columns?: unknown;
      fields?: unknown;
    };
    const name = typeof rawSpec?.name === "string" && rawSpec.name.trim() ? rawSpec.name : `table_${tableIndex + 1}`;
    const rawCols = Array.isArray(rawSpec?.columns)
      ? rawSpec.columns
      : Array.isArray(rawSpec?.fields)
        ? rawSpec.fields
        : [];
    const tableId = `tbl-${slugIdent(name)}`;
    const columns = rawCols
      .filter((col): col is string => typeof col === "string" && col.trim().length > 0)
      .map((column, index) => makeColumn(tableId, column, index));
    tables.push({
      id: tableId,
      name: slugIdent(name),
      x: (tableIndex % 3) * 340,
      y: Math.floor(tableIndex / 3) * 330,
      columns,
    });
  });

  const byName = new Map<string, SchemaTable>();
  const bySingular = new Map<string, SchemaTable>();
  tables.forEach((table) => {
    byName.set(table.name.toLowerCase(), table);
    bySingular.set(singular(table.name), table);
  });

  tables.forEach((table) => {
    table.columns.forEach((column) => {
      if (!column.name.endsWith("_id") || column.primaryKey) return;
      const base = column.name.slice(0, -3);
      const parent =
        SHORT_TABLES[base] !== undefined
          ? byName.get(SHORT_TABLES[base])
          : byName.get(base) ??
            byName.get(`${base}s`) ??
            byName.get(`${base}es`) ??
            bySingular.get(base);
      if (!parent || parent.id === table.id) return;
      const parentHasId = parent.columns.some((entry) => entry.primaryKey);
      if (!parentHasId) return;
      column.foreignKey = true;
      relationships.push({
        id: `rel-${table.id}-${column.id}`,
        parentTableId: parent.id,
        childTableId: table.id,
        childColumnId: column.id,
        cardinality: "1:N",
      });
    });
  });

  return { tables, relationships };
}

export function normalizeSchema(schema: DatabaseSchema): DatabaseSchema {
  const rawTables = Array.isArray(schema?.tables) ? schema.tables : [];
  const rawRels = Array.isArray(schema?.relationships) ? schema.relationships : [];
  return {
    tables: rawTables.map((table) => ({
      ...table,
      columns: (Array.isArray(table.columns) ? table.columns : []).map((column) => ({
        ...column,
        defaultValue: column.defaultValue ?? "",
      })),
    })),
    relationships: rawRels.map((relationship) => ({
      ...relationship,
      childColumnId: relationship.childColumnId ?? null,
      cardinality: relationship.cardinality ?? "1:N",
    })),
  };
}

export function uniqueTableName(schema: DatabaseSchema, base = "table"): string {
  const taken = new Set(schema.tables.map((table) => table.name.toLowerCase()));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}

export function uniqueColumnName(columns: SchemaColumn[], base = "column"): string {
  const taken = new Set(columns.map((column) => column.name.toLowerCase()));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}

export function makeColumnId(tableId: string, name: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return `col-${tableId}-${slugIdent(name)}-${random}`;
}

export function createDefaultColumn(
  tableId: string,
  name: string,
  options: Partial<SchemaColumn> = {},
): SchemaColumn {
  return {
    id: makeColumnId(tableId, name),
    name,
    type: "VARCHAR",
    primaryKey: false,
    foreignKey: false,
    nullable: true,
    unique: false,
    defaultValue: "",
    ...options,
  };
}

export function createBlankTable(
  schema: DatabaseSchema,
  name?: string,
  x = 0,
  y = 0,
): SchemaTable {
  const tableId = `tbl-${slugIdent(name ?? "table")}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const tableName = uniqueTableName(schema, name ?? "table");
  return {
    id: tableId,
    name: tableName,
    x,
    y,
    columns: [
      createDefaultColumn(tableId, "id", {
        type: "UUID",
        primaryKey: true,
        nullable: false,
      }),
      createDefaultColumn(tableId, "created_at", {
        type: "TIMESTAMP",
        defaultValue: "now()",
      }),
    ],
  };
}

export function schemaToSql(schema: DatabaseSchema): string {
  const lines: string[] = [];
  const tableById = new Map(schema.tables.map((table) => [table.id, table]));
  lines.push("-- Mind schema export");
  lines.push(`-- ${schema.tables.length} tables, ${schema.relationships.length} relationships`);
  lines.push("");

  const identifiers = new Map<string, string>();
  schema.tables.forEach((table, index) => {
    const clean = slugIdent(table.name);
    identifiers.set(table.id, identifiers.size > 0 && schema.tables.slice(0, index).some((other) => slugIdent(other.name) === clean) ? `${clean}_${index}` : clean);
  });

  schema.tables.forEach((table) => {
    const name = identifiers.get(table.id) ?? slugIdent(table.name);
    lines.push(`CREATE TABLE ${name} (`);
    const defs: string[] = [];
    const seenCols = new Set<string>();
    table.columns.forEach((column, index) => {
      let col = slugIdent(column.name);
      if (seenCols.has(col)) col = `${col}_${index}`;
      seenCols.add(col);
      const parts = [`  ${col}`, SQL_TYPE[column.type] ?? "VARCHAR(255)"];
      if (column.primaryKey) parts.push("PRIMARY KEY");
      if (!column.primaryKey && !column.nullable) parts.push("NOT NULL");
      if (column.unique && !column.primaryKey) parts.push("UNIQUE");
      if (column.defaultValue.trim()) parts.push(`DEFAULT ${column.defaultValue.trim()}`);
      defs.push(parts.join(" "));
    });
    if (defs.length === 0) defs.push("  -- no columns yet");
    lines.push(defs.join(",\n"));
    lines.push(");");
    lines.push("");
  });

  const constraints: string[] = [];
  let count = 0;
  schema.relationships.forEach((relationship) => {
    const parent = tableById.get(relationship.parentTableId);
    const child = tableById.get(relationship.childTableId);
    if (!parent || !child) return;
    const parentName = identifiers.get(parent.id) ?? slugIdent(parent.name);
    const childName = identifiers.get(child.id) ?? slugIdent(child.name);
    const parentIdCol =
      parent.columns.find((column) => column.primaryKey) ?? parent.columns[0];
    const childCol = relationship.childColumnId
      ? child.columns.find((column) => column.id === relationship.childColumnId)
      : null;
    if (!childCol) {
      constraints.push(
        `-- ${parentName} ${relationship.cardinality} ${childName}: no child column selected`,
      );
      return;
    }
    count += 1;
    const parentColName = slugIdent(parentIdCol?.name ?? "id");
    const name = `fk_${childName}_${slugIdent(childCol.name)}_${count}`;
    constraints.push(
      `ALTER TABLE ${childName} ADD CONSTRAINT ${name} FOREIGN KEY (${slugIdent(
        childCol.name,
      )}) REFERENCES ${parentName} (${parentColName});`,
    );
  });

  if (constraints.length > 0) {
    lines.push("-- Relationships");
    lines.push(...constraints);
    lines.push("");
  }

  return lines.join("\n");
}
