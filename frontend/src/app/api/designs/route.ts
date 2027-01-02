import { NextResponse } from "next/server";
import { DesignImportError, extractDesign, MAX_DOC_BYTES, MAX_IMAGE_BYTES, MAX_ZIP_BYTES } from "@/lib/design/extract";
import { listDesigns, saveAsset, saveDesign, toSummary } from "@/lib/design/store";
import type { DesignImportKind } from "@/lib/design/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const KINDS: DesignImportKind[] = ["image", "markdown", "template", "github", "website", "idea"];

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

function idParam(value: string | null): string {
  return (value ?? "").trim();
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const projectId = idParam(url.searchParams.get("projectId"));
  const userId = idParam(url.searchParams.get("userId"));
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(projectId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) {
    return fail("projectId and userId are required.");
  }
  try {
    const designs = await listDesigns(projectId, userId);
    return NextResponse.json({ ok: true, designs });
  } catch (cause) {
    return fail(cause instanceof Error ? cause.message : "Designs could not be loaded.", 500);
  }
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 60 * 1024 * 1024) {
    return fail("The upload is too large. Image limit: 8 MB. ZIP limit: 40 MB.", 413);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Send a valid JSON body.");
  }
  const data = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const projectId = typeof data.projectId === "string" ? data.projectId.trim() : "";
  const userId = typeof data.userId === "string" ? data.userId.trim() : "";
  const kind = typeof data.kind === "string" ? (data.kind as DesignImportKind) : ("idea" as DesignImportKind);
  if (!KINDS.includes(kind)) return fail("Unsupported import type.");
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(projectId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) {
    return fail("A valid project and user are required for this import.");
  }
  if (typeof data.dataBase64 === "string" && data.dataBase64.length > 56 * 1024 * 1024) {
    return fail("The upload is too large.", 413);
  }
  if (typeof data.text === "string" && data.text.length > MAX_DOC_BYTES * 2) {
    return fail("The text input is too large.");
  }
  try {
    const { record, assets } = await extractDesign({
      projectId,
      userId,
      kind,
      name: typeof data.name === "string" ? data.name : undefined,
      fileName: typeof data.fileName === "string" ? data.fileName : undefined,
      mime: typeof data.mime === "string" ? data.mime : undefined,
      dataBase64: typeof data.dataBase64 === "string" ? data.dataBase64 : undefined,
      text: typeof data.text === "string" ? data.text : undefined,
      url: typeof data.url === "string" ? data.url : undefined,
    });
    for (const asset of assets) await saveAsset(record.id, asset.name, asset.data);
    await saveDesign(record);
    return NextResponse.json({ ok: true, design: record, summary: toSummary(record) }, { status: 201 });
  } catch (cause) {
    if (cause instanceof DesignImportError) return fail(cause.message, cause.status);
    const message = cause instanceof Error ? cause.message : "The design could not be imported.";
    return fail(message.slice(0, 260), 500);
  }
}

void MAX_IMAGE_BYTES;
void MAX_ZIP_BYTES;
