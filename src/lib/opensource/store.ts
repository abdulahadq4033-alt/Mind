import type { RepoAnalysis } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* In-memory analysis cache (server process only).                     */
/* Keyed by repository identity + commit SHA. File text stays here and */
/* is served in slices through /api/opensource/file.                   */
/* ------------------------------------------------------------------ */

export type AnalysisCacheEntry = {
  analysis: RepoAnalysis;
  files: Map<string, string>;
  createdAt: number;
};

const CACHE_LIMIT = 8;
const CACHE_TTL_MS = 45 * 60 * 1000;

const holder = globalThis as unknown as {
  __mindOseCache?: Map<string, AnalysisCacheEntry>;
};

function cache(): Map<string, AnalysisCacheEntry> {
  if (!holder.__mindOseCache) holder.__mindOseCache = new Map();
  return holder.__mindOseCache;
}

export function analysisCacheId(
  owner: string,
  repo: string,
  sha: string,
): string {
  return `${owner}/${repo}@${sha}`.toLowerCase();
}

export function getCachedAnalysis(id: string): AnalysisCacheEntry | null {
  const map = cache();
  const entry = map.get(id);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
    map.delete(id);
    return null;
  }
  return entry;
}

export function setCachedAnalysis(entry: AnalysisCacheEntry): void {
  const map = cache();
  map.delete(entry.analysis.id);
  map.set(entry.analysis.id, entry);
  while (map.size > CACHE_LIMIT) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function getCachedFile(id: string, path: string): string | null {
  const entry = getCachedAnalysis(id);
  if (!entry) return null;
  return entry.files.get(path) ?? null;
}
