import { NextResponse } from "next/server";
import {
  normalizeProfile,
  normalizeSelectedIds,
  oseError,
  oseFail,
} from "@/lib/opensource/http";
import { buildIntegrationProposal } from "@/lib/opensource/integration";
import { getCachedAnalysis } from "@/lib/opensource/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return oseFail("Send a valid JSON body.");
  }
  const data =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const id = typeof data.id === "string" ? data.id.trim().toLowerCase() : "";
  const entry = getCachedAnalysis(id);
  if (!entry) {
    return oseFail("This analysis has expired. Analyze the repository again.", 404);
  }
  const selectedIds = normalizeSelectedIds(data.selectedIds);
  if (selectedIds.length === 0) {
    return oseFail("Select at least one component.");
  }
  const existingPaths = Array.isArray(data.existingPaths)
    ? data.existingPaths
        .filter((path): path is string => typeof path === "string")
        .map((path) => path.slice(0, 400))
        .slice(0, 500)
    : [];
  try {
    const proposal = buildIntegrationProposal({
      analysis: entry.analysis,
      selectedIds,
      includeOptional: Boolean(data.includeOptional),
      profile: normalizeProfile(data.profile),
      existingPaths,
    });
    return NextResponse.json({ ok: true, proposal });
  } catch (cause) {
    return oseError(cause);
  }
}
