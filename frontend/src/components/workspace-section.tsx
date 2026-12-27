"use client";

import { useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { BlueprintDiagram } from "@/components/blueprint-diagram";
import { LockIcon } from "@/components/icons";
import {
  AnimatedHeading,
  Chapter,
  cx,
  PixelReveal,
  PixelMark,
  Reveal,
} from "@/components/ui";

const TABS = [
  { id: "architecture", label: "Architecture" },
  { id: "schema", label: "Schema" },
  { id: "api", label: "API" },
  { id: "auth", label: "Auth" },
  { id: "infra", label: "Infra" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const DECISIONS = [
  {
    state: "ACCEPTED",
    title: "API-first contracts",
    note: "Every surface reads from one typed schema.",
  },
  {
    state: "ACCEPTED",
    title: "Postgres as source of truth",
    note: "Bookings, payments, and payouts share one ledger.",
  },
  {
    state: "OPEN",
    title: "Inventory hold window",
    note: "10 minutes. Needs a product decision.",
  },
];

const TABLES = [
  {
    name: "users",
    rows: [
      ["PK", "id", "uuid"],
      ["", "email", "citext"],
      ["", "role", "enum"],
      ["", "created_at", "timestamptz"],
    ],
  },
  {
    name: "listings",
    rows: [
      ["PK", "id", "uuid"],
      ["FK", "maker_id", "uuid"],
      ["", "title", "text"],
      ["", "price_cents", "int"],
      ["", "status", "enum"],
    ],
  },
  {
    name: "bookings",
    rows: [
      ["PK", "id", "uuid"],
      ["FK", "listing_id", "uuid"],
      ["FK", "customer_id", "uuid"],
      ["", "status", "enum"],
      ["", "starts_at", "timestamptz"],
    ],
  },
];

const ENDPOINTS = [
  {
    method: "POST",
    path: "/v1/bookings",
    title: "Create a booking hold",
    copy: "Places a 10-minute hold on a listing for the signed-in customer.",
    request: [
      "{",
      '  "listingId": "lst_8f2",',
      '  "startsAt": "2026-06-14T10:00Z"',
      "}",
    ],
    response: [
      "{",
      '  "id": "bkg_41c",',
      '  "status": "held",',
      '  "expiresAt": "2026-06-14T09:20Z"',
      "}",
    ],
  },
  {
    method: "GET",
    path: "/v1/listings",
    title: "Search listings",
    copy: "Returns published listings for a city and date window.",
    request: [
      "GET /v1/listings?city=lisbon",
      "    &from=2026-06-14",
      "    &to=2026-06-16",
    ],
    response: [
      "{",
      '  "items": ["lst_8f2", "lst_2a9"],',
      '  "nextCursor": null',
      "}",
    ],
  },
  {
    method: "POST",
    path: "/v1/payments/intent",
    title: "Start a payment",
    copy: "Creates a payment intent for a held booking. Core owns the adapter.",
    request: [
      "{",
      '  "bookingId": "bkg_41c"',
      "}",
    ],
    response: [
      "{",
      '  "clientSecret": "pi_…_secret",',
      '  "amount": 8400,',
      '  "currency": "eur"',
      "}",
    ],
  },
  {
    method: "DELETE",
    path: "/v1/bookings/:id",
    title: "Release a booking",
    copy: "Cancels a held booking and returns inventory to the listing.",
    request: ["DELETE /v1/bookings/bkg_41c", "Authorization: Bearer <session>"],
    response: ["204 No Content"],
  },
];

const AUTH_FLOW = [
  { code: "01", label: "Request", note: "HTTPS" },
  { code: "02", label: "Session", note: "HttpOnly" },
  { code: "03", label: "Policy", note: "Role check" },
  { code: "04", label: "Resource", note: "Scoped read" },
];

const PERMISSIONS = [
  { role: "Guest", cells: [true, false, false, false] },
  { role: "Customer", cells: [true, true, false, false] },
  { role: "Maker", cells: [true, false, true, false] },
  { role: "Admin", cells: [true, true, true, true] },
];

function PanelHead({ label, meta }: { label: string; meta?: string }) {
  return (
    <div className="ws-panel-head">
      <span>{label}</span>
      {meta && <span>{meta}</span>}
    </div>
  );
}

function ArchitecturePanel() {
  return (
    <div className="ws-arch">
      <div className="ws-canvas">
        <PanelHead label="SYSTEM / BLUEPRINT v0.4" meta="6 components · 6 links" />
        <div className="ws-canvas-diagram">
          <BlueprintDiagram
            compact
            label="Workspace blueprint: web app, edge, API, auth, core, and Postgres."
          />
        </div>
      </div>

      <div className="ws-decisions">
        <div className="ws-subhead">
          <span>Decisions</span>
          <span>03</span>
        </div>
        <ul>
          {DECISIONS.map((decision) => (
            <li key={decision.title}>
              <span className={cx("ws-state", decision.state === "OPEN" && "is-open")}>
                {decision.state}
              </span>
              <strong>{decision.title}</strong>
              <p>{decision.note}</p>
            </li>
          ))}
        </ul>
        <div className="ws-linked">
          <span>LINKED ARTIFACTS</span>
          architecture.json · schema.prisma
        </div>
      </div>
    </div>
  );
}

function SchemaPanel() {
  return (
    <div className="ws-schema">
      <div className="ws-tables">
        {TABLES.map((table) => (
          <div className="ws-table" key={table.name}>
            <div className="ws-table-head">
              <span>{table.name}</span>
              <span>{table.rows.length} cols</span>
            </div>
            {table.rows.map(([key, name, type]) => (
              <div className="ws-table-row" key={name}>
                <span className="ws-table-key">{key || "·"}</span>
                <span className="ws-table-name">{name}</span>
                <span className="ws-table-type">{type}</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <aside className="ws-relations">
        <div className="ws-subhead">
          <span>Relations</span>
          <span>04</span>
        </div>
        <ul>
          <li>
            <span>users</span>
            <i>1 → n</i>
            <span>listings</span>
          </li>
          <li>
            <span>users</span>
            <i>1 → n</i>
            <span>bookings</span>
          </li>
          <li>
            <span>listings</span>
            <i>1 → n</i>
            <span>bookings</span>
          </li>
          <li>
            <span>bookings</span>
            <i>1 → 1</i>
            <span>payments</span>
          </li>
        </ul>
        <p className="ws-relation-note">
          A booking holds inventory. A payment confirms it. Nothing updates a
          booking outside Core.
        </p>
        <div className="ws-linked">
          <span>GENERATED</span>
          ER view · Prisma schema
        </div>
      </aside>
    </div>
  );
}

function ApiPanel() {
  const [selected, setSelected] = useState(0);
  const endpoint = ENDPOINTS[selected];

  return (
    <div className="ws-api">
      <div className="ws-endpoints">
        <div className="ws-subhead">
          <span>Endpoints</span>
          <span>04</span>
        </div>
        <div className="ws-endpoint-list" role="group" aria-label="API endpoints">
          {ENDPOINTS.map((item, index) => (
            <button
              key={item.path}
              type="button"
              className={cx("ws-endpoint", selected === index && "is-active")}
              onClick={() => setSelected(index)}
              aria-pressed={selected === index}
            >
              <span
                className={cx(
                  "ws-method",
                  item.method === "GET" && "is-muted",
                  item.method === "DELETE" && "is-outline",
                )}
              >
                {item.method}
              </span>
              <span className="ws-endpoint-path">{item.path}</span>
            </button>
          ))}
        </div>
        <div className="ws-linked">
          <span>CONTRACT</span>
          api.openapi.yaml · v1
        </div>
      </div>

      <div className="ws-endpoint-detail">
        <div className="ws-endpoint-heading">
          <div>
            <span className="ws-method">{endpoint.method}</span>
            <h4>{endpoint.path}</h4>
          </div>
          <span className="ws-auth-pill">
            <LockIcon />
            Session
          </span>
        </div>
        <p className="ws-endpoint-copy">{endpoint.title}. {endpoint.copy}</p>

        <div className="ws-code-grid">
          <div className="ws-code">
            <div className="ws-code-head">
              <span>REQUEST</span>
              <span>JSON</span>
            </div>
            <pre>
              <code>{endpoint.request.join("\n")}</code>
            </pre>
          </div>
          <div className="ws-code">
            <div className="ws-code-head">
              <span>RESPONSE</span>
              <span>{endpoint.method === "POST" ? "201" : endpoint.method === "DELETE" ? "204" : "200"}</span>
            </div>
            <pre>
              <code>{endpoint.response.join("\n")}</code>
            </pre>
          </div>
        </div>
        <div className="ws-endpoint-meta">
          <span>RATE / 60 req/min per user</span>
          <span>VALIDATION / zod schema</span>
        </div>
      </div>
    </div>
  );
}

function AuthPanel() {
  return (
    <div className="ws-auth">
      <div className="ws-auth-main">
        <div className="ws-subhead">
          <span>Request path</span>
          <span>DENY BY DEFAULT</span>
        </div>
        <div className="ws-auth-flow" role="img" aria-label="Auth flow: request, session, policy, resource.">
          {AUTH_FLOW.map((step, index) => (
            <div className="ws-auth-step-wrap" key={step.code}>
              <div className="ws-auth-step">
                <span>{step.code}</span>
                <strong>{step.label}</strong>
                <em>{step.note}</em>
              </div>
              {index < AUTH_FLOW.length - 1 && (
                <span className="ws-auth-link" aria-hidden="true" />
              )}
            </div>
          ))}
        </div>

        <div className="ws-auth-checks">
          <div>
            <span>BASELINE</span>
            <strong>Argon2id password hashes</strong>
          </div>
          <div>
            <span>SESSIONS</span>
            <strong>HttpOnly, rotated, revocable</strong>
          </div>
          <div>
            <span>EDGE LIMIT</span>
            <strong>60 requests / minute / user</strong>
          </div>
          <div>
            <span>POLICY</span>
            <strong>Scope every read to its owner</strong>
          </div>
        </div>
      </div>

      <aside className="ws-perms">
        <div className="ws-subhead">
          <span>Policy matrix</span>
          <span>04 ROLES</span>
        </div>
        <div className="ws-matrix" role="table" aria-label="Role permissions">
          <div className="ws-matrix-row ws-matrix-head" role="row">
            <span role="columnheader">Role</span>
            <span role="columnheader">Read</span>
            <span role="columnheader">Book</span>
            <span role="columnheader">List</span>
            <span role="columnheader">Admin</span>
          </div>
          {PERMISSIONS.map((row) => (
            <div className="ws-matrix-row" role="row" key={row.role}>
              <span role="rowheader">{row.role}</span>
              {row.cells.map((allowed, index) => (
                <span
                  key={index}
                  role="cell"
                  className={allowed ? "is-allowed" : "is-denied"}
                  aria-label={allowed ? "allowed" : "denied"}
                >
                  {allowed ? "●" : "–"}
                </span>
              ))}
            </div>
          ))}
        </div>
        <p className="ws-relation-note">
          Every protected route resolves a session, then a policy. There is no
          shortcut around it.
        </p>
      </aside>
    </div>
  );
}

function InfraNode({
  code,
  name,
  note,
}: {
  code: string;
  name: string;
  note: string;
}) {
  return (
    <div className="infra-node">
      <span className="infra-code">{code}</span>
      <strong>{name}</strong>
      <em>{note}</em>
    </div>
  );
}

function InfraPanel() {
  return (
    <div className="ws-infra">
      <div className="ws-infra-main">
        <div className="ws-subhead">
          <span>Topology</span>
          <span>2 REGIONS</span>
        </div>

        <div
          className="infra-flow"
          role="img"
          aria-label="Infrastructure topology: DNS to edge to app runtime to Postgres. App runtime also sends work to a queue, worker, and email provider."
        >
          <div className="infra-chain">
            <InfraNode code="01" name="DNS" note="Managed" />
            <span className="infra-arrow" aria-hidden="true" />
            <InfraNode code="02" name="Edge" note="CDN + WAF" />
            <span className="infra-arrow" aria-hidden="true" />
            <InfraNode code="03" name="App runtime" note="Node 22" />
            <span className="infra-arrow" aria-hidden="true" />
            <InfraNode code="04" name="Postgres" note="Primary + replica" />
          </div>
          <div className="infra-branch" aria-hidden="true">
            <span className="infra-branch-line" />
            <span>ASYNC WORK</span>
          </div>
          <div className="infra-chain infra-chain-secondary">
            <InfraNode code="05" name="Queue" note="Redis streams" />
            <span className="infra-arrow" aria-hidden="true" />
            <InfraNode code="06" name="Worker" note="Retries + backoff" />
            <span className="infra-arrow" aria-hidden="true" />
            <InfraNode code="07" name="Email" note="Transactional" />
          </div>
        </div>

        <div className="ws-infra-notes">
          <div>
            <span>BOUNDARY</span>
            <strong>Only the app tier reaches Postgres.</strong>
          </div>
          <div>
            <span>FAILURE</span>
            <strong>Writes retry in the queue. Holds expire on a timer.</strong>
          </div>
        </div>
      </div>

      <aside className="ws-env">
        <div className="ws-subhead">
          <span>Environment</span>
          <span>PRODUCTION</span>
        </div>
        <dl>
          <div>
            <dt>Runtime</dt>
            <dd>Node 22 · containers</dd>
          </div>
          <div>
            <dt>Database</dt>
            <dd>Postgres 16 · managed</dd>
          </div>
          <div>
            <dt>Queue</dt>
            <dd>Redis streams</dd>
          </div>
          <div>
            <dt>Regions</dt>
            <dd>eu-west · us-east</dd>
          </div>
          <div>
            <dt>Secrets</dt>
            <dd>Injected at runtime</dd>
          </div>
        </dl>
        <div className="ws-linked">
          <span>GUARDRAIL</span>
          No database access from the client.
        </div>
      </aside>
    </div>
  );
}

function ActivePanel({ tab }: { tab: TabId }) {
  if (tab === "architecture") return <ArchitecturePanel />;
  if (tab === "schema") return <SchemaPanel />;
  if (tab === "api") return <ApiPanel />;
  if (tab === "auth") return <AuthPanel />;
  return <InfraPanel />;
}

const PRINCIPLES = [
  {
    index: "01",
    title: "Links over lists",
    copy: "Every artifact points to the decisions it depends on. Change one and the rest stays in view.",
  },
  {
    index: "02",
    title: "One source of truth",
    copy: "Schema, contracts, policy, and infrastructure live together instead of in separate folders.",
  },
  {
    index: "03",
    title: "Review before build",
    copy: "Find the missing boundary while it is still a paragraph, not a production incident.",
  },
];

export function WorkspaceSection() {
  const [active, setActive] = useState<TabId>("architecture");
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    setActive(TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <section id="workspace" className="section workspace-section" aria-labelledby="workspace-title">
      <div className="section-pad">
        <Chapter index="03" label="The workspace" note="FIG. 03 — BLUEPRINT VIEW" />

        <div className="section-head">
          <AnimatedHeading
            id="workspace-title"
            lines={[{ text: "One workspace." }, { text: "Every decision.", muted: true }]}
          />
          <Reveal className="section-lede" delay={0.12}>
            <p>
              Each project gets its own engineering workspace. Architecture, data,
              contracts, access, and infrastructure live together and stay linked.
            </p>
          </Reveal>
        </div>

        <Reveal delay={0.08} y={28}>
          <div className="workspace-shell">
            <div className="ws-chrome">
              <div className="ws-project">
                <span className="ws-project-mark">
                  <PixelMark />
                </span>
                <span className="ws-project-name">Tallow</span>
                <span className="ws-project-divider">/</span>
                <span className="ws-project-meta">Commerce platform</span>
              </div>
              <div className="ws-chrome-right">
                <span className="ws-status">
                  <i aria-hidden="true" />
                  PLANNING
                </span>
                <span className="ws-version">v0.4</span>
              </div>
            </div>

            <div className="ws-tabbar">
              <div
                className="ws-tabs"
                role="tablist"
                aria-label="Workspace views"
              >
                {TABS.map((tab, index) => (
                  <button
                    key={tab.id}
                    ref={(element) => {
                      tabRefs.current[index] = element;
                    }}
                    type="button"
                    role="tab"
                    id={`${baseId}-tab-${tab.id}`}
                    aria-selected={active === tab.id}
                    aria-controls={`${baseId}-panel`}
                    tabIndex={active === tab.id ? 0 : -1}
                    className={cx("ws-tab", active === tab.id && "is-active")}
                    onClick={() => setActive(tab.id)}
                    onKeyDown={(event) => onTabKeyDown(event, index)}
                  >
                    {active === tab.id && (
                      <motion.span
                        className="ws-tab-bg"
                        layoutId={`${baseId}-tab-bg`}
                        transition={{ type: "spring", bounce: 0.1, duration: 0.45 }}
                      />
                    )}
                    <span className="ws-tab-label">{tab.label}</span>
                  </button>
                ))}
              </div>
              <span className="ws-tab-meta">BLUEPRINT / 05 VIEWS</span>
            </div>

            <div
              className="ws-panel"
              id={`${baseId}-panel`}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${active}`}
            >
              <div className="ws-panel-inner" key={active}>
                <ActivePanel tab={active} />
                <PixelReveal cols={14} rows={8} />
              </div>
            </div>
          </div>
        </Reveal>

        <div className="principles">
          {PRINCIPLES.map((principle, index) => (
            <Reveal className="principle" key={principle.index} delay={index * 0.08}>
              <span className="principle-index">{principle.index}</span>
              <h3>{principle.title}</h3>
              <p>{principle.copy}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
