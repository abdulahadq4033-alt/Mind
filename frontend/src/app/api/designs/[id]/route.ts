import { NextResponse } from "next/server";
import { deleteDesign, getDesignForProject, saveDesign, toSummary } from "@/lib/design/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

function ownerFrom(request: Request): { projectId: string; userId: string } | null {
  const url = new URL(request.url);
  const projectId = (url.searchParams.get("projectId") ?? "").trim();
  const userId = (url.searchParams.get("userId") ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(projectId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) return null;
  return { projectId, userId };
}

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  const owner = ownerFrom(request);
  if (!owner) return fail("projectId and userId are required.");
  const record = await getDesignForProject(id, owner.projectId, owner.userId);
  if (!record) return fail("Design not found in this project.", 404);
  return NextResponse.json({ ok: true, design: record });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Send a valid JSON body.");
  }
  const data = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const projectId = typeof data.projectId === "string" ? data.projectId.trim() : "";
  const userId = typeof data.userId === "string" ? data.userId.trim() : "";
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(projectId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) {
    return fail("projectId and userId are required.");
  }
  const record = await getDesignForProject(id, projectId, userId);
  if (!record) return fail("Design not found in this project.", 404);
  if (typeof data.name === "string") {
    const name = data.name.trim().slice(0, 80);
    if (name.length < 1) return fail("Enter a design name.");
    record.name = name;
    record.spec.name = name;
  }
  if (typeof data.archived === "boolean") record.archived = data.archived;
  record.updatedAt = new Date().toISOString();
  await saveDesign(record);
  return NextResponse.json({ ok: true, design: record, summary: toSummary(record) });
}

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const owner = ownerFrom(request);
  if (!owner) return fail("projectId and userId are required.");
  const removed = await deleteDesign(id, owner.projectId, owner.userId);
  if (!removed) return fail("Design not found in this project.", 404);
  return NextResponse.json({ ok: true, removed: removed.id });
}
