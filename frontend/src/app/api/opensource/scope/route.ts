import { NextResponse } from "next/server";
import { oseError, oseFail, normalizeProfile, normalizeSelectedIds } from "@/lib/opensource/http";
import { computeSelectionScope } from "@/lib/opensource/integration";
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
  try {
    const scope = computeSelectionScope(
      entry.analysis,
      selectedIds,
      Boolean(data.includeOptional),
      normalizeProfile(data.profile),
    );
    return NextResponse.json({ ok: true, scope });
  } catch (cause) {
    return oseError(cause);
  }
}
