import { NextResponse } from "next/server";
import { getDesignForProject } from "@/lib/design/store";
import { buildCompatReport, normalizeDesignProfile } from "@/lib/design/integrate";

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
  if (!Array.isArray((data.profile as { components?: unknown } | undefined)?.components)) {
    return NextResponse.json({ ok: false, message: "Send the project profile with the request." }, { status: 400 });
  }
  return NextResponse.json({ ok: true, report: buildCompatReport(record, profile) });
}
