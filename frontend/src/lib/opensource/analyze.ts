import {
  downloadTarball,
  fetchRepository,
  resolveCommit,
} from "@/lib/opensource/github";
import {
  enclosingSymbol,
  extractFile,
  type ExtractedFile,
  type ExtractedImport,
  type ExtractedSymbol,
} from "@/lib/opensource/extract";
import {
  classifyCluster,
  cleanReadmeExcerpt,
  manifestKey,
  parseManifests,
} from "@/lib/opensource/manifest";
import { detectLicense } from "@/lib/opensource/license";
import { collectSecurityFindings } from "@/lib/opensource/security";
import {
  fileKindFor,
  isBinaryPath,
  isCodeLanguage,
  isGeneratedPath,
  isLicensePath,
  isManifestPath,
  isSkippedDirPath,
  isTestPath,
  languageForPath,
  FILE_ONLY_CODE_LANGUAGES,
  SYMBOL_LANGUAGES,
} from "@/lib/opensource/languages";
import {
  analysisCacheId,
  getCachedAnalysis,
  setCachedAnalysis,
} from "@/lib/opensource/store";
import { extractTarGz, looksBinary as bufferLooksBinary } from "@/lib/opensource/tar";
import type {
  EnvVar,
  ExternalDependency,
  RepoAnalysis,
  RepoCluster,
  RepoEdgeType,
  RepoFile,
  RepoGraphEdge,
  RepoGraphNode,
  RepoNodeType,
  SourceEvidence,
  AnalysisConfidence,
} from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Limits                                                              */
/* ------------------------------------------------------------------ */

const TAR_LIMITS = { maxFiles: 6000, maxTotalBytes: 52 * 1024 * 1024, maxFileBytes: 400 * 1024 };
const MAX_ANALYZED_FILES = 520;
const MAX_FILE_TEXT = 170_000;
const MAX_SYMBOLS_PER_FILE = 34;
const MAX_TOTAL_SYMBOLS = 2300;
const MAX_FILE_NODES = 760;
const MAX_IMPORT_EDGES = 2200;
const MAX_CALL_EDGES = 420;
const MAX_PACKAGE_EDGES = 520;
const MAX_PACKAGE_NODES = 70;
const MAX_CLUSTERS = 12;

const NODE_BUILTINS = new Set([
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console",
  "constants", "crypto", "dgram", "diagnostics_channel", "dns", "domain",
  "events", "fs", "http", "http2", "https", "inspector", "module", "net",
  "os", "path", "perf_hooks", "process", "punycode", "querystring", "readline",
  "repl", "stream", "string_decoder", "timers", "tls", "trace_events", "tty",
  "url", "util", "v8", "vm", "wasi", "worker_threads", "zlib",
]);

const PY_STDLIB = new Set([
  "__future__", "abc", "argparse", "array", "ast", "asyncio", "base64", "binascii",
  "bisect", "builtins", "calendar", "collections", "colorsys", "concurrent",
  "configparser", "contextlib", "contextvars", "copy", "csv", "ctypes", "dataclasses",
  "datetime", "decimal", "difflib", "dis", "email", "enum", "errno", "fcntl",
  "fnmatch", "fractions", "functools", "gc", "getpass", "gettext", "glob", "gzip",
  "hashlib", "heapq", "hmac", "html", "http", "idna", "importlib", "inspect", "io",
  "ipaddress", "itertools", "json", "keyword", "linecache", "locale", "logging",
  "lzma", "marshal", "math", "mimetypes", "multiprocessing", "numbers", "operator",
  "os", "pathlib", "pickle", "pkgutil", "platform", "plistlib", "pprint", "profile",
  "pty", "pwd", "queue", "random", "re", "readline", "reprlib", "resource", "sched",
  "secrets", "select", "selectors", "shelve", "shlex", "shutil", "signal", "site",
  "smtplib", "socket", "socketserver", "sqlite3", "ssl", "stat", "statistics",
  "string", "stringprep", "struct", "subprocess", "sys", "sysconfig", "tarfile",
  "tempfile", "termios", "textwrap", "threading", "time", "timeit", "tkinter",
  "token", "tokenize", "tomllib", "trace", "traceback", "tracemalloc", "tty",
  "types", "typing", "unicodedata", "unittest", "urllib", "uuid", "venv", "warnings",
  "wave", "weakref", "webbrowser", "xml", "xmlrpc", "zipfile", "zipimport", "zlib",
  "zoneinfo",
]);

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function normalizeJoin(parts: string[]): string | null {
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "cluster"
  );
}

function stripJsonComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

type AliasRule = { prefix: string; targets: string[] };

function parseTsconfigAliases(texts: Map<string, string>): AliasRule[] {
  const rules: AliasRule[] = [];
  for (const [path, raw] of texts) {
    if (!/(^|\/)(tsconfig|jsconfig)\.json$/.test(path) || path.split("/").length > 3) continue;
    if (raw.length > 30_000) continue;
    const text = stripJsonComments(raw);
    const baseUrl = /"baseUrl"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? ".";
    const pathsBlock = /"paths"\s*:\s*\{([\s\S]*?)\}/.exec(text)?.[1];
    if (!pathsBlock) continue;
    const entryRe = /"([^"]+)"\s*:\s*\[([^\]]*)\]/g;
    let match = entryRe.exec(pathsBlock);
    let guard = 0;
    while (match && guard < 20) {
      const prefix = match[1].replace(/\*$/, "");
      const targets = (match[2].match(/"([^"]+)"/g) ?? [])
        .map((quoted) => quoted.slice(1, -1).replace(/\*$/, ""))
        .map((target) => {
          const joined = normalizeJoin([dirname(path) === "" ? "" : dirname(path), baseUrl, target]);
          return joined ? `${joined}/` : "";
        });
      if (prefix && targets.length > 0) rules.push({ prefix, targets });
      match = entryRe.exec(pathsBlock);
      guard += 1;
    }
    break;
  }
  return rules;
}

function jsCandidates(base: string): string[] {
  const clean = base.replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!clean) return [];
  const out = [clean];
  const exts = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".vue", ".svelte"];
  for (const ext of exts) out.push(`${clean}${ext}`);
  if (/\.(js|jsx|mjs|cjs)$/.test(clean)) {
    const stem = clean.replace(/\.(js|jsx|mjs|cjs)$/, "");
    for (const ext of [".ts", ".tsx", ".d.ts", ".js", ".jsx"]) out.push(`${stem}${ext}`);
  }
  for (const ext of [".ts", ".tsx", ".js", ".jsx"]) out.push(`${clean}/index${ext}`);
  return out;
}

type ResolvedImport =
  | { kind: "internal"; path: string; evidence: SourceEvidence; confidence: AnalysisConfidence }
  | { kind: "external"; ecosystem: "npm" | "pypi" | "go" | "cargo" | "other"; name: string; evidence: SourceEvidence; confidence: AnalysisConfidence }
  | { kind: "skip" };

function resolveJsImport(
  specRaw: string,
  filePath: string,
  fileSet: Set<string>,
  aliases: AliasRule[],
): ResolvedImport {
  const spec = specRaw.replace(/[?#].*$/, "").trim();
  if (!spec) return { kind: "skip" };
  if (spec.startsWith("node:") || NODE_BUILTINS.has(spec.split("/")[0])) {
    return { kind: "skip" };
  }
  const tryCandidates = (bases: string[], evidence: SourceEvidence, confidence: AnalysisConfidence) => {
    for (const base of bases) {
      for (const candidate of jsCandidates(base)) {
        if (fileSet.has(candidate)) {
          return { kind: "internal", path: candidate, evidence, confidence } as ResolvedImport;
        }
      }
    }
    return null;
  };
  if (spec.startsWith(".")) {
    const joined = normalizeJoin([dirname(filePath), ...spec.split("/")]);
    if (joined === null) return { kind: "skip" };
    return tryCandidates([joined || "index"], "static", "high") ?? { kind: "skip" };
  }
  for (const alias of aliases) {
    if (spec.startsWith(alias.prefix)) {
      const rest = spec.slice(alias.prefix.length);
      const direct = tryCandidates(
        alias.targets.map((target) => `${target}${rest}`),
        "static",
        "high",
      );
      if (direct) return direct;
    }
  }
  if (spec.startsWith("@/") || spec.startsWith("~/") || spec.startsWith("/")) {
    const rest = spec.replace(/^[@~]\//, "");
    const guessed = tryCandidates(
      ["src", "app", "lib", "packages"].map((root) => `${root}/${rest}`),
      "inferred",
      "medium",
    );
    return guessed ?? { kind: "skip" };
  }
  if (spec.startsWith("http:") || spec.startsWith("https:") || spec.startsWith("data:")) {
    return { kind: "skip" };
  }
  const name = spec.startsWith("@")
    ? spec.split("/").slice(0, 2).join("/")
    : spec.split("/")[0];
  if (!name || name.includes(":")) return { kind: "skip" };
  return { kind: "external", ecosystem: "npm", name, evidence: "static", confidence: "high" };
}

function resolvePythonImport(
  imp: ExtractedImport,
  filePath: string,
  fileSet: Set<string>,
  localTops: Set<string>,
): ResolvedImport {
  const spec = imp.specifier;
  if (!spec) return { kind: "skip" };
  if (spec.startsWith(".")) {
    const dots = spec.length - spec.replace(/^\.+/, "").length;
    const rest = spec.slice(dots).replace(/\./g, "/");
    let dirParts = dirname(filePath).split("/").filter(Boolean);
    for (let step = 1; step < dots; step += 1) dirParts = dirParts.slice(0, -1);
    const bases: string[] = [];
    if (rest) {
      const joined = normalizeJoin([...dirParts, rest]);
      if (joined) bases.push(joined);
    } else {
      for (const name of imp.names) {
        const joined = normalizeJoin([...dirParts, name]);
        if (joined) bases.push(joined);
      }
      const init = normalizeJoin([...dirParts, "__init__"]);
      if (init) bases.push(init);
    }
    for (const base of bases) {
      for (const candidate of [`${base}.py`, `${base}/__init__.py`]) {
        if (fileSet.has(candidate)) {
          return { kind: "internal", path: candidate, evidence: "static", confidence: "high" };
        }
      }
    }
    return { kind: "skip" };
  }
  const top = spec.split(".")[0];
  if (PY_STDLIB.has(top)) return { kind: "skip" };
  if (localTops.has(top)) {
    const modulePath = spec.replace(/\./g, "/");
    const bases = [modulePath, `src/${modulePath}`, `lib/${modulePath}`];
    for (const base of bases) {
      for (const candidate of [`${base}.py`, `${base}/__init__.py`]) {
        if (fileSet.has(candidate)) {
          return { kind: "internal", path: candidate, evidence: "static", confidence: "high" };
        }
      }
    }
    for (const name of imp.names) {
      for (const base of bases.slice(0, 2)) {
        for (const candidate of [`${base}/${name}.py`, `${base}/${name}/__init__.py`]) {
          if (fileSet.has(candidate)) {
            return { kind: "internal", path: candidate, evidence: "static", confidence: "high" };
          }
        }
      }
    }
    return { kind: "skip" };
  }
  return { kind: "external", ecosystem: "pypi", name: top, evidence: "static", confidence: "high" };
}

function resolveGoImport(
  spec: string,
  goModule: string | null,
  fileSet: Set<string>,
): ResolvedImport {
  if (goModule && spec.startsWith(goModule)) {
    const dir = spec.slice(goModule.length).replace(/^\/+/, "");
    const targets = [...fileSet]
      .filter((path) => path.endsWith(".go") && !isTestPath(path) && (dir === "" ? !path.includes("/") : path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes("/")))
      .slice(0, 2);
    if (targets.length > 0) {
      return { kind: "internal", path: targets[0], evidence: "inferred", confidence: "medium" };
    }
    return { kind: "skip" };
  }
  const first = spec.split("/")[0];
  if (!first.includes(".")) return { kind: "skip" };
  const segments = spec.split("/");
  const name = ["github.com", "gitlab.com", "bitbucket.org", "golang.org", "google.golang.org", "k8s.io"].includes(first)
    ? segments.slice(0, 3).join("/")
    : segments.slice(0, 2).join("/");
  return { kind: "external", ecosystem: "go", name, evidence: "static", confidence: "high" };
}

function resolveRustImport(
  spec: string,
  filePath: string,
  fileSet: Set<string>,
  cargoDeps: Set<string>,
): ResolvedImport {
  if (spec.startsWith("./")) {
    const base = normalizeJoin([dirname(filePath), ...spec.slice(2).split("/")]);
    if (!base) return { kind: "skip" };
    for (const candidate of [`${base}.rs`, `${base}/mod.rs`]) {
      if (fileSet.has(candidate)) {
        return { kind: "internal", path: candidate, evidence: "static", confidence: "high" };
      }
    }
    return { kind: "skip" };
  }
  if (cargoDeps.has(spec)) {
    return { kind: "external", ecosystem: "cargo", name: spec, evidence: "static", confidence: "high" };
  }
  return { kind: "skip" };
}

/* ------------------------------------------------------------------ */
/* Main analyzer                                                       */
/* ------------------------------------------------------------------ */

export type AnalyzeInput = { owner: string; repo: string; ref?: string };

export async function analyzeRepository(input: AnalyzeInput): Promise<RepoAnalysis> {
  const summary = await fetchRepository(input.owner, input.repo);
  const branch = input.ref?.trim() || summary.defaultBranch;
  const commit = await resolveCommit(summary.owner, summary.name, branch);
  const id = analysisCacheId(summary.owner, summary.name, commit.sha);
  const cached = getCachedAnalysis(id);
  if (cached) return cached.analysis;

  const tarball = await downloadTarball(summary.owner, summary.name, commit.sha);
  const tar = extractTarGz(tarball, TAR_LIMITS, (path) => {
    if (isSkippedDirPath(path)) return false;
    if (isBinaryPath(path)) return false;
    if (isGeneratedPath(path)) return false;
    return true;
  });

  const entries = new Map(tar.entries.map((entry) => [entry.path, entry]));
  const allPaths = [...entries.keys()].sort();

  /* Decode text once for files we may need as text. */
  const textCache = new Map<string, string>();
  const getText = (path: string): string | null => {
    const cachedText = textCache.get(path);
    if (cachedText !== undefined) return cachedText;
    const entry = entries.get(path);
    if (!entry || bufferLooksBinary(entry.data)) return null;
    const text = entry.data.toString("utf8").replace(/\r\n/g, "\n");
    textCache.set(path, text);
    return text;
  };

  /* ---------- License file ---------- */
  const licensePaths = allPaths
    .filter((path) => isLicensePath(path))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  const licensePath = licensePaths.find((path) => path.toLowerCase().startsWith("license") || path.toLowerCase().startsWith("licence")) ?? licensePaths[0] ?? null;
  const licenseText = licensePath ? getText(licensePath) ?? "" : "";
  const license = detectLicense({
    filePath: licensePath,
    text: licenseText,
    githubSpdx: summary.license,
    githubName: summary.licenseName,
  });

  /* ---------- README ---------- */
  const readmePath =
    allPaths.find((path) => /^readme(\.(md|rst|txt))?$/i.test(path)) ??
    allPaths.find((path) => /^docs\/readme(\.(md|rst|txt))?$/i.test(path)) ??
    null;
  const readmeText = readmePath ? getText(readmePath) ?? "" : "";
  const readmeExcerpt = readmeText ? cleanReadmeExcerpt(readmeText) : "";

  /* ---------- Manifests ---------- */
  const manifestTexts = new Map<string, string>();
  for (const path of allPaths) {
    if (path.split("/").length > 3) continue;
    if (isManifestPath(path)) {
      const text = getText(path);
      if (text !== null) manifestTexts.set(path, text);
    }
  }
  const manifestResult = parseManifests(manifestTexts);
  const tsconfigTexts = new Map<string, string>();
  for (const path of allPaths) {
    if (/(^|\/)(tsconfig|jsconfig)\.json$/.test(path) && path.split("/").length <= 3) {
      const text = getText(path);
      if (text !== null) tsconfigTexts.set(path, text);
    }
  }
  const aliases = parseTsconfigAliases(tsconfigTexts);

  /* ---------- File selection ---------- */
  const classified = allPaths.map((path) => {
    const language = languageForPath(path);
    const kind = fileKindFor(path, language);
    return { path, language, kind, bytes: entries.get(path)?.size ?? 0 };
  });
  const codeCandidates = classified
    .filter((file) => (file.kind === "code" || file.kind === "test") && isCodeLanguage(file.language))
    .sort((a, b) => {
      const depthDiff = a.path.split("/").length - b.path.split("/").length;
      if (depthDiff !== 0) return depthDiff;
      const testDiff = Number(a.kind === "test") - Number(b.kind === "test");
      if (testDiff !== 0) return testDiff;
      return a.bytes - b.bytes;
    });
  const verbose = process.env.MIND_OSE_VERBOSE === "1";
  const analyzedCandidates = codeCandidates.slice(0, MAX_ANALYZED_FILES);
  const analyzedPaths = new Set(analyzedCandidates.map((file) => file.path));

  const includedMeta: Array<{ path: string; language: string; kind: RepoFile["kind"] }> = [];
  const includedSeen = new Set<string>();
  const addIncluded = (path: string, language: string, kind: RepoFile["kind"]) => {
    if (includedSeen.has(path)) return;
    if (includedMeta.length >= MAX_FILE_NODES) return;
    includedSeen.add(path);
    includedMeta.push({ path, language, kind });
  };
  for (const file of analyzedCandidates) addIncluded(file.path, file.language, file.kind);
  if (licensePath) addIncluded(licensePath, "Text", "license");
  if (readmePath) addIncluded(readmePath, languageForPath(readmePath), "docs");
  for (const file of classified) {
    if (
      file.language === "CSS" ||
      file.language === "SCSS" ||
      file.language === "Less" ||
      file.language === "SVG"
    ) {
      addIncluded(file.path, file.language, file.kind);
      if (includedMeta.length >= MAX_FILE_NODES) break;
    }
  }
  for (const file of classified) {
    if (file.path.includes("/")) continue;
    if (file.kind === "manifest" || file.kind === "config" || (file.kind === "other" && /\.(json|ya?ml|toml|ini|cfg)$/i.test(file.path))) {
      if (/^\.env(\.|$)/i.test(file.path) && !/\.(example|sample|template)$/i.test(file.path)) continue;
      addIncluded(file.path, file.language, file.kind);
      if (includedMeta.length >= MAX_FILE_NODES) break;
    }
  }

  const fileSet = new Set(includedMeta.map((file) => file.path));

  /* Python local top-level packages. */
  const localTops = new Set<string>();
  for (const file of classified) {
    if (!file.path.endsWith(".py")) continue;
    const parts = file.path.split("/");
    if (parts[0] === "tests" || parts[0] === "test" || parts[0] === "docs" || parts[0] === "examples") continue;
    if (parts.length >= 2) localTops.add(parts[0]);
    if (parts[0] === "src" && parts.length >= 3) localTops.add(parts[1]);
    if (parts[0] === "lib" && parts.length >= 3) localTops.add(parts[1]);
  }

  /* ---------- Parse analyzed files ---------- */
  type ParsedFile = {
    path: string;
    language: string;
    kind: RepoFile["kind"];
    bytes: number;
    lines: number;
    text: string | null;
    extracted: ExtractedFile | null;
    limitation?: string;
  };
  const parsedFiles: ParsedFile[] = [];
  for (const file of analyzedCandidates) {
    if (!SYMBOL_LANGUAGES.has(file.language)) {
      const text = getText(file.path);
      parsedFiles.push({
        path: file.path,
        language: file.language,
        kind: file.kind,
        bytes: file.bytes,
        lines: text ? text.split("\n").length : 0,
        text: text === null ? null : text.slice(0, MAX_FILE_TEXT),
        extracted: null,
        limitation: "No symbol parser for this language. Shown as a file-level node.",
      });
      continue;
    }
    const raw = getText(file.path);
    if (raw === null) {
      parsedFiles.push({
        path: file.path,
        language: file.language,
        kind: file.kind,
        bytes: file.bytes,
        lines: 0,
        text: null,
        extracted: null,
        limitation: "Binary or unreadable content. Shown as a file-level node.",
      });
      continue;
    }
    const text = raw.slice(0, MAX_FILE_TEXT);
    const extracted = extractFile(file.path, text, file.language);
    const symbols = extracted.symbols.slice(0, MAX_SYMBOLS_PER_FILE);
    if (extracted.symbols.length > MAX_SYMBOLS_PER_FILE) {
      extracted.symbols = symbols;
      extracted.limitation = `Only the first ${MAX_SYMBOLS_PER_FILE} symbols are listed.`;
    }
    parsedFiles.push({
      path: file.path,
      language: file.language,
      kind: file.kind,
      bytes: file.bytes,
      lines: raw.split("\n").length,
      text,
      extracted,
      limitation: extracted.limitation,
    });
  }

  /* ---------- Clusters ---------- */
  const MONO_ROOTS = new Set(["packages", "apps", "libs", "modules", "plugins", "crates"]);
  const codeDirs = new Map<string, number>();
  for (const file of codeCandidates) {
    if (file.path.includes("/")) {
      const top = file.path.split("/")[0];
      codeDirs.set(top, (codeDirs.get(top) ?? 0) + 1);
    }
  }
  const monoSubdirs = new Map<string, number>();
  for (const file of codeCandidates) {
    const parts = file.path.split("/");
    if (parts.length >= 3 && MONO_ROOTS.has(parts[0])) {
      const key = `${parts[0]}/${parts[1]}`;
      monoSubdirs.set(key, (monoSubdirs.get(key) ?? 0) + 1);
    }
  }
  const isMonorepo = monoSubdirs.size >= 2;
  const rawClusterOf = (path: string): string => {
    const parts = path.split("/");
    if (parts.length === 1) return "__root__";
    if (isMonorepo && parts.length >= 3 && MONO_ROOTS.has(parts[0])) {
      return `${parts[0]}/${parts[1]}`;
    }
    return parts[0];
  };
  const clusterStats = new Map<string, { files: number; codeFiles: number; names: string[]; languages: Map<string, number> }>();
  for (const meta of includedMeta) {
    const key = rawClusterOf(meta.path);
    if (!clusterStats.has(key)) {
      clusterStats.set(key, { files: 0, codeFiles: 0, names: [], languages: new Map() });
    }
    const stat = clusterStats.get(key)!;
    stat.files += 1;
    if (meta.kind === "code" || meta.kind === "test") stat.codeFiles += 1;
    stat.names.push(basename(meta.path));
    stat.languages.set(meta.language, (stat.languages.get(meta.language) ?? 0) + 1);
  }
  const rootStat = clusterStats.get("__root__");
  const rootHasCode = (rootStat?.codeFiles ?? 0) > 0;
  const dirClusterKeys = [...clusterStats.keys()]
    .filter((key) => key !== "__root__")
    .sort((a, b) => (clusterStats.get(b)?.codeFiles ?? 0) - (clusterStats.get(a)?.codeFiles ?? 0));
  const keptDirs = dirClusterKeys.slice(0, rootHasCode || rootStat ? MAX_CLUSTERS - 1 : MAX_CLUSTERS);
  const overflowDirs = new Set(dirClusterKeys.slice(keptDirs.length));
  const clusterKeyOfFile = (path: string): string => {
    const raw = rawClusterOf(path);
    if (raw === "__root__") return "__root__";
    if (overflowDirs.has(raw)) return "__other__";
    return raw;
  };

  const clusters: RepoCluster[] = [];
  const clusterNodeId = new Map<string, string>();
  const usedSlugs = new Set<string>();
  const makeCluster = (key: string, stat: { files: number; names: string[]; languages: Map<string, number> }) => {
    let idSlug = slug(key === "__root__" ? (rootHasCode ? "root-modules" : "repository-files") : key === "__other__" ? "other-modules" : key);
    while (usedSlugs.has(idSlug)) idSlug = `${idSlug}-2`;
    usedSlugs.add(idSlug);
    const id = `cluster:${idSlug}`;
    const languages = [...stat.languages.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const name =
      key === "__root__"
        ? rootHasCode
          ? "Root modules"
          : "Repository files"
        : key === "__other__"
          ? "Other modules"
          : key;
    const info = classifyCluster(key === "__root__" || key === "__other__" ? "" : key, stat.names, languages);
    return {
      id,
      name,
      kind: key === "__root__" && !rootHasCode ? "Repository metadata" : info.kind,
      description: info.description,
      path: key === "__root__" || key === "__other__" ? "" : key,
      fileCount: stat.files,
      symbolCount: 0,
      languages,
    } satisfies RepoCluster;
  };
  const clusterKeyToId = new Map<string, string>();
  if (rootStat) {
    const cluster = makeCluster("__root__", rootStat);
    clusters.push(cluster);
    clusterKeyToId.set("__root__", cluster.id);
  }
  for (const key of keptDirs) {
    const stat = clusterStats.get(key)!;
    const cluster = makeCluster(key, stat);
    clusters.push(cluster);
    clusterKeyToId.set(key, cluster.id);
  }
  if (overflowDirs.size > 0) {
    const stat = { files: 0, names: [] as string[], languages: new Map<string, number>() };
    for (const key of overflowDirs) {
      const source = clusterStats.get(key);
      if (!source) continue;
      stat.files += source.files;
      stat.names.push(...source.names.slice(0, 12));
      for (const [lang, count] of source.languages) {
        stat.languages.set(lang, (stat.languages.get(lang) ?? 0) + count);
      }
    }
    const cluster = makeCluster("__other__", stat);
    clusters.push(cluster);
    clusterKeyToId.set("__other__", cluster.id);
  }
  for (const cluster of clusters) clusterNodeId.set(cluster.id, cluster.id);

  /* ---------- Graph assembly ---------- */
  const nodes: RepoGraphNode[] = [];
  const nodeIds = new Set<string>();
  const edges: RepoGraphEdge[] = [];
  const edgeIds = new Set<string>();
  const addNode = (node: RepoGraphNode): boolean => {
    if (nodeIds.has(node.id)) return false;
    nodeIds.add(node.id);
    nodes.push(node);
    return true;
  };
  const addEdge = (
    source: string,
    target: string,
    type: RepoEdgeType,
    evidence: SourceEvidence,
    confidence: AnalysisConfidence,
    description?: string,
  ): boolean => {
    if (source === target) return false;
    if (!nodeIds.has(source) || !nodeIds.has(target)) return false;
    const id = `edge:${source}->${target}:${type}`;
    if (edgeIds.has(id)) return false;
    edgeIds.add(id);
    edges.push({ id, source, target, type, evidence, confidence, ...(description ? { description } : {}) });
    return true;
  };

  const repoId = `repo:${summary.owner}/${summary.name}`;
  addNode({
    id: repoId,
    type: "repository",
    name: summary.fullName,
    description:
      summary.description ||
      (readmeExcerpt ? readmeExcerpt.slice(0, 200) : `Repository pinned at commit ${commit.sha.slice(0, 7)}.`),
    evidence: "static",
    confidence: "high",
    meta: {
      Branch: branch,
      Commit: commit.sha,
      Stars: String(summary.stars),
      License: license.spdx ?? license.name,
      ...(summary.language ? { Language: summary.language } : {}),
    },
  });

  for (const cluster of clusters) {
    addNode({
      id: cluster.id,
      type: "cluster",
      name: cluster.name,
      path: cluster.path || undefined,
      parentId: repoId,
      description: cluster.description,
      evidence: "static",
      confidence: "high",
      meta: {
        Kind: cluster.kind,
        Files: String(cluster.fileCount),
        ...(cluster.languages.length ? { Languages: cluster.languages.slice(0, 4).join(", ") } : {}),
      },
    });
    addEdge(repoId, cluster.id, "contains", "static", "high", "Directory group");
  }

  /* Files, symbols and per-file facts */
  const fileNodeId = (path: string) => `file:${path}`;
  const symbolNodeRefs: Array<{ id: string; name: string; kind: RepoNodeType; filePath: string; exported: boolean }> = [];
  let totalSymbols = 0;
  const repoFiles: RepoFile[] = [];
  const parsedByPath = new Map(parsedFiles.map((file) => [file.path, file]));
  const envMap = new Map<string, Set<string>>();
  const externalUsage = new Map<string, { ecosystem: ExternalDependency["ecosystem"]; files: Set<string> }>();
  const frameworkHints = new Set<string>();
  const fileImportResolutions = new Map<string, Array<{ target: string; evidence: SourceEvidence; confidence: AnalysisConfidence; dynamic: boolean }>>();
  const symbolIdsByExtractedKey = new Map<string, string>();
  const callsByFile = new Map<string, ExtractedFile["calls"]>();
  const importedNamesByFile = new Map<string, Map<string, string>>();

  const recordEnv = (name: string, path: string) => {
    if (!envMap.has(name)) envMap.set(name, new Set());
    envMap.get(name)!.add(path);
  };
  const recordExternal = (
    name: string,
    ecosystem: ExternalDependency["ecosystem"],
    path: string,
  ) => {
    const key = manifestKey(ecosystem, name);
    if (!externalUsage.has(key)) {
      externalUsage.set(key, { ecosystem, files: new Set() });
    }
    externalUsage.get(key)!.files.add(path);
  };

  for (const meta of includedMeta) {
    const parsed = parsedByPath.get(meta.path) ?? null;
    const clusterKey = clusterKeyOfFile(meta.path);
    const clusterId = clusterKeyToId.get(clusterKey) ?? null;
    const parentId = clusterId ?? repoId;
    const extracted = parsed?.extracted ?? null;
    const symbolCount = extracted?.symbols.length ?? 0;
    const exportsList = extracted?.exports ?? [];
    const isRoute = Boolean(extracted?.symbols.some((symbol) => symbol.kind === "route"));
    const analysisLevel: RepoFile["analysisLevel"] = extracted
      ? "symbol"
      : parsed && parsed.limitation
        ? "file"
        : "none";
    let description = "";
    if (meta.kind === "license") {
      description = `License file · ${license.name}.`;
    } else if (meta.kind === "manifest") {
      description = `${meta.language} dependency manifest.`;
    } else if (meta.kind === "docs") {
      description = `Documentation${readmeExcerpt ? `: ${readmeExcerpt.slice(0, 120)}` : ""}`;
    } else if (extracted) {
      description = `${meta.language} ${meta.kind} · ${symbolCount} symbol${symbolCount === 1 ? "" : "s"}${exportsList.length ? ` · exports ${exportsList.slice(0, 4).join(", ")}` : ""}`;
    } else {
      description = `${meta.language} file${parsed?.limitation ? ` · ${parsed.limitation}` : " · file-level analysis only"}`;
    }
    addNode({
      id: fileNodeId(meta.path),
      type: "file",
      name: basename(meta.path),
      path: meta.path,
      filePath: meta.path,
      clusterId: clusterId ?? undefined,
      parentId,
      language: meta.language,
      description,
      evidence: "static",
      confidence: "high",
      analysisLevel: analysisLevel === "none" ? undefined : analysisLevel,
      meta: {
        Kind: meta.kind,
        ...(extracted ? { Symbols: String(symbolCount) } : {}),
        ...(extracted?.limitation ? { Limitation: extracted.limitation } : {}),
      },
    });
    addEdge(parentId, fileNodeId(meta.path), "contains", "static", "high", `File in ${clusterKey === "__root__" ? "repository root" : clusterKey}`);

    repoFiles.push({
      path: meta.path,
      language: meta.language,
      kind: meta.kind,
      bytes: parsed?.bytes ?? entries.get(meta.path)?.size ?? 0,
      lines: parsed?.lines ?? 0,
      clusterId,
      analyzed: Boolean(extracted),
      analysisLevel,
      symbolCount,
      importCount: extracted?.imports.length ?? 0,
      isRoute,
      exported: exportsList.slice(0, 12),
      ...(parsed?.limitation ? { limitation: parsed.limitation } : {}),
    });

    if (!extracted || !parsed) continue;
    for (const hint of extracted.hints) frameworkHints.add(hint);
    for (const envVar of extracted.envVars) recordEnv(envVar, meta.path);
    callsByFile.set(meta.path, extracted.calls);

    /* Symbols */
    for (const symbol of extracted.symbols) {
      if (totalSymbols >= MAX_TOTAL_SYMBOLS) break;
      const typeMap: Record<ExtractedSymbol["kind"], RepoNodeType> = {
        function: "function",
        class: "class",
        method: "method",
        interface: "interface",
        component: "component",
        route: "route",
        model: "model",
      };
      const type = typeMap[symbol.kind];
      let parentNode = fileNodeId(meta.path);
      if (symbol.parent) {
        const parentKey = [...symbolIdsByExtractedKey.entries()].find(
          ([key, id]) => key.startsWith(`sym:${meta.path}#${symbol.parent}@`) && nodeIds.has(id),
        );
        if (parentKey) parentNode = parentKey[1];
      }
      const added = addNode({
        id: symbol.key,
        type,
        name: symbol.name,
        path: meta.path,
        filePath: meta.path,
        clusterId: clusterId ?? undefined,
        parentId: parentNode,
        lineStart: symbol.lineStart,
        lineEnd: Math.max(symbol.lineStart, symbol.lineEnd),
        language: meta.language,
        description: symbol.signature,
        exported: symbol.exported,
        signature: symbol.signature,
        evidence: "static",
        confidence: "high",
        meta: {
          Kind: symbol.kind,
          ...(symbol.exported ? { Exported: "yes" } : {}),
          ...(symbol.routeMethod ? { Method: symbol.routeMethod } : {}),
          ...(symbol.routePath ? { Route: symbol.routePath } : {}),
          ...(symbol.extendsName ? { Extends: symbol.extendsName } : {}),
          ...(symbol.parent ? { Class: symbol.parent } : {}),
        },
      });
      if (added) {
        totalSymbols += 1;
        symbolIdsByExtractedKey.set(symbol.key, symbol.key);
        addEdge(parentNode, symbol.key, "contains", "static", "high", `Declared in ${basename(meta.path)}`);
        if (symbol.parent) {
          /* Method also belongs to the file for hierarchy clarity. */
          symbolNodeRefs.push({
            id: symbol.key,
            name: symbol.name,
            kind: type,
            filePath: meta.path,
            exported: symbol.exported,
          });
        } else {
          symbolNodeRefs.push({
            id: symbol.key,
            name: symbol.name,
            kind: type,
            filePath: meta.path,
            exported: symbol.exported,
          });
        }
      }
      /* Inheritance edges to local classes. */
      if (symbol.extendsName) {
        const target = symbolNodeRefs.find(
          (ref) => ref.kind === "class" && ref.name === symbol.extendsName && ref.id !== symbol.key,
        );
        if (target) addEdge(symbol.key, target.id, "extends", "static", "medium", `${symbol.name} extends ${symbol.extendsName}`);
      }
      for (const implName of symbol.implementsNames ?? []) {
        const target = symbolNodeRefs.find(
          (ref) => (ref.kind === "interface" || ref.kind === "class") && ref.name === implName && ref.id !== symbol.key,
        );
        if (target) addEdge(symbol.key, target.id, "implements", "static", "medium", `${symbol.name} implements ${implName}`);
      }
    }
  }
  for (const cluster of clusters) {
    cluster.symbolCount = repoFiles
      .filter((file) => file.clusterId === cluster.id)
      .reduce((sum, file) => sum + file.symbolCount, 0);
  }

  /* ---------- Imports, external packages ---------- */
  const cargoDeps = new Set(
    [...manifestResult.declared.values()]
      .filter((dep) => dep.ecosystem === "cargo")
      .map((dep) => dep.name),
  );
  let importEdgeCount = 0;
  for (const parsed of parsedFiles) {
    const extracted = parsed.extracted;
    if (!extracted) continue;
    const resolutions: Array<{ target: string; evidence: SourceEvidence; confidence: AnalysisConfidence; dynamic: boolean }> = [];
    const importNames = new Map<string, string>();
    for (const imp of extracted.imports) {
      let resolved: ResolvedImport;
      if (parsed.language === "Python") {
        resolved = resolvePythonImport(imp, parsed.path, fileSet, localTops);
      } else if (parsed.language === "Go") {
        resolved = resolveGoImport(imp.specifier, manifestResult.goModule, fileSet);
      } else if (parsed.language === "Rust") {
        resolved = resolveRustImport(imp.specifier, parsed.path, fileSet, cargoDeps);
      } else if (parsed.language === "Java") {
        const suffix = `/${imp.specifier.replace(/\./g, "/")}.java`;
        const hit = [...fileSet].find((path) => path.endsWith(suffix));
        resolved = hit
          ? { kind: "internal", path: hit, evidence: "inferred", confidence: "medium" }
          : { kind: "skip" };
      } else {
        resolved = resolveJsImport(imp.specifier, parsed.path, fileSet, aliases);
      }
      if (resolved.kind === "internal") {
        if (resolved.path === parsed.path) continue;
        resolutions.push({
          target: resolved.path,
          evidence: resolved.evidence,
          confidence: resolved.confidence,
          dynamic: imp.dynamic,
        });
        if (!imp.dynamic) {
          for (const name of imp.names) {
            if (!importNames.has(name)) importNames.set(name, resolved.path);
          }
        }
      } else if (resolved.kind === "external") {
        recordExternal(resolved.name, resolved.ecosystem, parsed.path);
      }
    }
    fileImportResolutions.set(parsed.path, resolutions);
    importedNamesByFile.set(parsed.path, importNames);

    for (const resolution of resolutions) {
      if (importEdgeCount >= MAX_IMPORT_EDGES) break;
      const isDynamic = resolution.dynamic;
      const targetIsTest = isTestPath(resolution.target);
      const sourceIsTest = isTestPath(parsed.path);
      if (sourceIsTest && !targetIsTest) {
        /* Source file is tested by this test file. */
        if (
          addEdge(
            fileNodeId(resolution.target),
            fileNodeId(parsed.path),
            "tested-by",
            "static",
            "high",
            `Test file ${basename(parsed.path)} imports ${basename(resolution.target)}`,
          )
        ) {
          importEdgeCount += 1;
        }
        continue;
      }
      if (
        addEdge(
          fileNodeId(parsed.path),
          fileNodeId(resolution.target),
          "imports",
          resolution.evidence,
          isDynamic ? "low" : resolution.confidence,
          isDynamic ? "dynamic import" : undefined,
        )
      ) {
        importEdgeCount += 1;
      }
    }
  }

  /* External dependency nodes and edges */
  const sortedExternal = [...externalUsage.entries()]
    .sort((a, b) => b[1].files.size - a[1].files.size)
    .slice(0, MAX_PACKAGE_NODES);
  let externalClusterId: string | null = null;
  if (sortedExternal.length > 0) {
    externalClusterId = "cluster:external-dependencies";
    addNode({
      id: externalClusterId,
      type: "cluster",
      name: "External dependencies",
      parentId: repoId,
      description: "Packages imported by repository source files that are not part of the repository.",
      evidence: "static",
      confidence: "high",
      meta: { Kind: "External packages", Packages: String(sortedExternal.length) },
    });
    addEdge(repoId, externalClusterId, "contains", "static", "high", "External packages");
    let pkgEdges = 0;
    for (const [key, usage] of sortedExternal) {
      const name = key.slice(key.indexOf(":") + 1);
      const declaredDep = manifestResult.declared.get(key);
      const nodeId = `pkg:${usage.ecosystem}:${name}`;
      addNode({
        id: nodeId,
        type: "external",
        name,
        parentId: externalClusterId,
        description: `${usage.ecosystem} package${declaredDep?.version ? ` ${declaredDep.version}` : ""} · imported by ${usage.files.size} file${usage.files.size === 1 ? "" : "s"}`,
        evidence: "static",
        confidence: "high",
        meta: {
          Ecosystem: usage.ecosystem,
          ...(declaredDep?.version ? { Version: declaredDep.version } : {}),
          ...(declaredDep ? { Declared: declaredDep.dependencyType } : { Declared: "not in manifest" }),
          UsedBy: String(usage.files.size),
        },
      });
      addEdge(externalClusterId, nodeId, "contains", "static", "high");
      for (const file of usage.files) {
        if (pkgEdges >= MAX_PACKAGE_EDGES) break;
        const target = fileNodeId(file);
        if (!nodeIds.has(target)) continue;
        if (addEdge(target, nodeId, "depends-on", "static", "high", `imports ${name}`)) pkgEdges += 1;
      }
    }
  }

  /* Calls (inferred from name matching) */
  const symbolIndex = new Map<string, Array<{ id: string; filePath: string; kind: RepoNodeType }>>();
  for (const ref of symbolNodeRefs) {
    if (ref.kind === "route" || ref.kind === "interface") continue;
    const list = symbolIndex.get(ref.name) ?? [];
    list.push({ id: ref.id, filePath: ref.filePath, kind: ref.kind });
    symbolIndex.set(ref.name, list);
  }
  let callEdges = 0;
  const emittedCalls = new Set<string>();
  for (const parsed of parsedFiles) {
    const extracted = parsed.extracted;
    if (!extracted || extracted.calls.length === 0) continue;
    const importNames = importedNamesByFile.get(parsed.path) ?? new Map<string, string>();
    const symbolsByKey = new Map(extracted.symbols.map((symbol) => [symbol.key, symbol]));
    for (const call of extracted.calls) {
      if (callEdges >= MAX_CALL_EDGES) break;
      const enclosing = enclosingSymbol(extracted.symbols, call.line);
      if (!enclosing) continue;
      const sourceId = enclosing.key;
      if (!nodeIds.has(sourceId)) continue;
      if (enclosing.name === call.name) continue;
      const candidates = (symbolIndex.get(call.name) ?? []).filter((entry) => entry.id !== sourceId);
      if (candidates.length === 0) continue;
      const importedFromFile = importNames.get(call.name);
      let target: { id: string; evidence: SourceEvidence; confidence: AnalysisConfidence } | null = null;
      if (importedFromFile) {
        const match = candidates.find((entry) => entry.filePath === importedFromFile);
        if (match) target = { id: match.id, evidence: "inferred", confidence: "medium" };
      }
      if (!target) {
        const sameFile = candidates.filter((entry) => entry.filePath === parsed.path);
        if (sameFile.length === 1) target = { id: sameFile[0].id, evidence: "inferred", confidence: "medium" };
        else if (sameFile.length === 0 && candidates.length === 1) {
          target = { id: candidates[0].id, evidence: "inferred", confidence: "low" };
        }
      }
      if (!target) continue;
      const key = `${sourceId}->${target.id}`;
      if (emittedCalls.has(key)) continue;
      emittedCalls.add(key);
      if (
        addEdge(
          sourceId,
          target.id,
          "calls",
          target.evidence,
          target.confidence,
          `Name match: ${call.name}${target.confidence === "low" ? " (unconfirmed by imports)" : ""}`,
        )
      ) {
        callEdges += 1;
      }
    }
    void symbolsByKey;
  }

  /* ---------- External dependency list ---------- */
  const externalDependencies: ExternalDependency[] = [];
  const allKeys = new Set<string>([...manifestResult.declared.keys(), ...externalUsage.keys()]);
  for (const key of allKeys) {
    const declaredDep = manifestResult.declared.get(key);
    const usage = externalUsage.get(key);
    const ecosystem = (declaredDep?.ecosystem ?? usage?.ecosystem ?? "other") as ExternalDependency["ecosystem"];
    const name = declaredDep?.name ?? key.slice(key.indexOf(":") + 1);
    if (ecosystem === "go" && name.startsWith((manifestResult.goModule ?? "\0") + "/")) continue;
    externalDependencies.push({
      name,
      version: declaredDep?.version,
      ecosystem,
      dependencyType: declaredDep?.dependencyType ?? "unknown",
      usedBy: usage ? [...usage.files].slice(0, 12) : [],
      declared: Boolean(declaredDep),
    });
  }
  externalDependencies.sort((a, b) => {
    const useDiff = b.usedBy.length - a.usedBy.length;
    if (useDiff !== 0) return useDiff;
    return a.name.localeCompare(b.name);
  });

  /* ---------- Env vars ---------- */
  const envVars: EnvVar[] = [...envMap.entries()]
    .map(([name, files]) => ({ name, files: [...files].slice(0, 10) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 40);

  /* ---------- Security ---------- */
  const security = collectSecurityFindings({
    allPaths,
    analyzedFiles: parsedFiles
      .filter((file) => file.text !== null && file.kind !== "docs")
      .map((file) => ({ path: file.path, text: file.text ?? "" })),
    npmScripts: manifestResult.npmScripts,
  });

  /* ---------- Languages ---------- */
  let languages = summary.languages ?? [];
  if (languages.length === 0) {
    const counts = new Map<string, number>();
    for (const file of codeCandidates) counts.set(file.language, (counts.get(file.language) ?? 0) + 1);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    languages = total
      ? [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([name, count]) => ({ name, percent: Math.round((count / total) * 1000) / 10 }))
      : summary.language
        ? [{ name: summary.language, percent: 100 }]
        : [];
  }
  frameworkHints.delete("OpenAI SDK");
  frameworkHints.delete("Anthropic SDK");

  /* ---------- Limits text ---------- */
  const limits: string[] = [];
  if (tar.truncated) {
    limits.push(
      `The archive was large. ${tar.skippedByLimit} file(s) were skipped by size limits, so the analysis covers a subset of the repository.`,
    );
  }
  if (codeCandidates.length > analyzedCandidates.length) {
    limits.push(
      `${codeCandidates.length} code files were found. The ${analyzedCandidates.length} highest-priority files (shallower paths first, tests last) were parsed. Other files still appear at file level when their directory is in scope.`,
    );
  }
  const fileOnlyLanguages = [...new Set(parsedFiles.filter((file) => file.extracted === null && FILE_ONLY_CODE_LANGUAGES.has(file.language)).map((file) => file.language))];
  if (fileOnlyLanguages.length > 0) {
    limits.push(
      `${fileOnlyLanguages.join(", ")} files have no symbol parser. They appear as file-level nodes only, with dependencies taken from directory and manifest data where possible.`,
    );
  }
  limits.push(
    "Symbols are extracted with structural pattern parsing. Call edges come from name matching and are marked as inferred, not confirmed.",
  );
  limits.push(
    `Analysis is pinned to commit ${commit.sha.slice(0, 7)} on ${branch}. No repository code is executed.`,
  );
  if (summary.archived) limits.push("This repository is archived on GitHub. It may not receive updates.");

  /* ---------- Files for preview cache ---------- */
  const filesForCache = new Map<string, string>();
  for (const meta of includedMeta) {
    const text = getText(meta.path);
    if (text !== null) filesForCache.set(meta.path, text.slice(0, 400_000));
  }

  const analysis: RepoAnalysis = {
    id,
    repository: summary,
    commitSha: commit.sha,
    branch,
    analyzedAt: new Date().toISOString(),
    languages,
    nodes,
    edges,
    clusters,
    files: repoFiles,
    stats: {
      filesInRepo: tar.entries.length + tar.skippedByLimit,
      filesAnalyzed: parsedFiles.filter((file) => file.extracted !== null).length,
      codeFiles: codeCandidates.length,
      symbolCount: totalSymbols,
      edgeCount: edges.length,
      directoryCount: new Set(allPaths.map((path) => dirname(path)).filter(Boolean)).size,
      skippedFiles: tar.skippedByLimit,
      truncated: tar.truncated,
    },
    limits,
    license,
    security,
    externalDependencies: externalDependencies.slice(0, 140),
    envVars,
    manifests: manifestResult.manifests,
    frameworkHints: [...frameworkHints].sort(),
    readme: { path: readmePath, excerpt: readmeExcerpt },
    analysisEngine: {
      label: "Mind built-in structural analyzer",
      method: "Pattern-based structural parsing (static). Call graph inferred by name matching.",
      note: "Files are fetched from the GitHub tarball for one pinned commit and parsed in memory. No repository code runs. Nothing is written to disk.",
    },
  };
  if (verbose) {
    console.log(`[ose] analyzed ${id}: ${nodes.length} nodes, ${edges.length} edges`);
  }
  setCachedAnalysis({ analysis, files: filesForCache, createdAt: Date.now() });
  return analysis;
}

