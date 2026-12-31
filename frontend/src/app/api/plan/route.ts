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
import { validateProposal, type PlanningProposal } from "@/lib/workspaces";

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
            const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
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
          const backendNodes =
            backendSpec && Array.isArray(backendSpec.nodes)
              ? (backendSpec.nodes as Array<Record<string, unknown>>).map((n, idx) => ({
                  id: String(n.key ?? `node-${idx}`),
                  kind: "node" as const,
                  type: (n.category === "database"
                    ? "database"
                    : n.category === "backend" || n.category === "security"
                      ? "api"
                      : "service") as "database" | "api" | "service",
                  title: String(n.title ?? "Component"),
                  subtitle: String(n.node_type ?? "component"),
                  summary: String(n.description ?? ""),
                  x: Number((n.position_3d as Record<string, unknown> | undefined)?.x ?? idx * 180),
                  y: Number((n.position_3d as Record<string, unknown> | undefined)?.y ?? 0),
                  w: 220,
                  h: 110,
                  status: "planned" as const,
                }))
              : null;
          const backendEdges =
            backendSpec && Array.isArray(backendSpec.dependencies)
              ? (backendSpec.dependencies as Array<Record<string, unknown>>).map((e, idx) => ({
                  id: `be-edge-${idx}`,
                  source: String(e.source ?? ""),
                  target: String(e.target ?? ""),
                  label: String(e.type ?? "depends_on"),
                }))
              : null;

          let candidate: unknown = {
            ...base,
            category: resolvedCategory,
            research,
            ...(backendNodes && backendNodes.length > 0
              ? {
                  architecture: {
                    ...base.architecture,
                    nodes: backendNodes,
                    edges: backendEdges ?? [],
                  },
                }
              : {}),
          };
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
              };
              const checked = validateProposal(merged);
              if (checked.ok) {
                candidate = checked.value;
              } else {
                candidate = {
                  ...base,
                  research,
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
        let candidate: unknown = local.proposal;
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
