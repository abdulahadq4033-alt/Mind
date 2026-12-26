import { NextResponse } from "next/server";
import { parseRepoInput } from "@/lib/opensource/github";
import { analyzeRepository } from "@/lib/opensource/analyze";
import { oseError, oseFail } from "@/lib/opensource/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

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
  const raw = typeof data.url === "string"
    ? data.url
    : typeof data.owner === "string" && typeof data.repo === "string"
      ? `${data.owner}/${data.repo}${typeof data.ref === "string" && data.ref.trim() ? "" : ""}`
      : "";
  const parsed = parseRepoInput(raw);
  if (!parsed.ok) return oseFail(parsed.message);
  const ref =
    typeof data.ref === "string" && data.ref.trim()
      ? data.ref.trim().slice(0, 160)
      : parsed.value.branch;
  try {
    const analysis = await analyzeRepository({
      owner: parsed.value.owner,
      repo: parsed.value.repo,
      ref,
    });
    return NextResponse.json({ ok: true, analysis });
  } catch (cause) {
    return oseError(cause);
  }
}
