import { NextResponse } from "next/server";
import { getDesignForProject } from "@/lib/design/store";
import { answerDesignQuestion, normalizeDesignProfile } from "@/lib/design/integrate";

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
  const id = typeof data.id === "string" ? data.id : "";
  const projectId = typeof data.projectId === "string" ? data.projectId : "";
  const userId = typeof data.userId === "string" ? data.userId : "";
  const question = typeof data.question === "string" ? data.question.trim().slice(0, 1000) : "";
  if (!question) return NextResponse.json({ ok: false, message: "Ask a question about the design." }, { status: 400 });
  const record = await getDesignForProject(id, projectId, userId);
  if (!record) return NextResponse.json({ ok: false, message: "Design not found in this project." }, { status: 404 });
  const profile = data.profile ? normalizeDesignProfile(data.profile) : null;
  const result = answerDesignQuestion({ record, question, profile });
  return NextResponse.json({ ok: true, result });
}
