export type User = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  isDemo?: boolean;
  authProvider?: "demo" | "local" | "supabase";
};

export type ProjectStatus = "Active" | "Planning" | "Review" | "Archived";

export type NodeType =
  | "frontend"
  | "backend"
  | "database"
  | "auth"
  | "api"
  | "infra"
  | "external"
  | "ai";

export type KeyValue = {
  key: string;
  value: string;
};

export type CanvasNode = {
  id: string;
  kind: "node";
  type: NodeType;
  name: string;
  description: string;
  x: number;
  y: number;
  properties: KeyValue[];
  config: KeyValue[];
};

export type CanvasText = {
  id: string;
  kind: "text";
  text: string;
  x: number;
  y: number;
  w: number;
};

export type CanvasNote = {
  id: string;
  kind: "note";
  title: string;
  body: string;
  x: number;
  y: number;
};

export type CanvasComment = {
  id: string;
  kind: "comment";
  text: string;
  author: string;
  createdAt: string;
  resolved: boolean;
  x: number;
  y: number;
};

export type CanvasGroup = {
  id: string;
  kind: "group";
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type CanvasItem =
  | CanvasNode
  | CanvasText
  | CanvasNote
  | CanvasComment
  | CanvasGroup;

export type CanvasEdge = {
  id: string;
  from: string;
  to: string;
  label?: string;
};

export type CanvasViewport = {
  x: number;
  y: number;
  zoom: number;
};

export type EndpointSpec = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  summary: string;
};

export type TableSpec = {
  name: string;
  columns: string[];
};

export type SchemaColumnType =
  | "UUID"
  | "VARCHAR"
  | "TEXT"
  | "INTEGER"
  | "BIGINT"
  | "BOOLEAN"
  | "TIMESTAMP"
  | "DATE"
  | "DECIMAL"
  | "JSON"
  | "SERIAL";

export type SchemaColumn = {
  id: string;
  name: string;
  type: SchemaColumnType;
  primaryKey: boolean;
  foreignKey: boolean;
  nullable: boolean;
  unique: boolean;
  defaultValue: string;
};

export type SchemaTable = {
  id: string;
  name: string;
  x: number;
  y: number;
  columns: SchemaColumn[];
};

export type RelationCardinality = "1:1" | "1:N" | "N:M";

export type SchemaRelationship = {
  id: string;
  parentTableId: string;
  childTableId: string;
  childColumnId: string | null;
  cardinality: RelationCardinality;
};

export type DatabaseSchema = {
  tables: SchemaTable[];
  relationships: SchemaRelationship[];
};

export type PlanFact = {
  label: string;
  value: string;
};

export type DocSection = {
  id: string;
  title: string;
  body: string;
};

export type ProjectPlan = {
  endpoints: EndpointSpec[];
  tables: TableSpec[];
  security: PlanFact[];
  infrastructure: PlanFact[];
  docs: DocSection[];
};

export type Project = {
  id: string;
  name: string;
  description: string;
  templateId: TemplateId;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt?: string;
  items: CanvasItem[];
  edges: CanvasEdge[];
  plan: ProjectPlan;
  viewport?: CanvasViewport;
  schema?: DatabaseSchema;
  schemaViewport?: CanvasViewport;
  category?: string;
  workspaces?: import("@/lib/workspaces").WorkspaceDefinition[];
  planning?: import("@/lib/workspaces").ProjectPlanning;
  openSourceIntegrations?: import("@/lib/opensource/types").OpenSourceIntegration[];
  designImports?: import("@/lib/design/types").DesignIntegration[];
  uiFlows?: import("@/lib/design/flows").UiFlowGraph[];
};

export type TemplateId =
  | "blank"
  | "saas"
  | "ai"
  | "rest-api"
  | "ecommerce"
  | "fullstack";

export type ActivityKind = "architecture" | "schema" | "security" | "planning";

export type Activity = {
  id: string;
  projectId: string;
  projectName: string;
  kind: ActivityKind;
  message: string;
  at: string;
};

export type WorkspaceView =
  | "architecture"
  | "database"
  | "apis"
  | "security"
  | "infrastructure"
  | "documentation"
  | "ai"
  | "auth"
  | "frontend"
  | "testing"
  | "integrations"
  | "monitoring"
  | "custom";

export type CanvasTool =
  | "select"
  | "pan"
  | "add"
  | "connect"
  | "text"
  | "note"
  | "group"
  | "comment";
