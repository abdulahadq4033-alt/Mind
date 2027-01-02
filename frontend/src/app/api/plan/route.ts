import { NextResponse } from "next/server";
import {
  getPlanningStatus,
  localEngineInfo,
  modelConfig,
  modelEngineInfo,
  preparePlan,
} from "@/lib/planning/engine";
import { refineProposalLocal, requestModelPlan } from "@/lib/planning/refine";
import { runResearch } from "@/lib/planning/research";
import { WORKSPACE_TYPES, validateProposal, type PlanningProposal } from "@/lib/workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlanStageId = "understanding" | "research" | "planning";
type PlanEvent =
  | {
      type: "stage";
      stage: PlanStageId;
      status: "start" | "done";
      label: string;
      detail?: string;
    }
  | { type: "result"; proposal: PlanningProposal; note?: string }
  | { type: "error"; message: string };

type PlanRequest =
  | { mode: "create"; prompt: string; name?: string }
  | { mode: "refine"; prompt: string; proposal: PlanningProposal };

function parseRequest(
  body: unknown,
): { ok: true; request: PlanRequest } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Send a JSON object." };
  }
  const data = body as Record<string, unknown>;
  const mode = data.mode === "create" || data.mode === "refine" ? data.mode : null;
  if (!mode) return { ok: false, message: "Set mode to create or refine." };
  const prompt = typeof data.prompt === "string" ? data.prompt.trim() : "";
  if (mode === "create") {
    if (prompt.length < 8) {
      return { ok: false, message: "Describe your idea in at least 8 characters." };
    }
    if (prompt.length > 6000) {
      return { ok: false, message: "Keep the description under 6000 characters." };
    }
    const name =
      typeof data.name === "string" ? data.name.trim().slice(0, 60) : "";
    return {
      ok: true,
      request: { mode, prompt, ...(name ? { name } : {}) },
    };
  }
  if (prompt.length < 2) {
    return { ok: false, message: "Describe the change you want." };
  }
  if (prompt.length > 2000) {
    return { ok: false, message: "Keep the change request under 2000 characters." };
  }
  const checked = validateProposal(data.proposal);
  if (!checked.ok) {
    return { ok: false, message: checked.errors[0] ?? "The plan is not valid." };
  }
  return { ok: true, request: { mode, prompt, proposal: checked.value } };
}

export async function GET() {
  return NextResponse.json({ ok: true, ...getPlanningStatus() });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Send a valid JSON body." },
      { status: 400 },
    );
  }
  const parsed = parseRequest(body);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, message: parsed.message }, { status: 400 });
  }
  const input = parsed.request;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: PlanEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          /* The client closed the stream. */
        }
      };
      try {
        if (input.mode === "create") {
          send({ type: "stage", stage: "understanding", status: "start", label: "Understanding your idea" });
          const { blueprint, proposal: base } = preparePlan(input.prompt, input.name);

          // Query FastAPI project-aware classification & research engine when available.
          let backendSpec: Record<string, unknown> | null = null;
          try {
            const apiUrl = (
              process.env.INTERNAL_API_URL ??
              process.env.NEXT_PUBLIC_API_URL ??
              "http://127.0.0.1:8000"
            ).replace(/\/+$/, "");
            const beResp = await fetch(`${apiUrl}/api/v1/planning/generate`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                description: input.prompt,
                name: input.name || base.name,
                enable_live_github: true,
              }),
              signal: AbortSignal.timeout(6000),
            });
            if (beResp.ok) {
              backendSpec = (await beResp.json()) as Record<string, unknown>;
            }
          } catch {
            /* Fall back to local rule-based planner if backend is unreachable. */
          }

          const backendClass =
            backendSpec && typeof backendSpec.classification === "object" && backendSpec.classification
              ? (backendSpec.classification as Record<string, unknown>)
              : null;
          const resolvedCategory =
            backendClass && typeof backendClass.project_category === "string"
              ? backendClass.project_category
              : base.category;

          const followUpCount = base.understanding.followUps.length;
          send({
            type: "stage",
            stage: "understanding",
            status: "done",
            label: "Understanding your idea",
            detail: `Category: ${resolvedCategory} · ${base.understanding.functional.length} requirements found${
              followUpCount
                ? ` · ${followUpCount} follow-up ${followUpCount === 1 ? "question" : "questions"}`
                : ""
            }`,
          });

          send({ type: "stage", stage: "research", status: "start", label: "Researching real examples" });
          const research = await runResearch(blueprint, base.technologies);
          if (backendSpec && Array.isArray(backendSpec.repository_references)) {
            for (const rawRef of backendSpec.repository_references) {
              if (!rawRef || typeof rawRef !== "object") continue;
              const r = rawRef as Record<string, unknown>;
              const url = typeof r.url === "string" ? r.url : "";
              const name = typeof r.name === "string" ? r.name : "";
              if (url && name && !research.references.some((existing) => existing.url === url)) {
                research.references.unshift({
                  id: `be-${name.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`,
                  title: name,
                  url,
                  source: "github",
                  pattern: Array.isArray(r.patterns) && r.patterns.length > 0 ? String(r.patterns[0]) : "Architecture pattern",
                  why: typeof r.description === "string" && r.description ? r.description : "Identified by Mind research agent",
                  limitations: [],
                  verified: true,
                  meta: typeof r.license === "string" ? `License: ${r.license}` : undefined,
                });
              }
            }
          }
          const githubCount = research.references.filter((ref) => ref.source === "github").length;
          const docsCount = research.references.filter((ref) => ref.source === "docs").length;
          send({
            type: "stage",
            stage: "research",
            status: "done",
            label: "Researching real examples",
            detail:
              research.status === "live"
                ? `${githubCount} GitHub ${githubCount === 1 ? "repository" : "repositories"} · ${docsCount} verified official ${docsCount === 1 ? "page" : "pages"}`
                : research.status === "none"
                  ? "Searches returned no matching references"
                  : "Live sources were not reachable",
          });

          send({ type: "stage", stage: "planning", status: "start", label: "Building your proposal" });
          const asObject = (value: unknown): Record<string, unknown> | null =>
            value && typeof value === "object" && !Array.isArray(value)
              ? (value as Record<string, unknown>)
              : null;
          const asStringList = (value: unknown): string[] =>
            Array.isArray(value)
              ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
              : [];

          const backendPlan = asObject(backendSpec?.plan);
          const backendNodes =
            backendSpec && Array.isArray(backendSpec.nodes)
              ? (backendSpec.nodes as Array<Record<string, unknown>>).map((n, idx) => {
                  const rawTitle = typeof n.title === "string" ? n.title.trim() : "";
                  const rawName = typeof n.name === "string" ? n.name.trim() : "";
                  const nodeName = rawTitle || rawName || `Component ${idx + 1}`;
                  const cat = String(n.category ?? "").toLowerCase();
                  const ntype = String(n.node_type ?? "").toLowerCase();
                  const mappedType =
                    cat === "database" || ntype.includes("data_entity") || ntype.includes("vector")
                      ? "database"
                      : cat === "security" || ntype.includes("auth_rule")
                        ? "auth"
                        : cat === "frontend" || ntype.includes("ui_view")
                          ? "frontend"
                          : cat === "ai_ml" ||
                              cat === "ai" ||
                              ntype.includes("ml_model") ||
                              ntype.includes("inference") ||
                              ntype.includes("agent_tool") ||
                              ntype.includes("model")
                            ? "ai"
                            : cat === "infrastructure" ||
                                cat === "integration" ||
                                cat === "external" ||
                                ntype.includes("infrastructure") ||
                                ntype.includes("integration")
                              ? "infra"
                              : cat === "backend" || ntype.includes("api_contract")
                                ? "api"
                                : "backend";
                  return {
                    id: String(n.key ?? `node-${idx + 1}`),
                    kind: "node" as const,
                    type: mappedType as "database" | "api" | "backend" | "frontend" | "auth" | "infra" | "ai",
                    name: nodeName,
                    description: String(n.description ?? ""),
                    x: Number((n.position_3d as Record<string, unknown> | undefined)?.x ?? idx * 240),
                    y: Number((n.position_3d as Record<string, unknown> | undefined)?.y ?? 80),
                    properties: [],
                    config: [],
                  };
                })
              : null;
          const backendEdges =
            backendSpec && Array.isArray(backendSpec.dependencies)
              ? (backendSpec.dependencies as Array<Record<string, unknown>>)
                  .filter((e) => e.source && e.target && e.source !== e.target)
                  .map((e, idx) => ({
                    id: `be-edge-${idx + 1}`,
                    from: String(e.source),
                    to: String(e.target),
                    label: String(e.type ?? "depends_on"),
                    kind: "dependency" as const,
                  }))
              : null;

          const workspaceDef = asObject(backendPlan?.workspace_definition);
          const backendWorkspaces =
            workspaceDef && Array.isArray(workspaceDef.modules)
              ? (workspaceDef.modules as unknown[]).flatMap((rawModule, index) => {
                  const module = asObject(rawModule);
                  if (!module) return [];
                  const rawType = String(module.type ?? "custom").toLowerCase();
                  const type = (WORKSPACE_TYPES as readonly string[]).includes(rawType)
                    ? (rawType as (typeof WORKSPACE_TYPES)[number])
                    : "custom";
                  return [
                    {
                      id: String(module.id ?? `module-${index + 1}`),
                      name: String(module.name ?? `Module ${index + 1}`),
                      type,
                      description: String(module.description ?? ""),
                      initialData: asObject(module.initialData) ?? {
                        facts: [],
                        sections: [],
                        services: [],
                        tasks: [],
                      },
                      requiredComponents: asStringList(module.requiredComponents),
                      dependencies: asStringList(module.dependencies),
                      relationships: asStringList(module.relationships),
                      configuration: Array.isArray(module.configuration) ? module.configuration : [],
                    },
                  ];
                })
              : null;
          const hasArchitectureWorkspace = Boolean(
            backendWorkspaces?.some((workspace) => workspace.type === "architecture"),
          );

          const detailedTech = asObject(backendPlan?.tech_stack);
          const backendTechChoices =
            detailedTech && Array.isArray(detailedTech.recommendations)
              ? (detailedTech.recommendations as unknown[]).flatMap((rawRec) => {
                  const rec = asObject(rawRec);
                  if (!rec) return [];
                  const status = String(rec.status ?? "recommended");
                  if (status === "rejected" || status === "replaced") return [];
                  const techName = String(rec.name ?? "").trim();
                  if (!techName) return [];
                  return [
                    {
                      name: techName,
                      role: [rec.category, rec.purpose]
                        .filter((part) => typeof part === "string" && part.trim().length > 0)
                        .join(" · ")
                        .slice(0, 120),
                      reason: String(rec.why ?? "").slice(0, 300),
                    },
                  ];
                })
              : null;

          const planTech = detailedTech && Array.isArray(detailedTech.recommendations)
            ? (detailedTech.recommendations as Array<Record<string, unknown>>)
            : [];
          const techNames = planTech
            .filter((rec) => rec.status !== "rejected" && rec.status !== "replaced")
            .map((rec) => String(rec.name ?? ""))
            .filter(Boolean);
          const planOverview = asObject(backendPlan?.overview);
          const planDatabase = asObject(backendPlan?.database);
          const planApi = asObject(backendPlan?.api_plan);
          const backendUnderstanding = backendPlan
            ? {
                summary: [planOverview?.objective, planOverview?.problem]
                  .filter((part) => typeof part === "string" && part.trim().length > 0)
                  .join(" ") || base.understanding.summary,
                coreFunctionality: asStringList(backendPlan.features).length
                  ? asStringList(backendPlan.features)
                  : base.understanding.coreFunctionality,
                functional: Array.isArray(backendPlan.functional_requirements)
                  ? (backendPlan.functional_requirements as Array<Record<string, unknown>>)
                      .map((req) => {
                        const title = String(req.title ?? "").trim();
                        const desc = String(req.description ?? "").trim();
                        return title && desc ? `${title}: ${desc}` : title || desc;
                      })
                      .filter(Boolean)
                      .slice(0, 24)
                  : base.understanding.functional,
                nonFunctional: Array.isArray(backendPlan.non_functional_requirements)
                  ? (backendPlan.non_functional_requirements as Array<Record<string, unknown>>)
                      .map((req) =>
                        [req.category, req.requirement]
                          .filter((part) => typeof part === "string" && String(part).trim())
                          .join(": "),
                      )
                      .filter(Boolean)
                      .slice(0, 20)
                  : base.understanding.nonFunctional,
                technologies: techNames.length ? techNames.slice(0, 24) : base.understanding.technologies,
                data: Array.isArray(planDatabase?.entities)
                  ? (planDatabase.entities as Array<Record<string, unknown>>)
                      .map((entity) => String(entity.name ?? ""))
                      .filter(Boolean)
                      .slice(0, 24)
                  : base.understanding.data,
                integrations: planTech
                  .filter((rec) => rec.category === "integrations") 
                  .map((rec) => String(rec.name ?? ""))
                  .filter(Boolean)
                  .slice(0, 20),
                security: Array.isArray(backendPlan.non_functional_requirements)
                  ? (backendPlan.non_functional_requirements as Array<Record<string, unknown>>)
                      .filter((req) => String(req.category ?? "").toLowerCase() === "security")
                      .map((req) => String(req.requirement ?? ""))
                      .filter(Boolean)
                      .slice(0, 20)
                  : base.understanding.security,
                infrastructure: Array.isArray(backendPlan.non_functional_requirements)
                  ? (backendPlan.non_functional_requirements as Array<Record<string, unknown>>)
                      .filter((req) =>
                        ["deployment", "availability", "reliability"].includes(
                          String(req.category ?? "").toLowerCase(),
                        ),
                      )
                      .map((req) => String(req.requirement ?? ""))
                      .filter(Boolean)
                      .slice(0, 20)
                  : base.understanding.infrastructure,
                scalability: Array.isArray(backendPlan.non_functional_requirements)
                  ? (backendPlan.non_functional_requirements as Array<Record<string, unknown>>)
                      .filter((req) =>
                        ["performance", "scalability"].includes(
                          String(req.category ?? "").toLowerCase(),
                        ),
                      )
                      .map((req) => String(req.requirement ?? ""))
                      .filter(Boolean)
                      .slice(0, 16)
                  : base.understanding.scalability,
                followUps: Array.isArray(backendPlan.open_questions)
                  ? (backendPlan.open_questions as Array<Record<string, unknown>>)
                      .map((question) => String(question.question ?? "").trim())
                      .filter(Boolean)
                      .slice(0, 4)
                  : base.understanding.followUps,
              }
            : null;
          const backendTables =
            planDatabase && Array.isArray(planDatabase.entities)
              ? (planDatabase.entities as Array<Record<string, unknown>>)
                  .map((entity) => ({
                    name: String(entity.name ?? ""),
                    columns: Array.isArray(entity.columns)
                      ? (entity.columns as Array<Record<string, unknown>>)
                          .map((column) => String(column.name ?? ""))
                          .filter(Boolean)
                      : [],
                  }))
                  .filter((table) => table.name && table.columns.length > 0)
              : null;
          const allowedMethods = new Set(["GET", "POST", "PATCH", "DELETE"]);
          const backendEndpoints =
            planApi && Array.isArray(planApi.endpoints)
              ? (planApi.endpoints as Array<Record<string, unknown>>)
                  .map((endpoint) => {
                    const rawMethod = String(endpoint.method ?? "GET").toUpperCase();
                    const method = rawMethod === "PUT" ? "PATCH" : rawMethod;
                    const path = String(endpoint.path ?? "");
                    if (!allowedMethods.has(method) || !path.startsWith("/")) return null;
                    return {
                      method,
                      path,
                      summary: String(endpoint.purpose ?? "").slice(0, 240),
                    };
                  })
                  .filter((endpoint): endpoint is { method: string; path: string; summary: string } =>
                    endpoint !== null,
                  )
              : null;
          const planMetadata = asObject(backendPlan?.generation_metadata);
          const backendEngine = backendPlan
            ? planMetadata && planMetadata.engine === "model"
              ? {
                  mode: "model" as const,
                  label: "AI model planner",
                  note:
                    "Generated with the configured language model using Mind's project context.",
                  ...(typeof planMetadata.model === "string" && planMetadata.model
                    ? { model: planMetadata.model }
                    : {}),
                }
              : {
                  mode: "local" as const,
                  label: "Deterministic planning engine",
                  note:
                    typeof planMetadata?.fallback_reason === "string" && planMetadata.fallback_reason
                      ? `Built with the deterministic planning engine. Model fallback: ${planMetadata.fallback_reason}`
                      : "Built with Mind's deterministic planning engine, project classifier, and technology recommender. No language model was required.",
                }
            : null;

          let candidate: unknown = {
            ...base,
            category: resolvedCategory,
            research,
            ...(backendUnderstanding ? { understanding: backendUnderstanding } : {}),
            ...(backendTechChoices && backendTechChoices.length > 0
              ? { technologies: backendTechChoices }
              : {}),
            ...(backendWorkspaces && backendWorkspaces.length > 0 && hasArchitectureWorkspace
              ? { workspaces: backendWorkspaces }
              : {}),
            ...(backendEngine ? { engine: backendEngine } : {}),
            ...(backendPlan ? { plan: backendPlan } : {}),
            ...(backendNodes && backendNodes.length > 0
              ? {
                  architecture: {
                    ...base.architecture,
                    ...(backendPlan && typeof (asObject(backendPlan.architecture)?.summary) === "string"
                      ? { summary: String(asObject(backendPlan.architecture)?.summary) }
                      : {}),
                    nodes: backendNodes,
                    edges: backendEdges ?? [],
                    ...(backendTables && backendTables.length > 0 ? { tables: backendTables } : {}),
                    ...(backendEndpoints && backendEndpoints.length > 0
                      ? { endpoints: backendEndpoints }
                      : {}),
                  },
                }
              : {}),
          };
          const candidatePlan =
            candidate && typeof candidate === "object"
              ? (candidate as Record<string, unknown>).plan
              : undefined;
          const config = modelConfig();
          if (config) {
            const raw = await requestModelPlan(input.prompt, null);
            if (raw) {
              const merged = {
                ...raw,
                id: base.id,
                createdAt: base.createdAt,
                engine: modelEngineInfo(config.model),
                research,
                ...(candidatePlan ? { plan: candidatePlan } : {}),
              };
              const checked = validateProposal(merged);
              if (checked.ok) {
                candidate = checked.value;
              } else {
                candidate = {
                  ...base,
                  research,
                  ...(candidatePlan ? { plan: candidatePlan } : {}),
                  engine: {
                    mode: "local",
                    label: localEngineInfo().label,
                    note: "A model was configured, but its response could not be validated. The local rule-based planner produced this plan instead.",
                  },
                };
              }
            } else {
              candidate = {
                ...base,
                research,
                ...(candidatePlan ? { plan: candidatePlan } : {}),
                engine: {
                  mode: "local",
                  label: localEngineInfo().label,
                  note: "A model was configured, but the request failed. The local rule-based planner produced this plan instead.",
                },
              };
            }
          }
          const checked = validateProposal(candidate);
          if (!checked.ok) {
            send({
              type: "error",
              message: checked.errors[0] ?? "The proposal could not be validated.",
            });
            return;
          }
          const proposal = checked.value;
          send({
            type: "stage",
            stage: "planning",
            status: "done",
            label: "Building your proposal",
            detail: `${proposal.workspaces.length} workspaces · ${proposal.architecture.nodes.length} components · ${proposal.technologies.length} suggested technologies`,
          });
          send({ type: "result", proposal });
          return;
        }

        send({ type: "stage", stage: "understanding", status: "start", label: "Reading your change request" });
        const local = refineProposalLocal(input.proposal, input.prompt);
        send({
          type: "stage",
          stage: "understanding",
          status: "done",
          label: "Reading your change request",
          detail: local.note,
        });

        send({ type: "stage", stage: "planning", status: "start", label: "Updating the proposal" });
        let candidate: unknown = input.proposal.plan
          ? { ...local.proposal, plan: input.proposal.plan }
          : local.proposal;
        let note = local.note;
        const config = modelConfig();
        if (config) {
          const raw = await requestModelPlan(input.prompt, input.proposal);
          if (raw) {
            const merged = {
              ...raw,
              id: input.proposal.id,
              createdAt: input.proposal.createdAt,
              engine: modelEngineInfo(config.model),
              research: input.proposal.research,
              lastChange: local.note,
              ...(input.proposal.plan ? { plan: input.proposal.plan } : {}),
            };
            const checked = validateProposal(merged);
            if (checked.ok) {
              candidate = checked.value;
              note = "Applied your request with the configured model.";
            }
          }
        }
        const checked = validateProposal(candidate);
        if (!checked.ok) {
          send({
            type: "error",
            message: checked.errors[0] ?? "The refined proposal could not be validated.",
          });
          return;
        }
        const proposal = { ...checked.value, lastChange: note };
        send({
          type: "stage",
          stage: "planning",
          status: "done",
          label: "Updating the proposal",
          detail: `${proposal.workspaces.length} workspaces · ${proposal.architecture.nodes.length} components`,
        });
        send({ type: "result", proposal, note });
      } catch (cause) {
        send({
          type: "error",
          message: `The planning service failed. ${
            cause instanceof Error ? cause.message : "Try again."
          }`,
        });
      } finally {
        try {
          controller.close();
        } catch {
          /* Already closed. */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
