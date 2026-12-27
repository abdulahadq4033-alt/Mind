import { NextResponse } from "next/server";
import { getDesignForProject, readAsset } from "@/lib/design/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  gif: "image/gif",
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const projectId = url.searchParams.get("projectId") ?? "";
  const userId = url.searchParams.get("userId") ?? "";
  const name = url.searchParams.get("name") ?? "";
  const record = await getDesignForProject(id, projectId, userId);
  if (!record) return NextResponse.json({ ok: false, message: "Asset not found." }, { status: 404 });
  const allowed = record.preview.kind === "image" && record.preview.imageName === name;
  if (!allowed) return NextResponse.json({ ok: false, message: "Asset not found." }, { status: 404 });
  const data = await readAsset(record.id, name);
  if (!data) return NextResponse.json({ ok: false, message: "The stored asset file is not available on this server." }, { status: 404 });
  const ext = name.split(".").pop()?.toLowerCase() ?? "png";
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
