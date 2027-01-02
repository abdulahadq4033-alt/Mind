import { NextResponse } from "next/server";
import { analyzeFlow, extractFlowFromProject, flowFromDesign } from "@/lib/design/flows";
import { getDesignForProject } from "@/lib/design/store";
import { normalizeDesignProfile, buildDesignProjectProfile } from "@/lib/design/integrate";
import type { Project } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeProject(raw: unknown): Project | null {
  const data = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!data || typeof data.id !== "string" || typeof data.name !== "string") return null;
  return {
    id: data.id.slice(0, 80),
    name: data.name.slice(0, 120),
    description: typeof data.description === "string" ? data.description.slice(0, 600) : "",
    templateId: "blank",
    status: "Active",
    createdAt: "",
    updatedAt: "",
    items: Array.isArray(data.items) ? (data.items as Project["items"]).slice(0, 400) : [],
    edges: Array.isArray(data.edges) ? (data.edges as Project["edges"]).slice(0, 600) : [],
    plan: (data.plan && typeof data.plan === "object" ? data.plan : { endpoints: [], tables: [], security: [], infrastructure: [], docs: [] }) as Project["plan"],
    openSourceIntegrations: Array.isArray(data.openSourceIntegrations) ? (data.openSourceIntegrations as Project["openSourceIntegrations"]) : [],
    designImports: Array.isArray(data.designImports) ? (data.designImports as Project["designImports"]) : [],
  };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Send a valid JSON body." }, { status: 400 });
  }
  const data = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const action = typeof data.action === "string" ? data.action : "extract";
  const projectId = typeof data.projectId === "string" ? data.projectId : "";
  const userId = typeof data.userId === "string" ? data.userId : "";
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(projectId)) {
    return NextResponse.json({ ok: false, message: "A valid projectId is required." }, { status: 400 });
  }
  if (action === "from-design") {
    const designId = typeof data.designId === "string" ? data.designId : "";
    const record = await getDesignForProject(designId, projectId, userId);
    if (!record) return NextResponse.json({ ok: false, message: "Design not found in this project." }, { status: 404 });
    const graph = flowFromDesign(record);
    return NextResponse.json({ ok: true, graph, analysis: analyzeFlow(graph), inspectedFiles: 0 });
  }
  const project = normalizeProject(data.project);
  if (!project || project.id !== projectId) {
    return NextResponse.json({ ok: false, message: "Send the current project data with the request." }, { status: 400 });
  }
  void normalizeDesignProfile;
  void buildDesignProjectProfile;
  const result = extractFlowFromProject(project);
  return NextResponse.json({ ok: true, graph: result.graph, analysis: analyzeFlow(result.graph), inspectedFiles: result.inspectedFiles, notes: result.notes });
}
