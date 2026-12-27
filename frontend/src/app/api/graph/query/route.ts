import { NextResponse } from "next/server";
import type { ProjectContextGraph } from "@/lib/context-graph";
import {
  analyzeGraphLocally,
  normalizeQueryGraph,
  type GraphQueryResult,
} from "@/lib/graph-intelligence";
import { modelConfig } from "@/lib/planning/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ModelAnswer = {
  answer: string;
  nodeIds: string[];
  edgeIds: string[];
};

async function requestModelGraphAnswer(
  prompt: string,
  graph: ProjectContextGraph,
): Promise<ModelAnswer | null> {
  const config = modelConfig();
  if (!config) return null;
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const edgeIds = new Set(graph.edges.map((edge) => edge.id));
  const nodes = graph.nodes
    .filter((node) => node.type !== "project")
    .slice(0, 180)
    .map((node) => ({
      id: node.id,
      name: node.name,
      type: node.type,
      category: node.category,
      status: node.status,
      parentId: node.parentId,
      description: node.description.slice(0, 180),
    }));
  const edges = graph.edges
    .filter((edge) => edge.relationshipType !== "contains")
    .slice(0, 320)
    .map((edge) => ({
      id: edge.id,
      source: edge.sourceNodeId,
      target: edge.targetNodeId,
      type: edge.relationshipType,
      description: edge.description.slice(0, 120),
    }));

  const systemPrompt =
    "You answer questions about a software project's context graph. Use only the provided nodes and edges. Do not invent components, links, or sources. Return one JSON object with keys: answer (string, max 90 words, plain text, no markdown), nodeIds (array of relevant node ids from the list), edgeIds (array of relevant edge ids from the list). If the question asks to change the architecture, say that changes are proposed and approved separately.";

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `QUESTION:\n${prompt}\n\nNODES:\n${JSON.stringify(nodes)}\n\nEDGES:\n${JSON.stringify(edges)}`,
          },
        ],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return null;
    const choices = (data as { choices?: unknown }).choices;
    if (!Array.isArray(choices) || choices.length === 0) return null;
    const content = (choices[0] as { message?: { content?: unknown } })?.message
      ?.content;
    if (typeof content !== "string") return null;
    const start = content.indexOf("{");
    const end = content.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const parsed: unknown = JSON.parse(content.slice(start, end + 1));
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    const answer =
      typeof record.answer === "string" ? record.answer.trim().slice(0, 2400) : "";
    if (!answer) return null;
    const pickIds = (value: unknown, allowed: Set<string>, max: number): string[] =>
      Array.isArray(value)
        ? Array.from(
            new Set(
              value.filter(
                (entry): entry is string =>
                  typeof entry === "string" && allowed.has(entry),
              ),
            ),
          ).slice(0, max)
        : [];
    return {
      answer,
      nodeIds: pickIds(record.nodeIds, nodeIds, 24),
      edgeIds: pickIds(record.edgeIds, edgeIds, 40),
    };
  } catch {
    return null;
  }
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
  const data =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  const prompt = typeof data?.prompt === "string" ? data.prompt.trim() : "";
  if (prompt.length < 2) {
    return NextResponse.json(
      { ok: false, message: "Ask a question about the project or request a change." },
      { status: 400 },
    );
  }
  if (prompt.length > 600) {
    return NextResponse.json(
      { ok: false, message: "Keep the request under 600 characters." },
      { status: 400 },
    );
  }
  const normalized = normalizeQueryGraph(data?.graph);
  if (!normalized.ok) {
    return NextResponse.json({ ok: false, message: normalized.message }, { status: 400 });
  }

  const local = analyzeGraphLocally({ prompt, graph: normalized.graph });

  // Change proposals always come from the deterministic local analyzer so that
  // affected nodes, links, and persistence stay verifiable.
  if (
    local.proposal ||
    local.queryType === "propose-add" ||
    local.queryType === "propose-remove" ||
    local.queryType === "missing-security"
  ) {
    return NextResponse.json({ ok: true, result: local });
  }

  const config = modelConfig();
  if (config) {
    const modelled = await requestModelGraphAnswer(prompt, normalized.graph);
    if (modelled) {
      const result: GraphQueryResult = {
        ...local,
        answer: modelled.answer,
        nodeIds: modelled.nodeIds.length > 0 ? modelled.nodeIds : local.nodeIds,
        edgeIds: modelled.edgeIds.length > 0 ? modelled.edgeIds : local.edgeIds,
        engine: {
          mode: "model",
          label: `AI model (${config.model})`,
          note: "A configured language model wrote this answer from the project's graph snapshot. Change proposals use the local graph analyzer.",
          model: config.model,
        },
      };
      return NextResponse.json({ ok: true, result });
    }
  }

  return NextResponse.json({ ok: true, result: local });
}
