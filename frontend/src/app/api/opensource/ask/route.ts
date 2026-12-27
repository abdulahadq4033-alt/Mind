import { NextResponse } from "next/server";
import { answerRepoQuestion } from "@/lib/opensource/assistant";
import {
  normalizeProfile,
  oseError,
  oseFail,
} from "@/lib/opensource/http";
import { getCachedAnalysis } from "@/lib/opensource/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 40;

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
  const question = typeof data.question === "string" ? data.question.trim() : "";
  const nodeId = typeof data.nodeId === "string" ? data.nodeId.slice(0, 220) : null;
  if (question.length < 2) {
    return oseFail("Ask a question about the repository.");
  }
  if (question.length > 600) {
    return oseFail("Keep the question under 600 characters.");
  }
  const entry = getCachedAnalysis(id);
  if (!entry) {
    return oseFail("This analysis has expired. Analyze the repository again.", 404);
  }
  try {
    const result = await answerRepoQuestion({
      analysis: entry.analysis,
      question,
      nodeId,
      profile: data.profile ? normalizeProfile(data.profile) : null,
    });
    return NextResponse.json({ ok: true, result });
  } catch (cause) {
    return oseError(cause);
  }
}
