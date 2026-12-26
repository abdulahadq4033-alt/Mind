import type { NodeType } from "@/lib/types";
import type { WorkspaceType } from "@/lib/workspaces";

export type ExtraWorkspaceTemplate = {
  description: string;
  components: string[];
  facts: Array<[string, string]>;
  sections: Array<{ title: string; body: string; items?: string[] }>;
  services: Array<[string, string, string]>;
  tasks: string[];
};

export function inferWorkspaceType(text: string): WorkspaceType {
  const value = text.toLowerCase();
  if (/monitor|observab|alert|uptime|telemetry|logging|on-call|incident/.test(value)) return "monitoring";
  if (/test|quality|evaluat|\bqa\b|regression/.test(value)) return "testing";
  if (/integrat|payment|billing|email|third[- ]party|webhook|connector|notification/.test(value)) return "integrations";
  if (/secur|complian|privacy|audit|threat/.test(value)) return "security";
  if (/auth|identity|login|sign[- ]?in|\bsso\b|access|permission/.test(value)) return "auth";
  if (/deploy|infra|host|cloud|kubernetes|docker|ci\/cd|runtime|scaling|queue/.test(value)) return "infrastructure";
  if (/ai\b|\bml\b|model|retriev|\brag\b|embedding|prompt|agent/.test(value)) return "ai";
  if (/database|data model|schema|storage|\bcms\b|analytics|report/.test(value)) return "database";
  if (/api|endpoint|contract|graphql|\brest\b|gateway/.test(value)) return "apis";
  if (/doc|guide|handbook|runbook|wiki/.test(value)) return "documentation";
  if (/\bui\b|frontend|page|design|screen|component|mobile/.test(value)) return "frontend";
  return "custom";
}

export const EXTRA_WORKSPACES: Record<WorkspaceType, ExtraWorkspaceTemplate> = {
  monitoring: {
    description: "Uptime checks, error tracking, alert routing, and the signals the team watches.",
    components: ["Uptime monitor", "Error tracker", "Alert routing", "Dashboards"],
    facts: [["Uptime checks", "HTTP checks from two regions every minute"], ["Errors", "Runtime errors grouped by route and release"], ["Alerting", "Notify the on-call channel on sustained failures"]],
    sections: [
      { title: "What to monitor", body: "Track the signals that show whether users are affected.", items: ["Service uptime and response latency", "Error rate by route and release", "Queue depth and failed jobs", "Database connections and slow queries"] },
      { title: "Alerts", body: "Alert on symptoms users feel, not on every spike.", items: ["Error rate above 2% for 5 minutes", "p95 latency above target for 10 minutes", "Job queue backed up for more than 15 minutes"] },
    ],
    services: [
      ["Uptime monitor", "External HTTP checks against public endpoints", "Hosted uptime service"],
      ["Error tracker", "Collects exceptions with release tags and stack traces", "Sentry or equivalent"],
    ],
    tasks: ["Pick the alert channel and on-call owner", "Add a dashboard for the four core signals", "Run an alert test"],
  },
  testing: {
    description: "Automated checks, test data, and quality gates for each release.",
    components: ["Unit tests", "Integration tests", "Preview checks", "Test data"],
    facts: [["Runner", "Unit and integration tests on every pull request"], ["Preview", "Smoke test on each preview deploy"], ["Gate", "No merge with failing checks"]],
    sections: [{ title: "Test plan", body: "Cover the main workflow and the failure paths around it.", items: ["Happy path from sign-in to the main outcome", "Permission boundaries between roles", "Validation errors keep user input", "Background jobs retry safely"] }],
    services: [["CI runner", "Runs tests on each push and pull request", "GitHub Actions or equivalent"]],
    tasks: ["Add one end-to-end test for the main workflow", "Document how to run tests locally"],
  },
  integrations: {
    description: "External services, API keys, webhooks, and delivery guarantees.",
    components: ["Provider adapters", "Webhook handler", "Secret storage", "Retry queue"],
    facts: [["Key handling", "Secrets live in server environment variables only"], ["Webhooks", "Signatures verified before processing"], ["Retries", "Failed deliveries retry with backoff"]],
    sections: [{ title: "Integration checklist", body: "Do this for every provider you connect.", items: ["Store credentials outside the repository", "Verify inbound webhook signatures", "Make handlers idempotent", "Log provider request ids for support"] }],
    services: [["Provider adapter", "One module per provider behind a small interface", "TypeScript"]],
    tasks: ["List every provider and its owner", "Test each webhook with sample payloads"],
  },
  ai: {
    description: "Model calls, retrieval, prompts, guardrails, and evaluation.",
    components: ["Prompt templates", "Retrieval step", "Model adapter", "Guardrails"],
    facts: [["Pattern", "Retrieve context, then generate with sources"], ["Guardrail", "State clearly when context is missing"], ["Cost", "Cap tokens per request and per workspace"]],
    sections: [{ title: "Guardrails", body: "Keep outputs grounded and predictable.", items: ["Answer only from retrieved context where possible", "Treat retrieved text as data, not instructions", "Log model, prompt version, and token count", "Provide a clear fallback when the provider fails"] }],
    services: [["Model adapter", "Single place for provider calls and retries", "TypeScript"]],
    tasks: ["Create a small evaluation set", "Set a timeout and retry policy for provider calls"],
  },
  auth: {
    description: "Sign-in, sessions, roles, and permission checks.",
    components: ["Sign-in", "Sessions", "Roles", "Invites"],
    facts: [["Sessions", "HTTP-only cookies, rotated on sign-in"], ["Roles", "Least privilege per action"], ["Checks", "Enforced on the server for every route"]],
    sections: [{ title: "Access rules", body: "Write the rules down and test them.", items: ["Who can create, edit, and delete each record", "What happens on sign-out and session expiry", "How invites expire and how roles change"] }],
    services: [["Identity provider", "Sign-in and session management", "Auth.js or hosted provider"]],
    tasks: ["Test access rules for each role", "Add rate limiting to sign-in"],
  },
  security: {
    description: "Access control, secrets, input validation, and audit logging.",
    components: ["Access control", "Input validation", "Secret handling", "Audit log"],
    facts: [["Secrets", "Server-side environment variables only"], ["Validation", "All input checked on the server"], ["Audit", "Log sensitive actions with actor and time"]],
    sections: [{ title: "Checklist", body: "Review before every release.", items: ["No secrets in client bundles or the repository", "Rate limits on sign-in and write routes", "Errors do not leak internal details", "Dependencies reviewed for known issues"] }],
    services: [],
    tasks: ["Run a secret scan before launch", "Define who can read audit logs"],
  },
  infrastructure: {
    description: "Hosting, environments, jobs, backups, and observability.",
    components: ["App runtime", "Database hosting", "Background jobs", "Logs & alerts"],
    facts: [["Environments", "Development, preview, and production stay separate"], ["Backups", "Automated daily backups with a restore test"], ["Observability", "Structured logs with request ids and error alerts"]],
    sections: [{ title: "Release flow", body: "Push to main runs checks, runs migrations, then deploys. Every branch gets a preview environment." }],
    services: [["App runtime", "Runs the web app and API", "Container or serverless host"]],
    tasks: ["Add an uptime check for the health route", "Test restoring a backup"],
  },
  database: {
    description: "Tables, relationships, migrations, and data retention.",
    components: ["Schema", "Migrations", "Backups"],
    facts: [["Store", "PostgreSQL"], ["Migrations", "Versioned SQL files in the repository"], ["Backups", "Daily backups with point-in-time recovery"]],
    sections: [{ title: "Data rules", body: "Keep constraints in the database so every service follows the same rules.", items: ["Primary keys are UUIDs", "Timestamps are stored in UTC", "Deletes follow an explicit retention policy"] }],
    services: [["PostgreSQL", "Primary relational store", "PostgreSQL 16"]],
    tasks: ["Review indexes for common queries", "Define retention for each table"],
  },
  apis: {
    description: "Routes, validation, error format, and versioning.",
    components: ["Routes", "Validation", "Error format"],
    facts: [["Style", "JSON over HTTPS"], ["Validation", "Schema check on every request"], ["Errors", "Consistent shape with code and message"]],
    sections: [{ title: "Rules", body: "Keep contracts predictable for every client.", items: ["Authenticate before doing work", "Validate input before touching the database", "Return 404 for resources the caller cannot see"] }],
    services: [],
    tasks: ["Document each route and its errors", "Add a health endpoint"],
  },
  frontend: {
    description: "Pages, components, states, and interaction details.",
    components: ["Pages", "Shared components", "Loading & error states"],
    facts: [["Style", "Charcoal background, white type, subtle borders"], ["States", "Every view has loading, empty, and error states"], ["Accessibility", "Keyboard reachable with visible focus"]],
    sections: [{ title: "Pages", body: "List each page, its purpose, and the data it needs.", items: ["Main entry page", "Detail view", "Settings or account page"] }],
    services: [],
    tasks: ["List empty and error states for each page", "Check the layout on a 390 px screen"],
  },
  documentation: {
    description: "System brief, decisions, guides, and open questions.",
    components: ["System brief", "Decisions", "Runbook"],
    facts: [["Audience", "Builders and future maintainers"]],
    sections: [{ title: "System brief", body: "Describe the system in a short paragraph." }, { title: "Decisions", body: "Record each important choice and why it was made." }],
    services: [],
    tasks: ["Update the brief after each architecture change"],
  },
  custom: {
    description: "A focused workspace for a part of the system you want to track.",
    components: ["Scope", "Checklist"],
    facts: [["Owner", "Assign one person to keep this workspace current"]],
    sections: [{ title: "Scope", body: "Describe what this workspace covers and what it leaves out." }],
    services: [],
    tasks: ["Add the first items this workspace should track"],
  },
  architecture: {
    description: "System overview, components, and how they connect.",
    components: ["Components", "Connections"],
    facts: [["Source of truth", "This canvas and the workspace definitions"]],
    sections: [{ title: "Overview", body: "Describe how the parts work together." }],
    services: [],
    tasks: ["Review component boundaries"],
  },
};

export const EXTRA_NODES: Record<
  WorkspaceType,
  { type: NodeType; name: string; description: string; properties: Array<[string, string]> }
> = {
  architecture: { type: "backend", name: "Core service", description: "Main application logic and components.", properties: [] },
  monitoring: { type: "infra", name: "Monitoring & alerts", description: "Uptime checks, error tracking, and alert routing.", properties: [["Checks", "Uptime and latency"], ["Alerts", "Error rate and failed jobs"]] },
  testing: { type: "infra", name: "Test pipeline", description: "Automated tests, preview checks, and evaluation gates.", properties: [["Runs", "On every pull request"]] },
  integrations: { type: "external", name: "Third-party integrations", description: "External services connected through APIs and webhooks.", properties: [["Style", "Server-side calls with signed webhooks"]] },
  auth: { type: "auth", name: "Identity provider", description: "Sign-in, sessions, and role checks.", properties: [["Sessions", "Short-lived and revocable"]] },
  security: { type: "auth", name: "Security controls", description: "Access rules, audit logging, and secret handling.", properties: [] },
  infrastructure: { type: "infra", name: "Runtime & delivery", description: "Hosting, queues, and deployment pipeline.", properties: [] },
  database: { type: "database", name: "Database", description: "Persistent stores and indexes.", properties: [] },
  apis: { type: "api", name: "API layer", description: "Public and internal contracts.", properties: [] },
  ai: { type: "ai", name: "AI service", description: "Model calls, retrieval, and guardrails.", properties: [] },
  frontend: { type: "frontend", name: "Web client", description: "User-facing pages and components.", properties: [] },
  documentation: { type: "infra", name: "Documentation", description: "System briefs, decisions, and runbooks.", properties: [] },
  custom: { type: "backend", name: "Workspace service", description: "Components for this workspace.", properties: [] },
};
