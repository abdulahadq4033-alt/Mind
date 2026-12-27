import { NextResponse } from "next/server";
import { getDesignForProject } from "@/lib/design/store";
import { buildDesignProposal, fullSelection, normalizeDesignProfile, normalizeSelection } from "@/lib/design/integrate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Send a valid JSON body." }, { status: 400 });
  }
  const data = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const record = await getDesignForProject(
    typeof data.id === "string" ? data.id : "",
    typeof data.projectId === "string" ? data.projectId : "",
    typeof data.userId === "string" ? data.userId : "",
  );
  if (!record) return NextResponse.json({ ok: false, message: "Design not found in this project." }, { status: 404 });
  const profile = normalizeDesignProfile(data.profile);
  const existingPaths = Array.isArray(data.existingPaths)
    ? data.existingPaths.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.slice(0, 400)).slice(0, 800)
    : [];
  const rawSelection = data.selection;
  const selection = rawSelection === "all" || rawSelection === undefined
    ? fullSelection(record)
    : normalizeSelection(record, rawSelection);
  if (selection.pages.length + selection.components.length + selection.tokens.length + selection.assets.length === 0) {
    return NextResponse.json({ ok: false, message: "Select at least one page, component, token or asset." }, { status: 400 });
  }
  const proposal = buildDesignProposal({ record, selection, profile, existingPaths });
  return NextResponse.json({ ok: true, proposal });
}
