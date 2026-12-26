import { NextResponse } from "next/server";
import { fetchRawFile } from "@/lib/opensource/github";
import { oseError, oseFail } from "@/lib/opensource/http";
import { languageForPath } from "@/lib/opensource/languages";
import { getCachedAnalysis } from "@/lib/opensource/store";
import type { RepoFileContent } from "@/lib/opensource/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PREVIEW_CHARS = 60_000;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = (searchParams.get("id") ?? "").trim().toLowerCase();
    const path = (searchParams.get("path") ?? "").trim();
    if (!id || !path) return oseFail("Send an analysis id and a file path.");
    if (path.length > 400 || path.startsWith("/") || path.includes("..") || path.includes("\\")) {
      return oseFail("That file path is not valid.");
    }
    const entry = getCachedAnalysis(id);
    if (!entry) {
      return oseFail("This analysis has expired. Analyze the repository again.", 404);
    }
    const analysis = entry.analysis;
    let text = entry.files.get(path);
    if (text === undefined) {
      const known = analysis.files.some((file) => file.path === path);
      if (!known) return oseFail("That file is not part of the analyzed snapshot.", 404);
      const fetched = await fetchRawFile(
        analysis.repository.owner,
        analysis.repository.name,
        analysis.commitSha,
        path,
      );
      if (fetched === null) {
        return oseFail("The file could not be retrieved from GitHub at this commit.", 502);
      }
      text = fetched;
    }
    const truncated = text.length > MAX_PREVIEW_CHARS;
    const content = truncated ? text.slice(0, MAX_PREVIEW_CHARS) : text;
    const encoded = path
      .split("/")
      .map((part) => encodeURIComponent(part))
      .join("/");
    const file: RepoFileContent = {
      path,
      content,
      bytes: text.length,
      lines: text.split("\n").length,
      truncated,
      language: languageForPath(path),
      onGitHub: `https://github.com/${analysis.repository.owner}/${analysis.repository.name}/blob/${analysis.commitSha}/${encoded}`,
    };
    return NextResponse.json({ ok: true, file });
  } catch (cause) {
    return oseError(cause);
  }
}
