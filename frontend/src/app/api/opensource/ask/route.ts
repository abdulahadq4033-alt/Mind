import { NextResponse } from "next/server";
import { oseFail } from "@/lib/opensource/http";
import { getCachedAnalysis } from "@/lib/opensource/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIORITY_FILES = new Set([
  "readme.md",
  "readme.rst",
  "readme.txt",
  "readme",
  "pyproject.toml",
  "setup.py",
  "setup.cfg",
  "package.json",
  "requirements.txt",
  "dockerfile",
  "docker-compose.yml",
]);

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

  const entry = getCachedAnalysis(id);
  if (!entry) {
    return NextResponse.json({ ok: true, retrievedFiles: [] });
  }

  const tokens = Array.from(new Set(question.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []));
  const selectedNode = nodeId
    ? entry.analysis.nodes.find((n) => n.id === nodeId)
    : undefined;
  const selectedPath = selectedNode?.filePath ?? selectedNode?.path ?? null;

  const scored: Array<{ score: number; path: string; content: string }> = [];
  for (const [filePath, content] of entry.files.entries()) {
    const low = filePath.toLowerCase();
    const base = low.split("/").pop() ?? low;
    let score = 0;
    if (PRIORITY_FILES.has(low) || PRIORITY_FILES.has(base) || base.startsWith("readme")) {
      score += 60;
    }
    if (selectedPath && filePath === selectedPath) {
      score += 50;
    }
    for (const tok of tokens) {
      if (low.includes(tok)) score += 18;
      else if (content.slice(0, 4000).toLowerCase().includes(tok)) score += 8;
    }
    if (score > 0 || scored.length < 12) {
      scored.push({ score, path: filePath, content: content.slice(0, 12000) });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length);
  const retrievedFiles = scored.slice(0, 12).map((item) => ({
    path: item.path,
    content: item.content,
  }));

  return NextResponse.json({ ok: true, retrievedFiles });
}
