import { NextResponse } from "next/server";
import { fetchRepository, parseRepoInput } from "@/lib/opensource/github";
import { oseError, oseFail } from "@/lib/opensource/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const raw = (searchParams.get("url") ?? "").trim();
    const parsed = parseRepoInput(raw);
    if (!parsed.ok) return oseFail(parsed.message);
    const summary = await fetchRepository(parsed.value.owner, parsed.value.repo);
    return NextResponse.json({ ok: true, repository: summary });
  } catch (cause) {
    return oseError(cause);
  }
}
