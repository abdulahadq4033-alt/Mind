import type { Blueprint } from "@/lib/planning/blueprint-types";
import type {
  PlanningResearch,
  ResearchReference,
  TechnologyChoice,
} from "@/lib/workspaces";
import { slugify } from "@/lib/workspaces";

/* ------------------------------------------------------------------ */
/* Live research: GitHub Search API plus official documentation links. */
/* Nothing here is invented. Failed checks are reported honestly.      */
/* ------------------------------------------------------------------ */

const DOC_URLS: Record<string, { title: string; url: string }> = {
  "Next.js": { title: "Next.js documentation", url: "https://nextjs.org/docs" },
  PostgreSQL: { title: "PostgreSQL documentation", url: "https://www.postgresql.org/docs/" },
  pgvector: { title: "pgvector repository and docs", url: "https://github.com/pgvector/pgvector" },
  Redis: { title: "Redis documentation", url: "https://redis.io/docs/latest/" },
  Stripe: { title: "Stripe documentation", url: "https://docs.stripe.com/" },
  "Auth.js": { title: "Auth.js documentation", url: "https://authjs.dev/" },
  "OpenAI API": { title: "OpenAI API documentation", url: "https://platform.openai.com/docs" },
  Vercel: { title: "Vercel documentation", url: "https://vercel.com/docs" },
};

type GitHubRepo = {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  pushed_at: string | null;
  archived: boolean;
  license: string | null;
};

const GITHUB_TTL = 15 * 60_000;
const DOC_TTL = 30 * 60_000;
const githubCache = new Map<string, { at: number; items: GitHubRepo[] | null }>();
const docCache = new Map<string, { at: number; ok: boolean }>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parseRepo(raw: unknown): GitHubRepo | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "number" ? raw.id : null;
  const fullName = str(raw.full_name);
  const url = str(raw.html_url);
  if (id === null || !fullName || !/^https:\/\/github\.com\//i.test(url)) return null;
  const licenseRaw = raw.license;
  const license =
    isRecord(licenseRaw) && typeof licenseRaw.spdx_id === "string"
      ? licenseRaw.spdx_id
      : null;
  return {
    id,
    full_name: fullName,
    html_url: url,
    description: str(raw.description) || null,
    stargazers_count:
      typeof raw.stargazers_count === "number" ? raw.stargazers_count : 0,
    language: str(raw.language) || null,
    pushed_at: str(raw.pushed_at) || null,
    archived: raw.archived === true,
    license: license && license !== "NOASSERTION" ? license : null,
  };
}

async function searchGitHub(
  query: string,
): Promise<{ items: GitHubRepo[] } | { error: string }> {
  const key = query.toLowerCase();
  const cached = githubCache.get(key);
  if (cached && Date.now() - cached.at < GITHUB_TTL) {
    return cached.items ? { items: cached.items } : { error: "No live data." };
  }
  const token = (process.env.MIND_GITHUB_TOKEN ?? process.env.GITHUB_TOKEN ?? "").trim();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Mind-Architecture-Planner",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(
      query,
    )}&sort=stars&order=desc&per_page=3`;
    const response = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      githubCache.set(key, { at: Date.now(), items: null });
      return { error: `GitHub search returned HTTP ${response.status}.` };
    }
    const json: unknown = await response.json();
    const items: GitHubRepo[] = [];
    if (isRecord(json) && Array.isArray(json.items)) {
      for (const entry of json.items) {
        const repo = parseRepo(entry);
        if (repo) items.push(repo);
        if (items.length >= 3) break;
      }
    }
    githubCache.set(key, { at: Date.now(), items });
    return { items };
  } catch {
    githubCache.set(key, { at: Date.now(), items: null });
    return { error: "GitHub search could not be reached." };
  }
}

async function checkUrl(url: string): Promise<boolean> {
  const cached = docCache.get(url);
  if (cached && Date.now() - cached.at < DOC_TTL) return cached.ok;
  const attempt = async (method: "HEAD" | "GET") =>
    fetch(url, {
      method,
      redirect: "follow",
      cache: "no-store",
      headers: { "User-Agent": "Mind-Architecture-Planner" },
      signal: AbortSignal.timeout(4500),
    });
  let ok = false;
  try {
    let response = await attempt("HEAD");
    if (response.status === 405 || response.status === 403) {
      response = await attempt("GET");
    }
    try {
      await response.body?.cancel();
    } catch {
      /* Body may already be unused. */
    }
    ok = response.status >= 200 && response.status < 400;
  } catch {
    ok = false;
  }
  docCache.set(url, { at: Date.now(), ok });
  return ok;
}

function repoReference(
  repo: GitHubRepo,
  query: string,
  blueprint: Blueprint,
): ResearchReference {
  const limitations = [
    "Reference only: not reviewed line by line and not a template for this project.",
  ];
  if (repo.archived) limitations.push("The repository is archived and receives no updates.");
  limitations.push(
    repo.license
      ? `Licence listed on GitHub: ${repo.license}. Check its terms before reusing code.`
      : "No licence is listed on GitHub. Check reuse terms before using any code.",
  );
  limitations.push(
    `Written in ${repo.language ?? "an unlisted language"}. Adapt the ideas to this plan's stack.`,
  );
  return {
    id: `gh-${repo.id}`,
    title: repo.full_name,
    url: repo.html_url,
    source: "github",
    pattern: repo.description
      ? repo.description.trim().slice(0, 180)
      : `Open-source repository related to ${blueprint.label.toLowerCase()}`,
    why: `Found by a live GitHub search for “${query}”. It shows how a real project in this space is organised and what it covers.`,
    limitations,
    verified: true,
    meta: `${repo.stargazers_count.toLocaleString("en-US")} stars · ${
      repo.language ?? "language n/a"
    } · last push ${repo.pushed_at ? repo.pushed_at.slice(0, 10) : "unknown"}`,
  };
}

export async function runResearch(
  blueprint: Blueprint,
  technologies: TechnologyChoice[],
): Promise<PlanningResearch> {
  const queries = blueprint.researchQueries.slice(0, 2);
  const checkedAt = new Date().toISOString();
  const docsCandidates = blueprint.docsTech
    .map((name) => ({ name, entry: DOC_URLS[name] }))
    .filter(
      (item): item is { name: string; entry: { title: string; url: string } } =>
        Boolean(item.entry),
    )
    .slice(0, 3);

  const [githubRuns, docsRuns] = await Promise.all([
    Promise.all(
      queries.map(async (query) => ({ query, result: await searchGitHub(query) })),
    ),
    Promise.all(
      docsCandidates.map(async (candidate) => ({
        ...candidate,
        ok: await checkUrl(candidate.entry.url),
      })),
    ),
  ]);

  const references: ResearchReference[] = [];
  const seenUrls = new Set<string>();
  let githubFailed = false;
  let githubCount = 0;

  for (const run of githubRuns) {
    if ("error" in run.result) {
      githubFailed = true;
      continue;
    }
    for (const repo of run.result.items) {
      if (seenUrls.has(repo.html_url) || githubCount >= 5) continue;
      seenUrls.add(repo.html_url);
      references.push(repoReference(repo, run.query, blueprint));
      githubCount += 1;
    }
  }

  let docsCount = 0;
  for (const run of docsRuns) {
    if (!run.ok) continue;
    const techChoice = technologies.find(
      (tech) => tech.name.toLowerCase() === run.name.toLowerCase(),
    );
    references.push({
      id: `docs-${slugify(run.name)}`,
      title: run.entry.title,
      url: run.entry.url,
      source: "docs",
      pattern: `Official documentation for ${run.name}.`,
      why: `Primary reference for ${run.name}, which this plan suggests${
        techChoice ? ` as ${techChoice.role.toLowerCase()}` : ""
      }.`,
      limitations: ["Vendor documentation. Match the version used in your stack."],
      verified: true,
      meta: `Link checked ${checkedAt.slice(0, 10)}`,
    });
    docsCount += 1;
  }

  const day = checkedAt.slice(0, 10);
  let status: PlanningResearch["status"];
  let summary: string;
  if (references.length > 0) {
    status = "live";
    summary = `Checked live sources on ${day}: ${githubCount} GitHub ${
      githubCount === 1 ? "repository" : "repositories"
    }${
      docsCount > 0
        ? ` and ${docsCount} verified official documentation ${
            docsCount === 1 ? "page" : "pages"
          }`
        : ""
    }.${githubFailed ? " Some searches did not complete." : ""}`;
  } else if (githubFailed || docsRuns.some((run) => !run.ok)) {
    status = "unavailable";
    summary =
      "Live research could not be completed right now. No external references are included and no research is claimed.";
  } else {
    status = "none";
    summary = "Searches ran but returned no matching public references.";
  }

  return { status, summary, queries, references, checkedAt };
}
