import type {
  Activity,
  ActivityKind,
  CanvasEdge,
  CanvasGroup,
  CanvasItem,
  CanvasNode,
  KeyValue,
  NodeType,
  Project,
  ProjectPlan,
  ProjectStatus,
  TemplateId,
  User,
} from "@/lib/types";

export type TemplateContent = {
  items: CanvasItem[];
  edges: CanvasEdge[];
  plan: ProjectPlan;
};

export type TemplateDefinition = {
  id: TemplateId;
  name: string;
  blurb: string;
  description: string;
  status: ProjectStatus;
  build: () => TemplateContent;
};

const kv = (...entries: Array<[string, string]>): KeyValue[] =>
  entries.map(([key, value]) => ({ key, value }));

function node(
  id: string,
  type: NodeType,
  name: string,
  description: string,
  x: number,
  y: number,
  properties: Array<[string, string]>,
  config: Array<[string, string]> = [],
): CanvasNode {
  return {
    id,
    kind: "node",
    type,
    name,
    description,
    x,
    y,
    properties: kv(...properties),
    config: kv(...config),
  };
}

function edge(from: string, to: string, label?: string): CanvasEdge {
  return { id: `${from}-${to}`, from, to, label };
}

function docs(
  brief: string,
  decisions: string,
  questions: string,
): ProjectPlan["docs"] {
  return [
    { id: "doc-brief", title: "System brief", body: brief },
    { id: "doc-decisions", title: "Key decisions", body: decisions },
    { id: "doc-questions", title: "Open questions", body: questions },
  ];
}

const EMPTY_PREVIEW: TemplateContent = {
  items: [],
  edges: [],
  plan: {
    endpoints: [],
    tables: [],
    security: [],
    infrastructure: [],
    docs: docs("", "", ""),
  },
};

function ecommerce(): TemplateContent {
  return {
    items: [
      node(
        "web",
        "frontend",
        "Web app",
        "Storefront, checkout, and maker dashboard.",
        40,
        220,
        [
          ["Framework", "Next.js"],
          ["Runtime", "Edge"],
          ["Owner", "Storefront"],
        ],
        [
          ["Build", "next build"],
          ["API URL", "NEXT_PUBLIC_API_URL"],
        ],
      ),
      node(
        "edge",
        "infra",
        "Edge gateway",
        "TLS, caching, routing, and rate limits.",
        300,
        220,
        [
          ["Region", "Global"],
          ["Cache", "Static + catalog"],
          ["TLS", "Managed"],
        ],
        [
          ["Rate limit", "120 req / min"],
          ["Timeout", "10 s"],
        ],
      ),
      node(
        "api",
        "api",
        "API layer",
        "Contract-first HTTP. Validates every request.",
        560,
        220,
        [
          ["Style", "REST"],
          ["Version", "v1"],
          ["Auth", "Session + role"],
        ],
        [
          ["Rate limit", "120 req / min"],
          ["Timeout", "10 s"],
        ],
      ),
      node(
        "auth",
        "auth",
        "Identity",
        "Sessions, roles, and maker access.",
        560,
        40,
        [
          ["Model", "Session cookie"],
          ["Roles", "Buyer, maker, admin"],
          ["Provider", "Email + OAuth"],
        ],
        [
          ["Session", "7 days"],
          ["Rotation", "On privilege change"],
        ],
      ),
      node(
        "catalog",
        "backend",
        "Catalog core",
        "Listings, inventory, and checkout rules.",
        840,
        120,
        [
          ["Domain", "Commerce"],
          ["Owner", "Core team"],
          ["Runtime", "Node 24"],
        ],
        [
          ["Replicas", "2"],
          ["Timeout", "8 s"],
        ],
      ),
      node(
        "db",
        "database",
        "Postgres",
        "Orders, listings, payouts, and inventory.",
        1120,
        120,
        [
          ["Engine", "PostgreSQL 17"],
          ["Mode", "Primary + replica"],
          ["Backups", "Point-in-time"],
        ],
        [
          ["Pool", "20"],
          ["Region", "eu-west"],
        ],
      ),
      node(
        "payments",
        "external",
        "Payments",
        "External processor behind one adapter.",
        1120,
        320,
        [
          ["Provider", "Payment provider"],
          ["Mode", "Hosted fields"],
          ["Webhooks", "Signed"],
        ],
        [
          ["Retries", "3"],
          ["Timeout", "6 s"],
        ],
      ),
      node(
        "queue",
        "infra",
        "Job queue",
        "Email, webhooks, retries, and reconciliation.",
        840,
        390,
        [
          ["Engine", "Durable queue"],
          ["Concurrency", "8"],
          ["Retry", "Exponential"],
        ],
        [["Dead letter", "Enabled"]],
      ),
      node(
        "email",
        "external",
        "Email",
        "Receipts and booking updates.",
        1120,
        500,
        [
          ["Provider", "Transactional email"],
          ["From", "hello@tallow.shop"],
          ["Templates", "4"],
        ],
        [["Retries", "3"]],
      ),
    ],
    edges: [
      edge("web", "edge"),
      edge("edge", "api"),
      edge("api", "auth"),
      edge("api", "catalog"),
      edge("auth", "db"),
      edge("catalog", "db"),
      edge("catalog", "payments"),
      edge("catalog", "queue"),
      edge("queue", "email"),
    ],
    plan: {
      endpoints: [
        { method: "GET", path: "/v1/listings", summary: "Browse published listings." },
        { method: "POST", path: "/v1/checkout", summary: "Start a checkout session." },
        { method: "POST", path: "/v1/bookings", summary: "Reserve a listing and issue a receipt." },
        { method: "PATCH", path: "/v1/maker/listings/:id", summary: "Update price and availability." },
      ],
      tables: [
        { name: "users", columns: ["id", "email", "role", "created_at"] },
        { name: "listings", columns: ["id", "maker_id", "title", "price_cents", "status"] },
        { name: "bookings", columns: ["id", "listing_id", "buyer_id", "status", "total_cents"] },
        { name: "payouts", columns: ["id", "maker_id", "amount_cents", "settled_at"] },
      ],
      security: [
        { label: "Identity", value: "Session cookie, 7-day expiry" },
        { label: "Roles", value: "Buyer, maker, admin" },
        { label: "Payments", value: "Hosted fields, signed webhooks" },
        { label: "Data access", value: "Only Identity and Catalog core reach Postgres" },
      ],
      infrastructure: [
        { label: "Frontend", value: "Next.js on edge runtime" },
        { label: "Services", value: "API layer, Catalog core, Job queue" },
        { label: "Data", value: "PostgreSQL 17, primary + replica" },
        { label: "Region", value: "eu-west" },
      ],
      docs: docs(
        "Tallow is a commerce platform for independent makers. Buyers browse listings, book services, and pay through one checkout. Makers manage availability and payouts.\n\nThe public API is separated from domain logic. Only Identity and Catalog core reach Postgres.",
        "1. Contract-first API. Every client reads typed endpoints.\n2. Payments sit behind one adapter, so the provider can change.\n3. Background work runs through a durable queue with retries.",
        "How should inventory reservations expire during checkout?\nWhich payout schedule works across regions?\nDo we need a read replica before launch?",
      ),
    },
  };
}

function saas(): TemplateContent {
  return {
    items: [
      node(
        "web",
        "frontend",
        "Web app",
        "Workspace, billing, and shared views.",
        40,
        200,
        [
          ["Framework", "Next.js"],
          ["State", "Server components"],
        ],
        [["Build", "next build"]],
      ),
      node(
        "edge",
        "infra",
        "Edge gateway",
        "TLS, routing, caching, and rate limits.",
        300,
        200,
        [
          ["Region", "Global"],
          ["Cache", "Static assets"],
        ],
        [["Rate limit", "240 req / min"]],
      ),
      node(
        "api",
        "api",
        "API layer",
        "Typed contracts for every workspace action.",
        560,
        200,
        [
          ["Style", "REST"],
          ["Version", "v1"],
        ],
        [["Timeout", "10 s"]],
      ),
      node(
        "auth",
        "auth",
        "Identity",
        "Workspace membership, roles, and sessions.",
        560,
        380,
        [
          ["Model", "Organizations + roles"],
          ["Provider", "Email + Google"],
        ],
        [
          ["Session", "14 days"],
          ["MFA", "Available"],
        ],
      ),
      node(
        "core",
        "backend",
        "Workspace core",
        "Calendars, bookings, and availability rules.",
        840,
        130,
        [
          ["Domain", "Scheduling"],
          ["Runtime", "Node 24"],
        ],
        [["Replicas", "2"]],
      ),
      node(
        "billing",
        "backend",
        "Billing service",
        "Plans, seats, invoices, and usage.",
        840,
        330,
        [
          ["Domain", "Billing"],
          ["Mode", "Per seat + usage"],
        ],
        [["Replicas", "2"]],
      ),
      node(
        "db",
        "database",
        "Postgres",
        "Organizations, bookings, and invoices.",
        1120,
        80,
        [
          ["Engine", "PostgreSQL 17"],
          ["Mode", "Primary + replica"],
        ],
        [["Pool", "20"]],
      ),
      node(
        "cache",
        "infra",
        "Redis cache",
        "Availability reads and rate counters.",
        1120,
        250,
        [
          ["Engine", "Redis"],
          ["Eviction", "LRU"],
        ],
        [["Memory", "2 GB"]],
      ),
      node(
        "worker",
        "infra",
        "Jobs worker",
        "Reminders, retries, and webhook delivery.",
        840,
        500,
        [
          ["Engine", "Durable queue"],
          ["Concurrency", "6"],
        ],
        [["Dead letter", "Enabled"]],
      ),
      node(
        "email",
        "external",
        "Email",
        "Invites, reminders, and receipts.",
        1120,
        440,
        [
          ["Provider", "Transactional email"],
          ["Templates", "6"],
        ],
        [["Retries", "3"]],
      ),
    ],
    edges: [
      edge("web", "edge"),
      edge("edge", "api"),
      edge("api", "auth"),
      edge("api", "core"),
      edge("api", "billing"),
      edge("auth", "db"),
      edge("core", "db"),
      edge("core", "cache"),
      edge("core", "worker"),
      edge("billing", "db"),
      edge("billing", "cache"),
      edge("worker", "db"),
      edge("worker", "email"),
    ],
    plan: {
      endpoints: [
        { method: "GET", path: "/v1/workspaces/:id", summary: "Load workspace and members." },
        { method: "POST", path: "/v1/bookings", summary: "Create a booking against availability." },
        { method: "PATCH", path: "/v1/plans/:id", summary: "Change seats or billing period." },
        { method: "POST", path: "/v1/invites", summary: "Invite a member to the workspace." },
      ],
      tables: [
        { name: "organizations", columns: ["id", "name", "plan_id", "created_at"] },
        { name: "memberships", columns: ["id", "org_id", "user_id", "role"] },
        { name: "bookings", columns: ["id", "org_id", "host_id", "starts_at", "status"] },
        { name: "invoices", columns: ["id", "org_id", "amount_cents", "status", "due_at"] },
      ],
      security: [
        { label: "Identity", value: "Organization roles + sessions" },
        { label: "MFA", value: "Optional for members, required for owners" },
        { label: "Isolation", value: "Every query scoped by organization id" },
        { label: "Billing", value: "Only the Billing service writes invoices" },
      ],
      infrastructure: [
        { label: "Frontend", value: "Next.js on edge runtime" },
        { label: "Services", value: "API layer, Workspace core, Billing, Jobs" },
        { label: "Data", value: "PostgreSQL 17 + Redis cache" },
        { label: "Region", value: "eu-west + us-east" },
      ],
      docs: docs(
        "Orbit is a team scheduling platform. Workspaces share calendars, define booking rules, and manage seats in one place.\n\nThe API layer calls Identity first. Workspace core owns scheduling. Billing owns every invoice.",
        "1. Every record belongs to one organization.\n2. Availability reads hit Redis before Postgres.\n3. Reminders run as durable jobs, never in the request.",
        "Which scheduling rules must work across time zones?\nShould billing support annual plans at launch?",
      ),
    },
  };
}

function ai(): TemplateContent {
  return {
    items: [
      node(
        "web",
        "frontend",
        "Web app",
        "Research workspace and cited answers.",
        40,
        220,
        [
          ["Framework", "Next.js"],
          ["Streaming", "Server-sent events"],
        ],
        [["Build", "next build"]],
      ),
      node(
        "api",
        "api",
        "API layer",
        "Typed contracts for threads and sources.",
        300,
        220,
        [
          ["Style", "REST + stream"],
          ["Version", "v1"],
        ],
        [["Timeout", "30 s"]],
      ),
      node(
        "auth",
        "auth",
        "Identity",
        "Accounts, workspaces, and role checks.",
        300,
        40,
        [
          ["Model", "Accounts + workspaces"],
          ["Provider", "Email + OAuth"],
        ],
        [["Session", "7 days"]],
      ),
      node(
        "orchestrator",
        "ai",
        "Orchestrator",
        "Plans retrieval, calls models, and assembles citations.",
        580,
        180,
        [
          ["Pattern", "Retrieve → rank → answer"],
          ["Model", "Provider-agnostic adapter"],
        ],
        [
          ["Max steps", "6"],
          ["Timeout", "45 s"],
        ],
      ),
      node(
        "vector",
        "database",
        "Vector store",
        "Chunk embeddings for workspace sources.",
        860,
        60,
        [
          ["Engine", "Vector index"],
          ["Metric", "Cosine"],
        ],
        [["Dimensions", "1536"]],
      ),
      node(
        "db",
        "database",
        "Postgres",
        "Accounts, threads, sources, and usage.",
        860,
        250,
        [
          ["Engine", "PostgreSQL 17 + pgvector"],
          ["Mode", "Primary + replica"],
        ],
        [["Pool", "20"]],
      ),
      node(
        "model",
        "external",
        "Model provider",
        "External inference behind one adapter.",
        1120,
        130,
        [
          ["Adapter", "Provider-agnostic"],
          ["Fallback", "Secondary model"],
        ],
        [["Timeout", "30 s"]],
      ),
      node(
        "queue",
        "infra",
        "Eval queue",
        "Chunking, embeddings, and answer evaluations.",
        580,
        430,
        [
          ["Engine", "Durable queue"],
          ["Concurrency", "4"],
        ],
        [["Dead letter", "Enabled"]],
      ),
      node(
        "meter",
        "backend",
        "Usage meter",
        "Token counts, quotas, and workspace limits.",
        1120,
        430,
        [
          ["Domain", "Usage"],
          ["Window", "Monthly"],
        ],
        [["Replicas", "1"]],
      ),
    ],
    edges: [
      edge("web", "api"),
      edge("api", "auth"),
      edge("auth", "db"),
      edge("api", "orchestrator"),
      edge("orchestrator", "vector"),
      edge("orchestrator", "db"),
      edge("orchestrator", "model"),
      edge("orchestrator", "queue"),
      edge("orchestrator", "meter"),
      edge("queue", "vector"),
      edge("meter", "db"),
    ],
    plan: {
      endpoints: [
        { method: "GET", path: "/v1/threads/:id", summary: "Load a thread with cited sources." },
        { method: "POST", path: "/v1/threads/:id/messages", summary: "Ask a question and stream the answer." },
        { method: "POST", path: "/v1/sources", summary: "Ingest a document for retrieval." },
        { method: "GET", path: "/v1/usage", summary: "Read token usage and quota." },
      ],
      tables: [
        { name: "accounts", columns: ["id", "name", "plan", "created_at"] },
        { name: "threads", columns: ["id", "account_id", "title", "updated_at"] },
        { name: "sources", columns: ["id", "account_id", "title", "chunk_count"] },
        { name: "usage_events", columns: ["id", "account_id", "tokens_in", "tokens_out"] },
      ],
      security: [
        { label: "Identity", value: "Account roles + workspace scope" },
        { label: "Sources", value: "Every retrieval is filtered by account id" },
        { label: "Models", value: "No source text leaves without an adapter call" },
        { label: "Usage", value: "Quota checked before inference starts" },
      ],
      infrastructure: [
        { label: "Frontend", value: "Next.js on edge runtime" },
        { label: "Services", value: "API layer, Orchestrator, Eval queue, Usage meter" },
        { label: "Data", value: "PostgreSQL 17 + pgvector" },
        { label: "Inference", value: "External model provider adapter" },
      ],
      docs: docs(
        "Lumen is an AI research assistant. Users upload sources, ask questions, and get answers that cite the exact passages they came from.\n\nThe Orchestrator owns every model call. Retrieval is scoped to one workspace at a time.",
        "1. Every answer carries source citations.\n2. The model provider sits behind an adapter.\n3. Usage is metered before and after inference.",
        "Should sources refresh on a schedule or only on upload?\nHow should the system handle conflicting passages?\nWhich evaluations block a release?",
      ),
    },
  };
}

function restApi(): TemplateContent {
  return {
    items: [
      node(
        "client",
        "external",
        "API client",
        "Partner apps and internal services.",
        40,
        160,
        [
          ["Type", "Server + browser"],
          ["Auth", "API key"],
        ],
        [["Retry", "Exponential backoff"]],
      ),
      node(
        "gateway",
        "api",
        "API gateway",
        "Versioned routes, quotas, and request validation.",
        300,
        160,
        [
          ["Style", "REST"],
          ["Version", "v1"],
        ],
        [
          ["Rate limit", "600 req / min"],
          ["Timeout", "10 s"],
        ],
      ),
      node(
        "auth",
        "auth",
        "API keys",
        "Key issue, rotation, scopes, and revocation.",
        300,
        360,
        [
          ["Model", "Hashed API keys"],
          ["Scopes", "Read, write, admin"],
        ],
        [["Rotation", "90 days"]],
      ),
      node(
        "service",
        "backend",
        "Core service",
        "Ledger writes, reconciliation, and payout state.",
        580,
        160,
        [
          ["Domain", "Payments"],
          ["Runtime", "Go 1.24"],
        ],
        [["Replicas", "3"]],
      ),
      node(
        "db",
        "database",
        "Postgres",
        "Ledger entries, accounts, and API keys.",
        860,
        80,
        [
          ["Engine", "PostgreSQL 17"],
          ["Mode", "Primary + replica"],
        ],
        [["Pool", "30"]],
      ),
      node(
        "cache",
        "infra",
        "Cache",
        "Key lookups and quota counters.",
        860,
        260,
        [
          ["Engine", "Redis"],
          ["Eviction", "No eviction"],
        ],
        [["Memory", "4 GB"]],
      ),
      node(
        "queue",
        "infra",
        "Delivery queue",
        "Signed webhooks with retries.",
        580,
        400,
        [
          ["Engine", "Durable queue"],
          ["Concurrency", "10"],
        ],
        [["Dead letter", "Enabled"]],
      ),
      node(
        "webhook",
        "external",
        "Webhooks",
        "Signed events delivered to partner endpoints.",
        860,
        460,
        [
          ["Signature", "HMAC SHA-256"],
          ["Retry", "Up to 8 attempts"],
        ],
        [["Timeout", "5 s"]],
      ),
    ],
    edges: [
      edge("client", "gateway"),
      edge("gateway", "auth"),
      edge("auth", "db"),
      edge("auth", "cache"),
      edge("gateway", "service"),
      edge("service", "db"),
      edge("service", "cache"),
      edge("service", "queue"),
      edge("queue", "webhook"),
    ],
    plan: {
      endpoints: [
        { method: "POST", path: "/v1/transfers", summary: "Create an idempotent transfer." },
        { method: "GET", path: "/v1/ledger/:account", summary: "List ledger entries for an account." },
        { method: "POST", path: "/v1/payouts", summary: "Schedule a payout batch." },
        { method: "DELETE", path: "/v1/keys/:id", summary: "Revoke an API key immediately." },
      ],
      tables: [
        { name: "api_keys", columns: ["id", "account_id", "key_hash", "scopes", "revoked_at"] },
        { name: "accounts", columns: ["id", "name", "currency", "status"] },
        { name: "ledger_entries", columns: ["id", "account_id", "direction", "amount_cents"] },
        { name: "webhook_deliveries", columns: ["id", "event_id", "endpoint", "attempts", "status"] },
      ],
      security: [
        { label: "Keys", value: "Hashed at rest, shown once on issue" },
        { label: "Scopes", value: "Read, write, admin per key" },
        { label: "Webhooks", value: "HMAC SHA-256 signatures" },
        { label: "Revocation", value: "Immediate, with cache purge" },
      ],
      infrastructure: [
        { label: "Gateway", value: "Versioned REST routes" },
        { label: "Services", value: "Core service, Delivery queue" },
        { label: "Data", value: "PostgreSQL 17 + Redis" },
        { label: "Region", value: "eu-west + us-east" },
      ],
      docs: docs(
        "Ledgerline is a payments API for product teams. It accepts transfers, records every ledger entry, schedules payouts, and sends signed webhooks.\n\nThe API gateway validates every request before it reaches Core service.",
        "1. Every write accepts an idempotency key.\n2. Webhooks are signed and retried up to eight times.\n3. API keys are hashed with a short-lived cache.",
        "Which currencies must be supported at launch?\nShould payout batches settle daily or on demand?",
      ),
    },
  };
}

function fullstack(): TemplateContent {
  return {
    items: [
      node(
        "web",
        "frontend",
        "Web app",
        "Operations dashboard and field capture.",
        40,
        200,
        [
          ["Framework", "Next.js"],
          ["Offline", "Draft reports"],
        ],
        [["Build", "next build"]],
      ),
      node(
        "api",
        "api",
        "API layer",
        "Typed endpoints for crews, jobs, and files.",
        300,
        200,
        [
          ["Style", "REST"],
          ["Version", "v1"],
        ],
        [["Timeout", "10 s"]],
      ),
      node(
        "auth",
        "auth",
        "Identity",
        "Crew accounts, roles, and sessions.",
        300,
        20,
        [
          ["Model", "Accounts + roles"],
          ["Provider", "Email + Google"],
        ],
        [["Session", "14 days"]],
      ),
      node(
        "app",
        "backend",
        "App service",
        "Schedules, reports, and file metadata.",
        580,
        200,
        [
          ["Domain", "Field operations"],
          ["Runtime", "Node 24"],
        ],
        [["Replicas", "2"]],
      ),
      node(
        "db",
        "database",
        "Postgres",
        "Jobs, reports, crews, and file records.",
        860,
        70,
        [
          ["Engine", "PostgreSQL 17"],
          ["Mode", "Primary + replica"],
        ],
        [["Pool", "20"]],
      ),
      node(
        "storage",
        "infra",
        "Object storage",
        "Site photos, signed uploads, and exports.",
        860,
        250,
        [
          ["Access", "Signed URLs"],
          ["Lifecycle", "90-day archive"],
        ],
        [["Max upload", "25 MB"]],
      ),
      node(
        "worker",
        "infra",
        "Background jobs",
        "Exports, thumbnails, and reminders.",
        580,
        430,
        [
          ["Engine", "Durable queue"],
          ["Concurrency", "6"],
        ],
        [["Dead letter", "Enabled"]],
      ),
      node(
        "email",
        "external",
        "Email",
        "Daily briefs and report notifications.",
        860,
        450,
        [
          ["Provider", "Transactional email"],
          ["Templates", "5"],
        ],
        [["Retries", "3"]],
      ),
    ],
    edges: [
      edge("web", "api"),
      edge("api", "auth"),
      edge("auth", "db"),
      edge("api", "app"),
      edge("app", "db"),
      edge("app", "storage"),
      edge("app", "worker"),
      edge("worker", "db"),
      edge("worker", "email"),
    ],
    plan: {
      endpoints: [
        { method: "GET", path: "/v1/jobs", summary: "List jobs for the current crew." },
        { method: "POST", path: "/v1/reports", summary: "Submit a site report." },
        { method: "POST", path: "/v1/uploads", summary: "Request a signed upload URL." },
        { method: "GET", path: "/v1/exports/:id", summary: "Download a generated report export." },
      ],
      tables: [
        { name: "crews", columns: ["id", "name", "lead_id", "region"] },
        { name: "jobs", columns: ["id", "crew_id", "site", "starts_at", "status"] },
        { name: "reports", columns: ["id", "job_id", "author_id", "summary", "submitted_at"] },
        { name: "files", columns: ["id", "job_id", "storage_key", "kind", "size_bytes"] },
      ],
      security: [
        { label: "Identity", value: "Account roles + crew scope" },
        { label: "Uploads", value: "Signed URLs expire in 10 minutes" },
        { label: "Files", value: "Private bucket; no public objects" },
        { label: "Sessions", value: "14-day expiry, revoke on role change" },
      ],
      infrastructure: [
        { label: "Frontend", value: "Next.js on edge runtime" },
        { label: "Services", value: "API layer, App service, Background jobs" },
        { label: "Data", value: "PostgreSQL 17 + object storage" },
        { label: "Region", value: "eu-west" },
      ],
      docs: docs(
        "Kestrel is a field operations app. Crew leads schedule jobs, capture site reports, and share files from any device.\n\nFiles go straight from the browser to object storage with short-lived signed URLs.",
        "1. Uploads use signed URLs, never a public bucket.\n2. Exports run as background jobs.\n3. Every record is scoped to one crew.",
        "Should reports work fully offline?\nHow long do site photos need to stay available?",
      ),
    },
  };
}

const BUILDERS: Record<TemplateId, () => TemplateContent> = {
  blank: () => ({
    items: [],
    edges: [],
    plan: {
      endpoints: [],
      tables: [],
      security: [],
      infrastructure: [],
      docs: docs("", "", ""),
    },
  }),
  ecommerce,
  saas,
  ai,
  "rest-api": restApi,
  fullstack,
};

export const TEMPLATES: TemplateDefinition[] = [
  {
    id: "saas",
    name: "SaaS Platform",
    blurb: "Teams, billing, and roles.",
    description: "Multi-tenant workspaces, subscriptions, roles, and billing.",
    status: "Planning",
    build: saas,
  },
  {
    id: "ai",
    name: "AI Application",
    blurb: "Retrieval, models, and usage.",
    description: "Retrieval pipeline, model adapter, evaluations, and usage limits.",
    status: "Planning",
    build: ai,
  },
  {
    id: "rest-api",
    name: "REST API",
    blurb: "Gateway, keys, and webhooks.",
    description: "Versioned API gateway, key management, data layer, and webhooks.",
    status: "Planning",
    build: restApi,
  },
  {
    id: "ecommerce",
    name: "E-commerce Platform",
    blurb: "Storefront, checkout, payouts.",
    description: "Storefront, checkout, inventory, payments, and background jobs.",
    status: "Planning",
    build: ecommerce,
  },
  {
    id: "fullstack",
    name: "Full-stack Application",
    blurb: "Web app, API, and storage.",
    description: "Web app, application service, database, files, and background work.",
    status: "Planning",
    build: fullstack,
  },
];

export const BLANK_TEMPLATE: TemplateDefinition = {
  id: "blank",
  name: "Blank canvas",
  blurb: "Start with an empty sheet.",
  description: "Place your own components, notes, and connections.",
  status: "Planning",
  build: BUILDERS.blank,
};

const TEMPLATE_INDEX = new Map<TemplateId, TemplateDefinition>([
  ...TEMPLATES.map((template) => [template.id, template] as const),
  ["blank", BLANK_TEMPLATE],
]);

export function getTemplate(id: TemplateId): TemplateDefinition {
  return TEMPLATE_INDEX.get(id) ?? BLANK_TEMPLATE;
}

export function buildTemplate(id: TemplateId): TemplateContent {
  return BUILDERS[id]();
}

export function getTemplatePreview(id: TemplateId): {
  items: CanvasItem[];
  edges: CanvasEdge[];
} {
  if (id === "blank") return EMPTY_PREVIEW;
  const content = BUILDERS[id]();
  return { items: content.items, edges: content.edges };
}

export function makeId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

export const DEMO_USER: User = {
  id: "user-demo",
  name: "Alex Morgan",
  email: "architect@example.com",
  createdAt: "2026-11-02T09:00:00.000Z",
};

export const DEMO_PASSWORD = "minddemo";

export function buildSeedProjects(now = Date.now()): Project[] {
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const day = 86_400_000;

  const seeds: Array<{
    id: string;
    templateId: TemplateId;
    name: string;
    description: string;
    status: ProjectStatus;
    age: number;
    edited: number;
    patch?: (content: TemplateContent) => void;
  }> = [
    {
      id: "tallow",
      templateId: "ecommerce",
      name: "Tallow",
      description:
        "Commerce platform for independent makers. Storefront, checkout, payouts, and inventory in one blueprint.",
      status: "Active",
      age: 16 * day,
      edited: 22 * 60_000,
    },
    {
      id: "orbit",
      templateId: "saas",
      name: "Orbit",
      description:
        "Team scheduling platform with shared calendars, billing, and booking rules.",
      status: "Planning",
      age: 9 * day,
      edited: 3 * 3_600_000,
    },
    {
      id: "ledgerline",
      templateId: "rest-api",
      name: "Ledgerline",
      description:
        "Payments API for reconciliation, payout ledgers, and signed webhooks.",
      status: "Review",
      age: 12 * day,
      edited: 26 * 3_600_000,
    },
    {
      id: "lumen",
      templateId: "ai",
      name: "Lumen",
      description:
        "AI research assistant with cited answers, workspace memory, and usage controls.",
      status: "Active",
      age: 6 * day,
      edited: 2 * day,
    },
    {
      id: "kestrel",
      templateId: "fullstack",
      name: "Kestrel",
      description:
        "Field operations app for scheduling crews, capturing site reports, and sharing files.",
      status: "Archived",
      age: 30 * day,
      edited: 7 * day,
    },
  ];

  return seeds.map((seed) => {
    const content = BUILDERS[seed.templateId]();
    seed.patch?.(content);
    return {
      id: seed.id,
      name: seed.name,
      description: seed.description,
      templateId: seed.templateId,
      status: seed.status,
      createdAt: ago(seed.age),
      updatedAt: ago(seed.edited),
      items: content.items,
      edges: content.edges,
      plan: content.plan,
    };
  });
}

export const ACTIVITY_MESSAGES: Record<ActivityKind, string> = {
  architecture: "Architecture updated",
  schema: "Database schema modified",
  security: "Security configuration changed",
  planning: "Project planning activity",
};

export function buildSeedActivity(now = Date.now()): Activity[] {
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;
  const items: Array<[ActivityKind, string, string, number]> = [
    ["architecture", "tallow", "Tallow", 22 * minute],
    ["schema", "tallow", "Tallow", 2 * hour],
    ["security", "orbit", "Orbit", 5 * hour],
    ["planning", "lumen", "Lumen", 1 * day],
    ["architecture", "ledgerline", "Ledgerline", 2 * day],
    ["planning", "kestrel", "Kestrel", 7 * day],
  ];
  return items.map(([kind, projectId, projectName, offset], index) => ({
    id: `seed-activity-${index}`,
    projectId,
    projectName,
    kind,
    message: ACTIVITY_MESSAGES[kind],
    at: ago(offset),
  }));
}

// Re-exported for components that only need the group shape.
export type { CanvasGroup };
