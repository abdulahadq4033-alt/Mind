import type { KeyValue, NodeType, CanvasEdge, CanvasNode, EndpointSpec } from "@/lib/types";
import type {
  PlanningProposal,
  WorkspaceDefinition,
  WorkspaceType,
} from "@/lib/workspaces";

/* ------------------------------------------------------------------ */
/* Mind template catalogue (local, versioned, no remote integrations)  */
/* Every template becomes a normal PlanningProposal that passes        */
/* validateProposal and the existing approval flow.                    */
/* ------------------------------------------------------------------ */

export const TEMPLATE_CATALOGUE_VERSION = "1.0.0";

export type TemplateComponent = {
  id: string;
  type: NodeType;
  name: string;
  description: string;
  optional?: boolean;
  properties?: KeyValue[];
};

export type TemplateRelationship = {
  from: string;
  to: string;
  label: string;
};

export type TemplateOption = {
  id: string;
  label: string;
  description: string;
  default: boolean;
  addsComponents: string[];
  extraRequirements?: string[];
  extraSecurity?: string[];
};

export type ProjectTemplate = {
  id: string;
  version: string;
  category: string;
  name: string;
  description: string;
  architectureSummary: string;
  stack: Array<{ name: string; role: string; reason: string }>;
  components: TemplateComponent[];
  relationships: TemplateRelationship[];
  requirements: { functional: string[]; nonFunctional: string[] };
  security: string[];
  endpoints: EndpointSpec[];
  options: TemplateOption[];
  tasks: string[];
};

export const TEMPLATE_CATEGORIES = [
  "Full-stack web application",
  "REST API backend",
  "AI/ML application",
  "RAG application",
  "Microservices architecture",
  "SaaS application",
  "E-commerce platform",
  "Mobile application backend",
] as const;

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "fullstack-web",
    version: "1.0.0",
    category: "Full-stack web application",
    name: "Full-stack web application",
    description:
      "A TypeScript web application with a server-rendered frontend, REST API, relational database, and session authentication.",
    architectureSummary:
      "The browser talks to server routes, which handle authentication and data access through a PostgreSQL database.",
    stack: [
      { name: "Next.js", role: "Frontend & server", reason: "One runtime for UI and server routes." },
      { name: "PostgreSQL", role: "Database", reason: "Relational data with transactions." },
      { name: "Prisma", role: "Data access", reason: "Typed schema and migrations." },
    ],
    components: [
      { id: "web-ui", type: "frontend", name: "Web application", description: "Pages, layouts, and client components." },
      { id: "api", type: "api", name: "API routes", description: "Server handlers for application features." },
      { id: "auth", type: "auth", name: "Authentication", description: "Session cookies, login, and access rules." },
      { id: "db", type: "database", name: "PostgreSQL", description: "Primary application data store." },
      { id: "tests", type: "infra", name: "Test suite", description: "Unit and integration test setup.", optional: true },
      { id: "deploy", type: "infra", name: "Container deployment", description: "Docker image and deployment configuration.", optional: true },
    ],
    relationships: [
      { from: "web-ui", to: "api", label: "calls" },
      { from: "api", to: "auth", label: "verifies identity" },
      { from: "api", to: "db", label: "reads/writes" },
      { from: "deploy", to: "api", label: "hosts" },
    ],
    requirements: {
      functional: ["Users can sign in and manage their own data.", "Core records can be created, listed, updated, and removed."],
      nonFunctional: ["Pages render on fast connections in under two seconds.", "Input is validated on the server before writes."],
    },
    security: ["Use HttpOnly session cookies and CSRF protection.", "Apply ownership checks on every project-scoped request."],
    endpoints: [
      { method: "GET", path: "/api/health", summary: "Service health check." },
      { method: "POST", path: "/api/login", summary: "Create a user session." },
    ],
    options: [
      { id: "include-tests", label: "Include test workspace", description: "Adds the test suite component.", default: false, addsComponents: ["tests"], extraRequirements: ["Automated regression tests cover login and data access."] },
      { id: "include-deploy", label: "Include deployment setup", description: "Adds container deployment and hosting notes.", default: true, addsComponents: ["deploy"] },
    ],
    tasks: ["Set up the application shell and routing.", "Implement authentication and session checks.", "Create the data model and API handlers.", "Add ownership checks and tests."],
  },
  {
    id: "rest-api",
    version: "1.0.0",
    category: "REST API backend",
    name: "REST API backend",
    description:
      "A typed HTTP API service with validation, structured errors, database migrations, and token or session authentication.",
    architectureSummary:
      "Clients call the REST API, which validates requests, checks identity, and reads or writes the database.",
    stack: [
      { name: "FastAPI", role: "Backend framework", reason: "Typed request validation and OpenAPI." },
      { name: "PostgreSQL", role: "Database", reason: "Reliable relational storage." },
      { name: "Alembic", role: "Migrations", reason: "Versioned schema changes." },
    ],
    components: [
      { id: "api", type: "api", name: "REST API", description: "Versioned HTTP endpoints and schemas." },
      { id: "service", type: "backend", name: "Domain service", description: "Business rules and validation." },
      { id: "auth", type: "auth", name: "Authentication", description: "Token or session verification." },
      { id: "db", type: "database", name: "PostgreSQL", description: "Persistent relational storage." },
      { id: "jobs", type: "infra", name: "Background worker", description: "Asynchronous job processing.", optional: true },
      { id: "docs", type: "api", name: "OpenAPI contract", description: "Generated API documentation.", optional: true },
    ],
    relationships: [
      { from: "api", to: "service", label: "routes to" },
      { from: "api", to: "auth", label: "verifies identity" },
      { from: "service", to: "db", label: "reads/writes" },
      { from: "jobs", to: "db", label: "reads/writes" },
    ],
    requirements: {
      functional: ["Expose versioned CRUD endpoints for core resources.", "Return structured error responses."],
      nonFunctional: ["Requests are idempotent where required.", "Database migrations are reproducible."],
    },
    security: ["Reject unauthenticated requests with 401.", "Validate and bound every request field."],
    endpoints: [
      { method: "GET", path: "/api/v1/health", summary: "Service health check." },
      { method: "GET", path: "/api/v1/items", summary: "List items owned by the current user." },
      { method: "POST", path: "/api/v1/items", summary: "Create an item." },
    ],
    options: [
      { id: "include-jobs", label: "Include background worker", description: "Adds asynchronous job processing.", default: false, addsComponents: ["jobs"] },
      { id: "include-docs", label: "Include OpenAPI contract", description: "Adds generated API contract node.", default: true, addsComponents: ["docs"] },
    ],
    tasks: ["Define request and response schemas.", "Implement persistence and migrations.", "Add authentication middleware.", "Write endpoint contract tests."],
  },
  {
    id: "ai-ml-app",
    version: "1.0.0",
    category: "AI/ML application",
    name: "AI/ML application",
    description:
      "An application that runs model inference over user data, with an API layer, model service, and evaluation tasks.",
    architectureSummary:
      "The client sends data to the API. The inference service loads the model and returns predictions with confidence data.",
    stack: [
      { name: "Python", role: "Language", reason: "ML ecosystem support." },
      { name: "FastAPI", role: "API", reason: "Serves inference endpoints." },
      { name: "PyTorch", role: "Model runtime", reason: "Model training and inference." },
    ],
    components: [
      { id: "ui", type: "frontend", name: "Client application", description: "Uploads inputs and shows model results." },
      { id: "api", type: "api", name: "Inference API", description: "Validates input and returns predictions." },
      { id: "model", type: "ai", name: "Model service", description: "Loads models and runs inference." },
      { id: "storage", type: "database", name: "Artifact storage", description: "Stores uploads and model artifacts." },
      { id: "auth", type: "auth", name: "Access control", description: "Restricts inference usage by role.", optional: true },
      { id: "eval", type: "infra", name: "Evaluation pipeline", description: "Scores model quality on a fixed dataset.", optional: true },
    ],
    relationships: [
      { from: "ui", to: "api", label: "calls" },
      { from: "api", to: "model", label: "invokes" },
      { from: "model", to: "storage", label: "reads/writes" },
      { from: "api", to: "auth", label: "verifies identity" },
    ],
    requirements: {
      functional: ["Accept valid input files and return predictions.", "Record model version with each prediction."],
      nonFunctional: ["Inference latency stays within a defined budget.", "Model loading is bounded in memory."],
    },
    security: ["Treat uploaded files as untrusted input.", "Do not expose raw model files to clients."],
    endpoints: [
      { method: "POST", path: "/api/v1/predict", summary: "Run inference on validated input." },
      { method: "GET", path: "/api/v1/models", summary: "List available model versions." },
    ],
    options: [
      { id: "include-auth", label: "Include access control", description: "Restricts who can run inference.", default: true, addsComponents: ["auth"] },
      { id: "include-eval", label: "Include evaluation pipeline", description: "Adds a repeatable model evaluation step.", default: false, addsComponents: ["eval"] },
    ],
    tasks: ["Define input validation rules.", "Load and version the model.", "Add prediction endpoint and error states.", "Create an evaluation dataset."],
  },
  {
    id: "rag-app",
    version: "1.0.0",
    category: "RAG application",
    name: "RAG application",
    description:
      "A retrieval-augmented assistant that ingests documents, embeds chunks, retrieves context, and answers with citations.",
    architectureSummary:
      "Documents flow into the ingestion pipeline and vector store. Questions go to the API, which retrieves chunks and asks the model for a cited answer.",
    stack: [
      { name: "FastAPI", role: "API", reason: "Handles ingestion and chat requests." },
      { name: "PostgreSQL + pgvector", role: "Vector store", reason: "Keeps relational data and embeddings together." },
      { name: "Python", role: "Language", reason: "Embedding and retrieval libraries." },
    ],
    components: [
      { id: "chat-ui", type: "frontend", name: "Chat interface", description: "Question input, answer view, and source citations." },
      { id: "api", type: "api", name: "Assistant API", description: "Ingestion and question endpoints." },
      { id: "ingest", type: "backend", name: "Document ingestion", description: "Parses documents and splits text into chunks." },
      { id: "embed", type: "ai", name: "Embedding & retrieval", description: "Embeds chunks and retrieves the best context." },
      { id: "vector-db", type: "database", name: "Vector store", description: "Stores embeddings and document metadata." },
      { id: "llm", type: "external", name: "Language model provider", description: "Generates grounded answers from retrieved context." },
      { id: "audit", type: "auth", name: "Audit and access log", description: "Records questions and document access.", optional: true },
    ],
    relationships: [
      { from: "chat-ui", to: "api", label: "calls" },
      { from: "api", to: "ingest", label: "routes to" },
      { from: "ingest", to: "embed", label: "invokes" },
      { from: "embed", to: "vector-db", label: "reads/writes" },
      { from: "api", to: "llm", label: "invokes" },
      { from: "api", to: "audit", label: "writes" },
    ],
    requirements: {
      functional: ["Ingest source documents and keep chunk provenance.", "Answer questions with citations to retrieved sources."],
      nonFunctional: ["Retrieval stays within a latency budget.", "Refuse to answer when context is missing."],
    },
    security: ["Never send unapproved documents to external models.", "Enforce role-based access on document collections."],
    endpoints: [
      { method: "POST", path: "/api/v1/documents", summary: "Ingest and index a document." },
      { method: "POST", path: "/api/v1/ask", summary: "Answer a question from retrieved context." },
    ],
    options: [
      { id: "include-audit", label: "Include audit logging", description: "Records questions and access events.", default: true, addsComponents: ["audit"], extraSecurity: ["Audit events must be immutable."] },
      { id: "include-local-model", label: "Prefer local model runtime", description: "Adds a requirement that a local model is supported.", default: false, addsComponents: [], extraRequirements: ["The model runtime can run locally without external calls."] },
    ],
    tasks: ["Implement document ingestion and chunking.", "Add embedding storage and retrieval.", "Build the cited answer endpoint.", "Add access controls and audit logging."],
  },
  {
    id: "microservices",
    version: "1.0.0",
    category: "Microservices architecture",
    name: "Microservices architecture",
    description:
      "Multiple bounded services behind an API gateway, with a message broker for events and a shared observability layer.",
    architectureSummary:
      "Clients call the API gateway. The gateway sends requests to independent services, which exchange events through the broker.",
    stack: [
      { name: "Kubernetes", role: "Runtime", reason: "Service scheduling and scaling." },
      { name: "Kafka", role: "Event broker", reason: "Asynchronous service communication." },
      { name: "PostgreSQL", role: "Database per service", reason: "Service-owned data." },
    ],
    components: [
      { id: "gateway", type: "api", name: "API gateway", description: "Routing, rate limits, and request authentication." },
      { id: "users", type: "backend", name: "Users service", description: "Owns identities and profiles." },
      { id: "orders", type: "backend", name: "Orders service", description: "Owns order lifecycle." },
      { id: "notify", type: "backend", name: "Notification service", description: "Sends email and push messages.", optional: true },
      { id: "broker", type: "infra", name: "Event broker", description: "Reliable event delivery between services." },
      { id: "observability", type: "infra", name: "Observability stack", description: "Logs, metrics, and traces.", optional: true },
    ],
    relationships: [
      { from: "gateway", to: "users", label: "routes to" },
      { from: "gateway", to: "orders", label: "routes to" },
      { from: "orders", to: "broker", label: "publishes events" },
      { from: "notify", to: "broker", label: "consumes events" },
      { from: "observability", to: "gateway", label: "monitors" },
    ],
    requirements: {
      functional: ["Each service owns its domain data.", "Events are delivered at least once."],
      nonFunctional: ["Services deploy independently.", "Failures are isolated with timeouts and retries."],
    },
    security: ["Authenticate requests at the gateway and validate service identity.", "Limit and audit inter-service permissions."],
    endpoints: [{ method: "GET", path: "/api/gateway/health", summary: "Aggregated health check." }],
    options: [
      { id: "include-notify", label: "Include notification service", description: "Adds event-driven notifications.", default: false, addsComponents: ["notify"] },
      { id: "include-observability", label: "Include observability stack", description: "Adds logs, metrics, and traces.", default: true, addsComponents: ["observability"] },
    ],
    tasks: ["Define service boundaries and contracts.", "Set up gateway routing and auth.", "Add event broker topics and schemas.", "Add health checks and tracing."],
  },
  {
    id: "saas",
    version: "1.0.0",
    category: "SaaS application",
    name: "SaaS application",
    description:
      "A multi-tenant SaaS product with workspaces, roles, billing subscriptions, and an audit trail.",
    architectureSummary:
      "Users belong to workspaces. The web app calls a billing-aware API that enforces tenant isolation on every request.",
    stack: [
      { name: "Next.js", role: "Frontend & server", reason: "Product UI and API routes." },
      { name: "PostgreSQL", role: "Database", reason: "Tenant-scoped relational data." },
      { name: "Stripe", role: "Billing", reason: "Subscription and invoice handling." },
    ],
    components: [
      { id: "app", type: "frontend", name: "Product web app", description: "Dashboard, settings, and onboarding views." },
      { id: "api", type: "api", name: "Product API", description: "Tenant-scoped application endpoints." },
      { id: "auth", type: "auth", name: "Identity & roles", description: "Sign-in, invitations, and role permissions." },
      { id: "billing", type: "external", name: "Billing provider", description: "Subscriptions, invoices, and plan limits." },
      { id: "db", type: "database", name: "Tenant database", description: "Workspace and product data." },
      { id: "audit", type: "database", name: "Audit log", description: "Records sensitive workspace actions.", optional: true },
      { id: "email", type: "external", name: "Transactional email", description: "Invitations and receipts.", optional: true },
    ],
    relationships: [
      { from: "app", to: "api", label: "calls" },
      { from: "api", to: "auth", label: "verifies identity" },
      { from: "api", to: "db", label: "reads/writes" },
      { from: "api", to: "billing", label: "invokes" },
      { from: "api", to: "audit", label: "writes" },
      { from: "api", to: "email", label: "invokes" },
    ],
    requirements: {
      functional: ["Each workspace has isolated data and member roles.", "Plan limits follow the active subscription."],
      nonFunctional: ["Tenant data never crosses workspace boundaries.", "Billing webhooks are idempotent."],
    },
    security: ["Enforce workspace ownership on every query.", "Verify billing webhook signatures."],
    endpoints: [
      { method: "POST", path: "/api/v1/workspaces", summary: "Create a workspace." },
      { method: "POST", path: "/api/v1/billing/checkout", summary: "Start a subscription checkout." },
    ],
    options: [
      { id: "include-audit", label: "Include audit log", description: "Adds audit storage for sensitive actions.", default: true, addsComponents: ["audit"], extraSecurity: ["Audit entries are append-only."] },
      { id: "include-email", label: "Include transactional email", description: "Adds invitation and receipt messages.", default: false, addsComponents: ["email"] },
    ],
    tasks: ["Model workspaces, members, and roles.", "Add tenant ownership checks.", "Integrate plans and billing webhooks.", "Add invitation and audit flows."],
  },
  {
    id: "ecommerce",
    version: "1.0.0",
    category: "E-commerce platform",
    name: "E-commerce platform",
    description:
      "A storefront with product catalogue, cart, checkout, payments, and order management.",
    architectureSummary:
      "The storefront reads the catalogue and calls checkout. Payments are confirmed through a payment provider webhook before orders are stored.",
    stack: [
      { name: "Next.js", role: "Storefront", reason: "Product pages and checkout UI." },
      { name: "PostgreSQL", role: "Database", reason: "Catalogue, carts, and orders." },
      { name: "Stripe", role: "Payments", reason: "Card payments and refunds." },
    ],
    components: [
      { id: "storefront", type: "frontend", name: "Storefront", description: "Catalogue, product pages, and cart UI." },
      { id: "api", type: "api", name: "Commerce API", description: "Catalogue, cart, and checkout endpoints." },
      { id: "catalog", type: "database", name: "Catalogue store", description: "Products, variants, prices, and stock." },
      { id: "orders", type: "database", name: "Orders store", description: "Orders, payments, and fulfilment state." },
      { id: "payments", type: "external", name: "Payment provider", description: "Hosted checkout and payment webhooks." },
      { id: "auth", type: "auth", name: "Customer accounts", description: "Customer sign-in and order access.", optional: true },
      { id: "admin", type: "frontend", name: "Admin dashboard", description: "Product and order management.", optional: true },
    ],
    relationships: [
      { from: "storefront", to: "api", label: "calls" },
      { from: "api", to: "catalog", label: "reads/writes" },
      { from: "api", to: "orders", label: "reads/writes" },
      { from: "api", to: "payments", label: "invokes" },
      { from: "api", to: "auth", label: "verifies identity" },
      { from: "admin", to: "api", label: "calls" },
    ],
    requirements: {
      functional: ["Customers can browse products, manage a cart, and pay.", "Stock and order state update after payment confirmation."],
      nonFunctional: ["Checkout confirms payment through verified webhooks.", "Product pages remain readable under load."],
    },
    security: ["Never trust client-side price values.", "Verify payment webhook signatures and idempotency keys."],
    endpoints: [
      { method: "GET", path: "/api/products", summary: "List published products." },
      { method: "POST", path: "/api/checkout", summary: "Create a checkout session." },
    ],
    options: [
      { id: "include-auth", label: "Include customer accounts", description: "Adds customer sign-in and order history.", default: false, addsComponents: ["auth"] },
      { id: "include-admin", label: "Include admin dashboard", description: "Adds product and order management views.", default: true, addsComponents: ["admin"] },
    ],
    tasks: ["Define catalogue and order schema.", "Build cart and checkout flows.", "Integrate payment provider webhooks.", "Add admin product management."],
  },
  {
    id: "mobile-backend",
    version: "1.0.0",
    category: "Mobile application backend",
    name: "Mobile application backend",
    description:
      "A backend for a mobile app with push notifications, device registration, sync, and a content API.",
    architectureSummary:
      "The mobile client syncs data through the API and registers a device for push notifications. A background worker sends queued notifications.",
    stack: [
      { name: "Node.js", role: "Backend runtime", reason: "Shared TypeScript with the client." },
      { name: "PostgreSQL", role: "Database", reason: "Accounts and synced data." },
      { name: "FCM / APNs", role: "Push delivery", reason: "Device notification delivery." },
    ],
    components: [
      { id: "mobile", type: "frontend", name: "Mobile client", description: "iOS and Android application." },
      { id: "api", type: "api", name: "Mobile API", description: "Auth, sync, and content endpoints." },
      { id: "sync", type: "backend", name: "Sync service", description: "Conflict-aware data synchronisation." },
      { id: "db", type: "database", name: "Primary database", description: "Accounts, devices, and synced records." },
      { id: "push", type: "external", name: "Push delivery", description: "FCM and APNs notification delivery.", optional: true },
      { id: "worker", type: "infra", name: "Notification worker", description: "Queues and sends push messages.", optional: true },
    ],
    relationships: [
      { from: "mobile", to: "api", label: "calls" },
      { from: "api", to: "sync", label: "routes to" },
      { from: "sync", to: "db", label: "reads/writes" },
      { from: "worker", to: "push", label: "invokes" },
      { from: "worker", to: "db", label: "reads/writes" },
    ],
    requirements: {
      functional: ["Devices register for push notifications.", "Offline changes sync without data loss."],
      nonFunctional: ["API responses stay small for mobile networks.", "Notification delivery retries safely."],
    },
    security: ["Use short-lived access tokens with refresh rotation.", "Validate device tokens before registration."],
    endpoints: [
      { method: "POST", path: "/api/v1/sync", summary: "Sync local changes with the server." },
      { method: "POST", path: "/api/v1/devices", summary: "Register a device push token." },
    ],
    options: [
      { id: "include-push", label: "Include push notifications", description: "Adds push delivery and notification worker.", default: true, addsComponents: ["push", "worker"] },
      { id: "include-analytics", label: "Include usage analytics", description: "Adds a requirement for privacy-safe analytics.", default: false, addsComponents: [], extraRequirements: ["Analytics events exclude personal identifiers."] },
    ],
    tasks: ["Define sync contract and conflict rules.", "Implement device registration and tokens.", "Build notification queue worker.", "Add API integration tests."],
  },
];

export function templateById(id: string): ProjectTemplate | undefined {
  return PROJECT_TEMPLATES.find((template) => template.id === id);
}

export function legacyTemplateToCatalogueId(legacyId: string): string {
  switch (legacyId) {
    case "saas":
      return "saas";
    case "ai":
      return "ai-ml-app";
    case "rest-api":
      return "rest-api";
    case "ecommerce":
      return "ecommerce";
    case "fullstack":
      return "fullstack-web";
    default:
      return PROJECT_TEMPLATES[0].id;
  }
}

const TYPE_LAYOUT: Record<NodeType, { col: number; row: number }> = {
  frontend: { col: 0, row: 1 },
  api: { col: 1, row: 1 },
  backend: { col: 2, row: 1 },
  auth: { col: 2, row: 0 },
  database: { col: 3, row: 1 },
  infra: { col: 3, row: 0 },
  external: { col: 3, row: 2 },
  ai: { col: 2, row: 2 },
};

const WORKSPACE_FOR_TYPE: Partial<Record<NodeType, WorkspaceType>> = {
  frontend: "frontend",
  api: "apis",
  database: "database",
  auth: "auth",
  infra: "infrastructure",
  external: "integrations",
  ai: "ai",
};

export type TemplateCustomization = {
  name: string;
  selectedComponentIds: string[];
  optionValues: Record<string, boolean>;
};

export function initialTemplateSelection(
  template: ProjectTemplate,
): TemplateCustomization {
  const selected = new Set<string>(
    template.components.filter((component) => !component.optional).map((component) => component.id),
  );
  const optionValues: Record<string, boolean> = {};
  for (const option of template.options) {
    optionValues[option.id] = option.default;
    if (option.default) {
      for (const componentId of option.addsComponents) selected.add(componentId);
    }
  }
  return {
    name: template.name,
    selectedComponentIds: Array.from(selected),
    optionValues,
  };
}

export function resolveTemplateComponents(
  template: ProjectTemplate,
  customization: TemplateCustomization,
): TemplateComponent[] {
  const selected = new Set(customization.selectedComponentIds);
  for (const option of template.options) {
    if (!customization.optionValues[option.id]) continue;
    for (const componentId of option.addsComponents) {
      if (template.components.some((component) => component.id === componentId)) {
        selected.add(componentId);
      }
    }
  }
  return template.components.filter((component) => selected.has(component.id));
}

export function buildTemplateNodesAndEdges(
  template: ProjectTemplate,
  customization: TemplateCustomization,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const active = resolveTemplateComponents(template, customization);
  const activeIds = new Set(active.map((component) => component.id));
  const rowOffset = new Map<string, number>();
  const nodes: CanvasNode[] = active.map((component) => {
    const cell = TYPE_LAYOUT[component.type];
    const offset = rowOffset.get(component.type) ?? 0;
    rowOffset.set(component.type, offset + 1);
    return {
      id: component.id,
      kind: "node",
      type: component.type,
      name: component.name,
      description: component.description,
      x: 120 + cell.col * 280,
      y: 100 + (cell.row + offset * 0.85) * 180,
      properties: component.properties ?? [{ key: "Source", value: `Template: ${template.name} v${template.version}` }],
      config: [{ key: "Template", value: `${template.id}@${template.version}` }],
    } satisfies CanvasNode;
  });
  const edges: CanvasEdge[] = template.relationships
    .filter((relationship) => activeIds.has(relationship.from) && activeIds.has(relationship.to))
    .map((relationship, index) => ({
      id: `edge-${relationship.from}-${relationship.to}-${index + 1}`,
      from: relationship.from,
      to: relationship.to,
      label: relationship.label,
    }));
  return { nodes, edges };
}

export function buildTemplateProposal(
  template: ProjectTemplate,
  customization: TemplateCustomization,
): PlanningProposal {
  const name = customization.name.trim() || template.name;
  const active = resolveTemplateComponents(template, customization);
  const activeIds = new Set(active.map((component) => component.id));
  const { nodes, edges } = buildTemplateNodesAndEdges(template, customization);

  const functional = template.options.flatMap((option) =>
    customization.optionValues[option.id] && option.extraRequirements ? option.extraRequirements : [],
  );
  const security = [
    ...template.security,
    ...template.options.flatMap((option) =>
      customization.optionValues[option.id] && option.extraSecurity ? option.extraSecurity : [],
    ),
  ];

  const workspaces: WorkspaceDefinition[] = [];
  const addWorkspace = (
    id: string,
    workspaceName: string,
    type: WorkspaceType,
    description: string,
    components: TemplateComponent[],
    facts: KeyValue[],
    sections: WorkspaceDefinition["initialData"]["sections"],
  ) => {
    if (workspaces.some((workspace) => workspace.id === id)) return;
    workspaces.push({
      id,
      name: workspaceName,
      type,
      description,
      initialData: { facts, sections, services: [], tasks: template.tasks },
      requiredComponents: components.map((component) => component.name),
      dependencies: [],
      relationships: [],
      configuration: [],
    });
  };

  addWorkspace(
    "architecture",
    "Architecture",
    "architecture",
    template.architectureSummary,
    active,
    [
      { key: "Template", value: `${template.name} v${template.version}` },
      { key: "Components", value: String(nodes.length) },
      { key: "Relationships", value: String(edges.length) },
    ],
    [
      {
        id: "overview",
        title: "Architecture overview",
        body: template.architectureSummary,
        items: template.tasks,
      },
    ],
  );

  for (const workspaceType of ["frontend", "apis", "database", "auth", "infrastructure", "ai", "integrations"] as WorkspaceType[]) {
    const match = active.filter((component) => WORKSPACE_FOR_TYPE[component.type] === workspaceType);
    if (match.length === 0) continue;
    const label =
      workspaceType === "apis"
        ? "APIs"
        : workspaceType === "ai"
          ? "AI / ML"
          : workspaceType.charAt(0).toUpperCase() + workspaceType.slice(1);
    addWorkspace(
      workspaceType === "ai" ? "ai-ml" : workspaceType,
      label,
      workspaceType,
      `Components and notes for ${label.toLowerCase()} in this ${template.category.toLowerCase()}.`,
      match,
      match.map((component) => ({ key: component.name, value: component.description })),
      workspaceType === "apis" && template.endpoints.length > 0
        ? [
            {
              id: "endpoints",
              title: "Initial endpoints",
              body: "",
              items: template.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path} — ${endpoint.summary}`),
            },
          ]
        : [],
    );
  }

  addWorkspace(
    "security",
    "Security",
    "security",
    "Security controls and review items for this template.",
    active.filter((component) => component.type === "auth"),
    security.map((item, index) => ({ key: `Control ${index + 1}`, value: item })),
    [
      {
        id: "requirements",
        title: "Non-functional requirements",
        body: "",
        items: template.requirements.nonFunctional,
      },
    ],
  );

  return {
    id: `template-${template.id}-${Date.now().toString(36)}`,
    name,
    description: template.description,
    category: template.category,
    understanding: {
      summary: template.description,
      coreFunctionality: template.requirements.functional,
      functional: [...template.requirements.functional, ...functional],
      nonFunctional: template.requirements.nonFunctional,
      technologies: template.stack.map((item) => item.name),
      data: active.filter((component) => component.type === "database").map((component) => component.name),
      integrations: active.filter((component) => component.type === "external").map((component) => component.name),
      security,
      infrastructure: active.filter((component) => component.type === "infra").map((component) => component.name),
      scalability: template.requirements.nonFunctional,
      followUps: [],
    },
    workspaces,
    architecture: {
      summary: template.architectureSummary,
      nodes,
      edges,
      tables: [],
      endpoints: template.endpoints,
    },
    dependencies: [],
    technologies: template.stack,
    engine: {
      mode: "local",
      label: "Versioned template catalogue",
      note: `Template ${template.id} v${template.version} from the local catalogue. No language model was called.`,
    },
    research: {
      status: "unavailable",
      summary: "This proposal comes from the local template catalogue. No live research was run.",
      queries: [],
      references: [],
      checkedAt: new Date().toISOString(),
    },
    createdAt: new Date().toISOString(),
    lastChange: `Built from template ${template.name} v${template.version}.`,
  };
}
