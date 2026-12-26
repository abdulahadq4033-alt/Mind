import { NextResponse } from "next/server";
import { searchRepositories } from "@/lib/opensource/github";
import { oseError } from "@/lib/opensource/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim();
    const language = (searchParams.get("language") ?? "").trim().slice(0, 40);
    const sortParam = searchParams.get("sort");
    const sort =
      sortParam === "stars" || sortParam === "updated" || sortParam === "best"
        ? sortParam
        : "best";
    const page = Number(searchParams.get("page") ?? 1);
    const result = await searchRepositories(q, {
      language: language || undefined,
      sort,
      page: Number.isFinite(page) ? Math.min(10, Math.max(1, page)) : 1,
    });
    return NextResponse.json({
      ok: true,
      items: result.items,
      total: result.total,
      incomplete: result.incomplete,
      source: "GitHub Search API",
    });
  } catch (cause) {
    return oseError(cause);
  }
}
