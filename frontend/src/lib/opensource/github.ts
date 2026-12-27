import type { RepositorySummary } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* GitHub REST client (server only).                                   */
/* Public repositories need no key. A server-side GITHUB_TOKEN adds    */
/* private repository access and higher rate limits. Tokens never      */
/* reach the browser.                                                  */
/* ------------------------------------------------------------------ */

export const MAX_TARBALL_BYTES = 24 * 1024 * 1024;
const API = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 15_000;
const TARBALL_TIMEOUT_MS = 45_000;

export type GitHubErrorKind =
  | "invalid"
  | "not-found"
  | "rate-limit"
  | "auth"
  | "network"
  | "server"
  | "too-large";

export class GitHubError extends Error {
  status: number;
  kind: GitHubErrorKind;
  constructor(kind: GitHubErrorKind, message: string, status = 0) {
    super(message);
    this.name = "GitHubError";
    this.kind = kind;
    this.status = status;
  }
}

export type RepoRef = { owner: string; repo: string; branch?: string };

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** Accept a GitHub URL or an `owner/repo` pair and validate it. */
export function parseRepoInput(
  raw: string,
): { ok: true; value: RepoRef } | { ok: false; message: string } {
  const value = raw.trim();
  if (!value) return { ok: false, message: "Enter a GitHub repository URL." };
  if (value.length > 300) {
    return { ok: false, message: "That repository address is too long." };
  }

  let owner = "";
  let repo = "";
  let branch: string | undefined;

  if (/^https?:\/\//i.test(value) || /^github\.com\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      return { ok: false, message: "That is not a valid URL." };
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "github.com") {
      return { ok: false, message: "Only github.com repositories are supported." };
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) {
      return {
        ok: false,
        message: "Use a repository URL such as https://github.com/owner/repo.",
      };
    }
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, "");
    if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) {
      branch = decodeURIComponent(parts[3]);
    }
  } else {
    const parts = value.replace(/^github\.com\//i, "").split("/").filter(Boolean);
    if (parts.length !== 2) {
      return {
        ok: false,
        message: "Enter a URL such as https://github.com/owner/repo.",
      };
    }
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, "");
  }

  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === "." || repo === "..") {
    return {
      ok: false,
      message: "That does not look like a valid GitHub repository address.",
    };
  }
  return { ok: true, value: { owner, repo, branch } };
}

function token(): string | null {
  const value = (process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "").trim();
  return value || null;
}

export function hasGitHubToken(): boolean {
  return Boolean(token());
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "mind-open-source-explorer",
    "X-GitHub-Api-Version": "2022-11-28",
    ...extra,
  };
  const auth = token();
  if (auth) result.Authorization = `Bearer ${auth}`;
  return result;
}

function rateLimitMessage(response: Response): string {
  const reset = Number(response.headers.get("x-ratelimit-reset") ?? 0);
  if (response.status === 403 || response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after") ?? 0);
    const when = retryAfter
      ? `in about ${retryAfter} seconds`
      : reset
        ? `at ${new Date(reset * 1000).toLocaleTimeString()}`
        : "later";
    const hasToken = Boolean(token());
    return hasToken
      ? `GitHub rate limit reached. Try again ${when}.`
      : `GitHub's unauthenticated rate limit is reached. Try again ${when}, or add a server GITHUB_TOKEN for a higher limit.`;
  }
  return "GitHub returned an unexpected error.";
}

async function ghFetch(
  path: string,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
      headers: headers(),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (cause) {
    const timeout =
      cause instanceof Error &&
      (cause.name === "TimeoutError" || cause.name === "AbortError");
    throw new GitHubError(
      "network",
      timeout
        ? "GitHub did not answer in time. Try again."
        : "Could not reach GitHub. Check the network and try again.",
    );
  }
  return response;
}

async function ghJson<T>(path: string): Promise<T> {
  const response = await ghFetch(path);
  if (response.ok) {
    return (await response.json()) as T;
  }
  const remaining = response.headers.get("x-ratelimit-remaining");
  if (response.status === 404) {
    throw new GitHubError(
      "not-found",
      token()
        ? "Repository not found. Check the address, or confirm the server token can read it."
        : "Repository not found, or it is private. Private repositories need a server-side GitHub integration (GITHUB_TOKEN).",
      404,
    );
  }
  if (response.status === 401) {
    throw new GitHubError(
      "auth",
      "GitHub rejected the server credentials. Check the configured GITHUB_TOKEN.",
      401,
    );
  }
  if (
    response.status === 403 ||
    response.status === 429 ||
    remaining === "0"
  ) {
    throw new GitHubError("rate-limit", rateLimitMessage(response), response.status);
  }
  if (response.status >= 500) {
    throw new GitHubError(
      "server",
      `GitHub returned HTTP ${response.status}. Try again shortly.`,
      response.status,
    );
  }
  throw new GitHubError(
    "server",
    `GitHub returned HTTP ${response.status}.`,
    response.status,
  );
}

/* ---------- Mapping ---------- */

type RawRepo = {
  id?: number;
  name?: string;
  full_name?: string;
  html_url?: string;
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  pushed_at?: string;
  updated_at?: string;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  default_branch?: string;
  topics?: string[];
  archived?: boolean;
  size?: number;
  owner?: { login?: string };
};

function mapRepo(raw: RawRepo): RepositorySummary {
  const fullName = raw.full_name ?? "";
  const [ownerFromName, repoFromName] = fullName.split("/");
  const owner = raw.owner?.login ?? ownerFromName ?? "";
  const name = raw.name ?? repoFromName ?? "";
  const spdx = raw.license?.spdx_id ?? null;
  return {
    id: raw.id ?? 0,
    owner,
    name,
    fullName: fullName || `${owner}/${name}`,
    url: raw.html_url ?? `https://github.com/${owner}/${name}`,
    description: (raw.description ?? "").trim(),
    language: raw.language ?? null,
    stars: raw.stargazers_count ?? 0,
    forks: raw.forks_count ?? 0,
    openIssues: raw.open_issues_count ?? 0,
    pushedAt: raw.pushed_at ?? raw.updated_at ?? "",
    updatedAt: raw.updated_at ?? raw.pushed_at ?? "",
    license: spdx && spdx !== "NOASSERTION" ? spdx : null,
    licenseName: raw.license?.name ?? null,
    defaultBranch: raw.default_branch ?? "main",
    topics: Array.isArray(raw.topics) ? raw.topics.slice(0, 8) : [],
    archived: Boolean(raw.archived),
    sizeKb: raw.size ?? 0,
  };
}

export async function getRepositoryLanguages(
  owner: string,
  repo: string,
): Promise<Array<{ name: string; percent: number }>> {
  try {
    const data = await ghJson<Record<string, number>>(
      `/repos/${owner}/${repo}/languages`,
    );
    const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
    if (total <= 0) return [];
    return entries.slice(0, 6).map(([name, bytes]) => ({
      name,
      percent: Math.round((bytes / total) * 1000) / 10,
    }));
  } catch {
    return [];
  }
}

export async function fetchRepository(
  owner: string,
  repo: string,
): Promise<RepositorySummary> {
  const raw = await ghJson<RawRepo>(`/repos/${owner}/${repo}`);
  const summary = mapRepo(raw);
  const languages = await getRepositoryLanguages(owner, repo);
  if (languages.length > 0) summary.languages = languages;
  return summary;
}

export type RepoSearchResult = {
  items: RepositorySummary[];
  total: number;
  incomplete: boolean;
};

export async function searchRepositories(
  query: string,
  options: { language?: string; sort?: "stars" | "updated" | "best"; page?: number } = {},
): Promise<RepoSearchResult> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    throw new GitHubError("invalid", "Type at least two characters to search.");
  }
  const qualifiers: string[] = [];
  if (options.language?.trim()) {
    qualifiers.push(`language:${options.language.trim().replace(/\s+/g, "-")}`);
  }
  const q = qualifiers.length ? `${trimmed} ${qualifiers.join(" ")}` : trimmed;
  const params = new URLSearchParams({
    q,
    per_page: "12",
    page: String(Math.max(1, options.page ?? 1)),
  });
  if (options.sort === "stars") params.set("sort", "stars");
  else if (options.sort === "updated") params.set("sort", "updated");
  const raw = await ghJson<{
    total_count?: number;
    incomplete_results?: boolean;
    items?: RawRepo[];
  }>(`/search/repositories?${params.toString()}`);
  return {
    items: (raw.items ?? []).map(mapRepo),
    total: raw.total_count ?? 0,
    incomplete: Boolean(raw.incomplete_results),
  };
}

/** Resolve a branch, tag or ref to a pinned commit SHA. */
export async function resolveCommit(
  owner: string,
  repo: string,
  ref: string,
): Promise<{ sha: string; date: string }> {
  const raw = await ghJson<{
    sha?: string;
    commit?: { committer?: { date?: string } };
  }>(`/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`);
  if (!raw.sha) {
    throw new GitHubError("server", "GitHub did not return a commit for this repository.");
  }
  return { sha: raw.sha, date: raw.commit?.committer?.date ?? "" };
}

/** Download the repository tarball for one pinned commit, with a hard byte cap. */
export async function downloadTarball(
  owner: string,
  repo: string,
  sha: string,
): Promise<Buffer> {
  const response = await ghFetch(
    `/repos/${owner}/${repo}/tarball/${sha}`,
    TARBALL_TIMEOUT_MS,
  );
  if (!response.ok) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    if (response.status === 404) {
      throw new GitHubError(
        "not-found",
        "The source archive is not available for this commit. Try again, or choose a smaller repository.",
        404,
      );
    }
    if (response.status === 403 || response.status === 429 || remaining === "0") {
      throw new GitHubError("rate-limit", rateLimitMessage(response), response.status);
    }
    throw new GitHubError(
      "server",
      `GitHub returned HTTP ${response.status} for the source archive.`,
      response.status,
    );
  }
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_TARBALL_BYTES) {
    throw new GitHubError(
      "too-large",
      `This repository archive is ${Math.round(length / 1024 / 1024)} MB, above the ${Math.round(MAX_TARBALL_BYTES / 1024 / 1024)} MB analysis limit.`,
    );
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_TARBALL_BYTES) {
      throw new GitHubError("too-large", "This repository archive is above the analysis size limit.");
    }
    return buffer;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_TARBALL_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new GitHubError(
        "too-large",
        `This repository archive is above the ${Math.round(MAX_TARBALL_BYTES / 1024 / 1024)} MB analysis limit.`,
      );
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

/** Fetch a single raw file pinned to a commit (used only when not cached). */
export async function fetchRawFile(
  owner: string,
  repo: string,
  sha: string,
  path: string,
): Promise<string | null> {
  const encoded = path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${encoded}`;
  const auth = token();
  try {
    const response = await fetch(url, {
      headers: auth ? { Authorization: `Bearer ${auth}`, "User-Agent": "mind-open-source-explorer" } : { "User-Agent": "mind-open-source-explorer" },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const text = await response.text();
    return text.slice(0, 400_000);
  } catch {
    return null;
  }
}
