import type {
  CanvasEdge,
  CanvasNode,
  EndpointSpec,
  NodeType,
} from "@/lib/types";
import type { RepoAnalysis } from "@/lib/opensource/types";
import type {
  PlanningProposal,
  WorkspaceDefinition,
  WorkspaceType,
} from "@/lib/workspaces";

/* ------------------------------------------------------------------ */
/* Codebase import analysis (client-side, file names + small configs)  */
/* No repository code is executed. The browser only reads file names   */
/* and a small set of manifest files.                                  */
/* ------------------------------------------------------------------ */

export type EvidenceLevel = "confirmed" | "inferred" | "uncertain";

export type ImportComponent = {
  id: string;
  name: string;
  type: NodeType;
  description: string;
  evidence: string[];
  level: EvidenceLevel;
};

export type ImportEdge = {
  from: string;
  to: string;
  label: string;
  level: EvidenceLevel;
};

export type ImportAnalysis = {
  source: "local" | "repository";
  name: string;
  fileCount: number;
  totalBytes: number;
  languages: Array<{ name: string; files: number; percent?: number }>;
  frameworks: string[];
  configFiles: string[];
  frontendDirs: string[];
  backendDirs: string[];
  databases: string[];
  apiStyles: string[];
  components: ImportComponent[];
  edges: ImportEdge[];
  concerns: string[];
  uncertain: string[];
  techStack: Array<{ name: string; role: string; reason: string }>;
  stylingSystem?: string[];
  routes?: string[];
  sampleFiles?: Array<{ path: string; excerpt: string }>;
  repository?: {
    url: string;
    fullName: string;
    branch: string;
    commitSha: string;
    description: string;
    licenseName: string;
    licenseSpdx: string | null;
    licenseReuse: string;
    licenseState: string;
  };
};

export type LocalInput = {
  path: string;
  size: number;
  text?: string;
};

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  py: "Python",
  go: "Go",
  rs: "Rust",
  java: "Java",
  kt: "Kotlin",
  cs: "C#",
  rb: "Ruby",
  php: "PHP",
  swift: "Swift",
  c: "C",
  h: "C",
  cpp: "C++",
  css: "CSS",
  scss: "SCSS",
  html: "HTML",
  sql: "SQL",
  sh: "Shell",
  vue: "Vue",
  svelte: "Svelte",
  dart: "Dart",
};

const CONFIG_FILES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.js",
  "next.config.js",
  "next.config.mjs",
  "next.config.ts",
  "requirements.txt",
  "pyproject.toml",
  "pipfile",
  "poetry.lock",
  "dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "go.mod",
  "cargo.toml",
  "pom.xml",
  "build.gradle",
  "gemfile",
  "composer.json",
  ".env.example",
  "alembic.ini",
  "prisma/schema.prisma",
]);

const CODE_EXTENSIONS = new Set(Object.keys(LANGUAGE_BY_EXT));
const MAX_READ_BYTES = 80_000;

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\/+/, "");
}

function baseName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

function slug(value: string, fallback: string): string {
  const out = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return out || fallback;
}

function topSegment(path: string): string {
  const parts = path.split("/");
  return parts.length > 1 ? parts[0] : "";
}

export function isReadableManifest(path: string): boolean {
  const lower = path.toLowerCase();
  const name = baseName(lower);
  if (CONFIG_FILES.has(lower) || CONFIG_FILES.has(name)) return true;
  return (
    name === "package.json" ||
    name === "requirements.txt" ||
    name === "pyproject.toml" ||
    name === "go.mod" ||
    name === "cargo.toml" ||
    name === "composer.json" ||
    name === "gemfile" ||
    name === "dockerfile" ||
    name === "docker-compose.yml"
  );
}

function containsAny(haystack: string, needles: string[]): boolean {
  return needles.some((needle) => haystack.includes(needle));
}

export function analyzeLocalCodebase(
  name: string,
  files: LocalInput[],
): ImportAnalysis {
  const sourceName = name.trim() || "Imported project";
  const clean = files
    .map((file) => ({ ...file, path: normalizePath(file.path) }))
    .filter((file) => file.path && !file.path.startsWith(".git/"));
  const allText = clean
    .filter((file) => file.text)
    .map((file) => file.text ?? "")
    .join("\n")
    .toLowerCase();

  const languageCounts = new Map<string, number>();
  const configFiles: string[] = [];
  const frontendDirs = new Set<string>();
  const backendDirs = new Set<string>();
  const directorySet = new Set<string>();
  let totalBytes = 0;

  for (const file of clean) {
    totalBytes += file.size;
    const lower = file.path.toLowerCase();
    const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : "";
    if (CODE_EXTENSIONS.has(ext)) {
      const language = LANGUAGE_BY_EXT[ext];
      languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
    }
    if (isReadableManifest(file.path)) configFiles.push(file.path);
    const parts = file.path.split("/");
    for (let i = 0; i < Math.min(parts.length - 1, 2); i += 1) {
      directorySet.add(parts.slice(0, i + 1).join("/"));
    }
    if (/(^|\/)(frontend|client|web|app|webapp|ui|mobile|src\/components)(\/|$)/i.test(lower)) {
      const dir = topSegment(file.path) || "app";
      if (/(components|pages|views|public|styles)/.test(lower) || dir === "frontend" || dir === "client" || dir === "web") {
        frontendDirs.add(dir);
      }
    }
    if (/(^|\/)(backend|server|api|service|services|workers|functions|cmd|internal)(\/|$)/i.test(lower)) {
      backendDirs.add(topSegment(file.path) || "backend");
    }
  }

  const languages = Array.from(languageCounts.entries())
    .map(([lang, count]) => ({ name: lang, files: count }))
    .sort((a, b) => b.files - a.files);
  const primaryLanguages = new Set(languages.map((entry) => entry.name));

  const frameworks: string[] = [];
  const addFramework = (label: string) => {
    if (!frameworks.includes(label)) frameworks.push(label);
  };

  const hasFile = (pattern: RegExp) =>
    clean.some((file) => pattern.test(file.path));
  const hasText = (pattern: RegExp) => pattern.test(allText);

  if (hasFile(/(^|\/)next\.config\.(js|mjs|ts)$/i) || hasText(/"next"\s*:/)) addFramework("Next.js");
  if (hasText(/"react"\s*:/) || primaryLanguages.has("Vue") === false && hasFile(/\.tsx$/i)) addFramework("React");
  if (hasText(/"vue"\s*:/) || hasFile(/\.vue$/i)) addFramework("Vue");
  if (hasText(/"svelte"\s*:/) || hasFile(/\.svelte$/i)) addFramework("Svelte");
  if (hasText(/"express"\s*:/)) addFramework("Express");
  if (hasText(/"fastify"\s*:/)) addFramework("Fastify");
  if (hasText(/"@nestjs\//)) addFramework("NestJS");
  if (hasFile(/(^|\/)manage\.py$/i) || hasText(/\bdjango\b/)) addFramework("Django");
  if (hasText(/\bfastapi\b/)) addFramework("FastAPI");
  if (hasText(/\bflask\b/)) addFramework("Flask");
  if (hasFile(/(^|\/)go\.mod$/i)) addFramework("Go module");
  if (hasFile(/(^|\/)cargo\.toml$/i)) addFramework("Cargo");
  if (hasFile(/(^|\/)pubspec\.yaml$/i)) addFramework("Flutter / Dart");
  if (hasFile(/(^|\/)composer\.json$/i)) addFramework("PHP / Composer");
  if (hasFile(/(^|\/)gemfile$/i)) addFramework("Ruby / Bundler");

  const databases: string[] = [];
  const addDatabase = (label: string) => {
    if (!databases.includes(label)) databases.push(label);
  };
  const dependencyText = `${allText}\n${clean.map((file) => file.path).join("\n").toLowerCase()}`;
  if (/\bpostgres(ql)?\b|psycopg|pg\b/.test(dependencyText)) addDatabase("PostgreSQL");
  if (/\bmysql\b|mysql2|pymysql/.test(dependencyText)) addDatabase("MySQL");
  if (/\bsqlite\b/.test(dependencyText)) addDatabase("SQLite");
  if (/\bmongodb\b|mongoose|pymongo/.test(dependencyText)) addDatabase("MongoDB");
  if (/\bredis\b|ioredis/.test(dependencyText)) addDatabase("Redis");
  if (/\bsupabase\b/.test(dependencyText)) addDatabase("Supabase");
  if (/\bprisma\b/.test(dependencyText)) addDatabase("Prisma");
  if (hasFile(/schema\.prisma$/i)) addDatabase("Prisma");

  const apiStyles: string[] = [];
  if (hasFile(/(^|\/)app\/api\/.*route\.(ts|js)$/i) || hasFile(/(^|\/)pages\/api\//i)) apiStyles.push("Next.js route handlers");
  if (hasText(/@app\.(get|post|put|patch|delete)|apirouter|fastapi/)) apiStyles.push("FastAPI / Python HTTP routes");
  if (hasText(/router\.(get|post|put|patch|delete)|app\.(get|post|put|patch|delete)\(/)) apiStyles.push("Express-style routes");
  if (hasFile(/\.graphql$|graphql\/|schema\.graphql/i) || hasText(/graphql/)) apiStyles.push("GraphQL");
  if (apiStyles.length === 0 && backendDirs.size > 0) apiStyles.push("Backend module (API style not confirmed)");

  const hasFrontend = frontendDirs.size > 0 || primaryLanguages.has("TypeScript") || primaryLanguages.has("JavaScript") || primaryLanguages.has("Vue") || primaryLanguages.has("Svelte");
  const hasBackend = backendDirs.size > 0 || frameworks.some((fw) => ["Express", "NestJS", "FastAPI", "Django", "Flask", "Go module"].includes(fw));
  const hasDocker = hasFile(/(^|\/)(dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/i);
  const hasAuth = hasText(/\b(auth|jwt|passport|oauth|session|bcrypt|clerk|nextauth|supabase\.auth)\b/) ||
    hasFile(/(^|\/)(auth|authentication|login|middleware)\b/i);
  const hasAi = hasText(/\b(openai|anthropic|langchain|llm|embedding|vector|transformers|torch|tensorflow)\b/);
  const hasTests = hasFile(/(^|\/)(tests?|__tests__|spec)\//i) || hasFile(/\.(test|spec)\.(ts|tsx|js|jsx|py)$/i);

  const components: ImportComponent[] = [];
  const addComponent = (component: ImportComponent) => {
    if (!components.some((entry) => entry.id === component.id)) components.push(component);
  };

  if (hasFrontend) {
    const dir = Array.from(frontendDirs)[0];
    addComponent({
      id: "frontend",
      name: dir && dir !== "src" ? `Frontend (${dir})` : "Frontend application",
      type: "frontend",
      description: "Client-facing application shell and views detected from the project layout.",
      evidence: [
        `${languages.find((entry) => ["TypeScript", "JavaScript", "Vue", "Svelte", "Dart"].includes(entry.name))?.name ?? "UI"} source files`,
        ...(frontendDirs.size > 0 ? [`Directory: ${Array.from(frontendDirs).slice(0, 3).join(", ")}`] : []),
      ],
      level: frontendDirs.size > 0 ? "confirmed" : "inferred",
    });
  }
  if (apiStyles.length > 0 && !apiStyles[0].startsWith("Backend module")) {
    addComponent({
      id: "api",
      name: apiStyles[0],
      type: "api",
      description: "HTTP/API surface detected from route files and framework configuration.",
      evidence: apiStyles,
      level: "confirmed",
    });
  }
  if (hasBackend) {
    const dir = Array.from(backendDirs)[0];
    addComponent({
      id: "backend",
      name: dir && dir !== "src" ? `Backend service (${dir})` : "Backend service",
      type: "backend",
      description: "Server-side modules and domain logic detected from the project layout.",
      evidence: [
        ...(backendDirs.size > 0 ? [`Directory: ${Array.from(backendDirs).slice(0, 3).join(", ")}`] : []),
        ...(frameworks.length > 0 ? [`Framework hints: ${frameworks.slice(0, 4).join(", ")}`] : []),
      ],
      level: backendDirs.size > 0 ? "confirmed" : "inferred",
    });
  }
  for (const [index, database] of databases.entries()) {
    addComponent({
      id: index === 0 ? "database" : `database-${slug(database, "store")}`,
      name: database,
      type: "database",
      description: `Data store detected from dependencies and configuration files.`,
      evidence: [`Mentioned in project manifests or schema files`],
      level: hasFile(/schema\.prisma$|migrations?\//i) ? "confirmed" : "inferred",
    });
  }
  if (hasAuth) {
    addComponent({
      id: "auth",
      name: "Authentication & access",
      type: "auth",
      description: "Identity and access handling inferred from code and configuration references.",
      evidence: ["Auth-related keywords or files detected"],
      level: "inferred",
    });
  }
  if (hasDocker) {
    addComponent({
      id: "infra",
      name: "Container & deployment config",
      type: "infra",
      description: "Container or orchestration configuration files detected in the repository.",
      evidence: clean
        .filter((file) => /(dockerfile|compose\.ya?ml|docker-compose\.ya?ml)$/i.test(file.path))
        .map((file) => file.path)
        .slice(0, 4),
      level: "confirmed",
    });
  }
  if (hasAi) {
    addComponent({
      id: "ai",
      name: "AI / ML integration",
      type: "ai",
      description: "Model, embedding, or LLM libraries detected in dependencies.",
      evidence: ["AI/ML library references in manifests"],
      level: "inferred",
    });
  }

  const nodeIds = new Set(components.map((component) => component.id));
  const edges: ImportEdge[] = [];
  const addEdge = (from: string, to: string, label: string, level: EvidenceLevel) => {
    if (from === to || !nodeIds.has(from) || !nodeIds.has(to)) return;
    if (edges.some((edge) => edge.from === from && edge.to === to)) return;
    edges.push({ from, to, label, level });
  };
  if (nodeIds.has("frontend") && nodeIds.has("api")) addEdge("frontend", "api", "calls", "inferred");
  else if (nodeIds.has("frontend") && nodeIds.has("backend")) addEdge("frontend", "backend", "calls", "inferred");
  if (nodeIds.has("api") && nodeIds.has("backend")) addEdge("api", "backend", "routes to", "inferred");
  const primaryDb = components.find((component) => component.type === "database");
  if (primaryDb) {
    if (nodeIds.has("backend")) addEdge("backend", primaryDb.id, "reads/writes", "inferred");
    else if (nodeIds.has("api")) addEdge("api", primaryDb.id, "reads/writes", "inferred");
  }
  if (nodeIds.has("auth")) {
    if (nodeIds.has("api")) addEdge("api", "auth", "verifies identity", "inferred");
    else if (nodeIds.has("backend")) addEdge("backend", "auth", "verifies identity", "inferred");
  }
  if (nodeIds.has("backend") && nodeIds.has("infra")) addEdge("backend", "infra", "deployed on", "uncertain");
  if (nodeIds.has("ai")) {
    if (nodeIds.has("backend")) addEdge("backend", "ai", "invokes", "inferred");
    else if (nodeIds.has("api")) addEdge("api", "ai", "invokes", "inferred");
  }

  const concerns: string[] = [];
  if (configFiles.length === 0) concerns.push("No dependency manifest or configuration file was found.");
  if (hasAuth && !hasTests) concerns.push("Authentication code is present, but no test files were detected.");
  if (hasDocker && !hasBackend && !hasFrontend) concerns.push("Deployment configuration exists without clear application source folders.");
  if (languages.length > 3) concerns.push(`The project uses ${languages.length} languages. Check that every language belongs to this system.`);
  if (configFiles.some((path) => /\.lock$/i.test(path)) && configFiles.length < 3) {
    concerns.push("Lockfiles were found without a matching package manifest.");
  }

  const uncertain: string[] = [];
  if (apiStyles.length === 0 || apiStyles[0].startsWith("Backend module")) {
    uncertain.push("API contract style is not confirmed from the available files.");
  }
  if (databases.length === 0) uncertain.push("No database technology was detected. Add one if the system stores data.");
  if (frameworks.length === 0) uncertain.push("No framework was detected. Confirm the runtime stack after import.");
  if (!hasAuth) uncertain.push("No authentication structure was detected. Confirm whether access control is required.");

  const techStack: Array<{ name: string; role: string; reason: string }> = [];
  for (const framework of frameworks.slice(0, 8)) {
    techStack.push({
      name: framework,
      role: "Framework",
      reason: "Detected from dependency manifests or configuration files.",
    });
  }
  for (const database of databases.slice(0, 6)) {
    techStack.push({
      name: database,
      role: "Data store",
      reason: "Detected from dependency references or schema files.",
    });
  }
  for (const language of languages.slice(0, 5)) {
    techStack.push({
      name: language.name,
      role: "Language",
      reason: `${language.files} source file${language.files === 1 ? "" : "s"} detected.`,
    });
  }

  const sourceRoot = topSegment(clean[0]?.path ?? "");
  const description = `Imported from ${sourceName}${sourceRoot ? ` (${sourceRoot})` : ""}: ${clean.length} files, ${languages.length} languages${frameworks.length ? `, ${frameworks.slice(0, 3).join(", ")}` : ""}.`;

  const stylingSystem: string[] = [];
  if (frameworks.some((f) => /tailwind/i.test(f))) stylingSystem.push("Tailwind CSS");
  if (clean.some((f) => /\.module\.css$/i.test(f.path))) stylingSystem.push("CSS Modules");
  if (clean.some((f) => /\.scss$/i.test(f.path))) stylingSystem.push("SCSS");
  if (clean.some((f) => /\.css$/i.test(f.path)) && stylingSystem.length === 0) {
    stylingSystem.push("CSS");
  }

  const routes = clean
    .map((f) => f.path)
    .filter((p) => /(^|\/)(pages|app|routes)\/.+\.(tsx|ts|jsx|js)$/i.test(p))
    .slice(0, 20);

  const sampleFiles: Array<{ path: string; excerpt: string }> = [];
  let sampleBytes = 0;
  for (const item of clean) {
    if (!item.text) continue;
    if (sampleFiles.length >= 12 || sampleBytes >= 20_000) break;
    const isImportant =
      /package\.json$|pyproject\.toml$|requirements\.txt$|next\.config\.|vite\.config\.|layout\.tsx$|page\.tsx$|app\.(tsx|jsx|js|py)$|index\.(tsx|jsx|js)$/i.test(
        item.path,
      );
    if (!isImportant) continue;
    const excerpt = item.text.slice(0, 2000);
    sampleFiles.push({ path: item.path, excerpt });
    sampleBytes += excerpt.length;
  }

  return {
    source: "local",
    name: sourceName,
    fileCount: clean.length,
    totalBytes,
    languages,
    frameworks,
    configFiles: configFiles.slice(0, 24),
    frontendDirs: Array.from(frontendDirs),
    backendDirs: Array.from(backendDirs),
    databases,
    apiStyles,
    components,
    edges,
    concerns,
    uncertain,
    techStack,
    stylingSystem,
    routes,
    sampleFiles,
  };
}

export function proposalFromRepoAnalysis(
  analysis: RepoAnalysis,
  selectedComponentIds?: string[],
): ImportAnalysis {
  const repo = analysis.repository;
  const frameworkHints = analysis.frameworkHints.slice(0, 10);
  const components: ImportComponent[] = [];
  const addComponent = (component: ImportComponent) => {
    if (!components.some((entry) => entry.id === component.id)) components.push(component);
  };

  if (frameworkHints.length > 0) {
    addComponent({
      id: "repo-dependencies",
      name: `Framework layer (${frameworkHints.slice(0, 2).join(", ")})`,
      type: "frontend",
      description: "Framework and runtime hints detected by the repository analyzer.",
      evidence: frameworkHints.slice(0, 6),
      level: "confirmed",
    });
  }
  const clusters = [...analysis.clusters]
    .sort((a, b) => b.fileCount - a.fileCount)
    .slice(0, 12);
  for (const cluster of clusters) {
    const lower = `${cluster.name} ${cluster.path} ${cluster.kind}`.toLowerCase();
    let type: NodeType = "backend";
    if (/(web|front|client|ui|component|page|view|app)/.test(lower)) type = "frontend";
    else if (/(api|route|controller|endpoint|handler|server)/.test(lower)) type = "api";
    else if (/(auth|login|security|middleware|permission)/.test(lower)) type = "auth";
    else if (/(db|database|model|schema|migration|entity|store|repository)/.test(lower)) type = "database";
    else if (/(infra|deploy|docker|ci|config|script)/.test(lower)) type = "infra";
    else if (/(ai|ml|model|embedding|vector|llm)/.test(lower)) type = "ai";
    addComponent({
      id: `repo-${slug(cluster.name, cluster.id)}`,
      name: cluster.name,
      type,
      description: cluster.description || `${cluster.fileCount} files in ${cluster.path}`,
      evidence: [`${cluster.path} · ${cluster.fileCount} files · ${cluster.languages.join(", ")}`],
      level: "confirmed",
    });
  }
  if (components.length === 0) {
    addComponent({
      id: "repo-root",
      name: repo.name,
      type: "backend",
      description: "Repository root detected by the analyzer.",
      evidence: [`${analysis.stats.filesAnalyzed} analyzed files`],
      level: "confirmed",
    });
  }
  for (const finding of analysis.security.slice(0, 4)) {
    if (finding.category === "sensitive-file") {
      addComponent({
        id: "repo-safety",
        name: "Configuration & secrets review",
        type: "auth",
        description: "Sensitive configuration files were detected. Review them before reuse.",
        evidence: [finding.title],
        level: "inferred",
      });
      break;
    }
  }
  const nodeIds = new Set(components.map((component) => component.id));
  const edges: ImportEdge[] = [];
  const addEdge = (from: string, to: string, label: string, level: EvidenceLevel) => {
    if (from === to || !nodeIds.has(from) || !nodeIds.has(to)) return;
    if (edges.some((edge) => edge.from === from && edge.to === to)) return;
    edges.push({ from, to, label, level });
  };
  const firstOf = (type: NodeType) => components.find((component) => component.type === type)?.id;
  const front = firstOf("frontend");
  const api = firstOf("api");
  const back = components.find((component) => component.type === "backend" && component.id !== front)?.id;
  const db = firstOf("database");
  const auth = firstOf("auth");
  if (front && api) addEdge(front, api, "calls", "inferred");
  else if (front && back) addEdge(front, back, "calls", "inferred");
  if (api && back) addEdge(api, back, "routes to", "inferred");
  if (db && (back || api)) addEdge(back ?? api!, db, "reads/writes", "inferred");
  if (auth && (api || back)) addEdge(api ?? back!, auth, "verifies identity", "inferred");

  const filtered = selectedComponentIds
    ? new Set(selectedComponentIds)
    : null;
  const finalComponents = filtered
    ? components.filter((component) => filtered.has(component.id))
    : components;
  const finalIds = new Set(finalComponents.map((component) => component.id));

  const concerns: string[] = [];
  for (const finding of analysis.security.slice(0, 6)) {
    concerns.push(`${finding.severity.toUpperCase()} · ${finding.title}`);
  }
  if (frameworkHints.length === 0) concerns.push("No framework hint was detected by the repository analyzer.");
  if (analysis.license.state === "none-detected") concerns.push("No license was detected. Ask the owner before you reuse this code.");
  if (analysis.license.state === "review-required" || analysis.license.state === "additional-obligations") {
    concerns.push(`License ${analysis.license.name}: ${analysis.license.reuse}`);
  }
  if (analysis.stats.truncated) concerns.push("The repository is large and the analyzer read a bounded part of it.");

  const uncertain: string[] = [
    `Relationships between components are inferred. The analyzer found ${analysis.stats.edgeCount} file-level edges.`,
  ];
  if (analysis.limits.length > 0) uncertain.push(...analysis.limits.slice(0, 3));
  if (analysis.nodes.length === 0) uncertain.push("No symbols were extracted. Component boundaries need confirmation.");

  const techStack: Array<{ name: string; role: string; reason: string }> = [
    ...frameworkHints.map((name) => ({
      name,
      role: "Framework",
      reason: "Detected by the repository analyzer.",
    })),
    ...analysis.languages.slice(0, 5).map((entry) => ({
      name: entry.name,
      role: "Language",
      reason: `${entry.percent}% of analyzed code.`,
    })),
  ];

  const configFiles = [
    ...analysis.manifests.map((manifest) => manifest.path),
    ...(analysis.license.file ? [analysis.license.file] : []),
    ...analysis.envVars.slice(0, 6).map((env) => `.env (${env.name})`),
  ];

  return {
    source: "repository",
    name: repo.name,
    fileCount: analysis.stats.filesInRepo,
    totalBytes: 0,
    languages: analysis.languages.map((entry) => ({
      name: entry.name,
      files: analysis.files.filter((file) => file.language === entry.name).length,
      percent: entry.percent,
    })),
    frameworks: frameworkHints,
    configFiles: configFiles.slice(0, 24),
    frontendDirs: analysis.files
      .filter((file) => /(^|\/)(components|pages|views|web|frontend|client)\//i.test(file.path))
      .map((file) => topSegment(file.path))
      .filter((value, index, list) => value && list.indexOf(value) === index)
      .slice(0, 6),
    backendDirs: analysis.files
      .filter((file) => /(^|\/)(api|server|backend|services|routes|controllers)\//i.test(file.path))
      .map((file) => topSegment(file.path))
      .filter((value, index, list) => value && list.indexOf(value) === index)
      .slice(0, 6),
    databases: [],
    apiStyles: analysis.files.some((file) => file.isRoute) ? ["Repository route files detected"] : [],
    components: finalComponents,
    edges: edges.filter((edge) => finalIds.has(edge.from) && finalIds.has(edge.to)),
    concerns,
    uncertain,
    techStack,
    repository: {
      url: repo.url,
      fullName: repo.fullName,
      branch: analysis.branch,
      commitSha: analysis.commitSha,
      description: repo.description ?? "",
      licenseName: analysis.license.name,
      licenseSpdx: analysis.license.spdx,
      licenseReuse: analysis.license.reuse,
      licenseState: analysis.license.state,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Create a real project from an import analysis                       */
/* ------------------------------------------------------------------ */

const LAYOUT: Record<NodeType, { col: number; row: number }> = {
  frontend: { col: 0, row: 1 },
  api: { col: 1, row: 1 },
  backend: { col: 2, row: 1 },
  auth: { col: 2, row: 0 },
  database: { col: 3, row: 1 },
  infra: { col: 3, row: 0 },
  external: { col: 3, row: 2 },
  ai: { col: 2, row: 2 },
};

export function buildImportNodesAndEdges(analysis: ImportAnalysis): {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
} {
  const rowOffset = new Map<string, number>();
  const nodes: CanvasNode[] = analysis.components.map((component) => {
    const cell = LAYOUT[component.type];
    const offset = rowOffset.get(component.type) ?? 0;
    rowOffset.set(component.type, offset + 1);
    return {
      id: component.id,
      kind: "node",
      type: component.type,
      name: component.name,
      description: `${component.description}${component.evidence.length ? ` (${component.evidence[0]})` : ""}`.slice(0, 300),
      x: 120 + cell.col * 280,
      y: 100 + (cell.row + offset * 0.85) * 180,
      properties: [
        { key: "Evidence", value: component.level },
        { key: "Source", value: analysis.source === "local" ? analysis.name : analysis.repository?.fullName ?? analysis.name },
      ],
      config: component.evidence.slice(0, 4).map((line, index) => ({ key: `Evidence ${index + 1}`, value: line })),
    } satisfies CanvasNode;
  });
  const ids = new Set(nodes.map((node) => node.id));
  const edges: CanvasEdge[] = analysis.edges
    .filter((edge) => ids.has(edge.from) && ids.has(edge.to))
    .map((edge, index) => ({
      id: `edge-${edge.from}-${edge.to}-${index + 1}`,
      from: edge.from,
      to: edge.to,
      label: edge.label,
    }));
  return { nodes, edges };
}

function endpointsFromAnalysis(analysis: ImportAnalysis): EndpointSpec[] {
  if (analysis.apiStyles.length === 0) return [];
  const endpoint: EndpointSpec = {
    method: "GET",
    path: "/api",
    summary: `API surface detected: ${analysis.apiStyles.join(", ")}. Confirm exact routes in the graph.`,
  };
  return [endpoint];
}

export function proposalFromImport(
  analysis: ImportAnalysis,
  overrides: { name?: string } = {},
): PlanningProposal {
  const name = (overrides.name ?? analysis.name).trim() || "Imported project";
  const sourceLabel =
    analysis.source === "repository" && analysis.repository
      ? analysis.repository.fullName
      : "local codebase";
  const description =
    analysis.source === "repository" && analysis.repository
      ? `Imported from ${analysis.repository.fullName}${analysis.repository.branch ? ` @ ${analysis.repository.branch}` : ""}. ${analysis.repository.description}`.trim().slice(0, 600)
      : `Imported from local codebase. ${analysis.fileCount} files analyzed.`;

  const { nodes, edges } = buildImportNodesAndEdges(analysis);
  const endpoints = endpointsFromAnalysis(analysis);

  const workspaces: WorkspaceDefinition[] = [];
  const addWorkspace = (
    id: string,
    workspaceName: string,
    type: WorkspaceType,
    workspaceDescription: string,
    components: ImportAnalysis["components"],
    facts: Array<{ key: string; value: string }>,
    sections: WorkspaceDefinition["initialData"]["sections"] = [],
  ) => {
    if (workspaces.some((workspace) => workspace.id === id)) return;
    workspaces.push({
      id,
      name: workspaceName,
      type,
      description: workspaceDescription.slice(0, 600),
      initialData: { facts: facts.slice(0, 12), sections, services: [], tasks: [] },
      requiredComponents: components.map((component) => component.name).slice(0, 24),
      dependencies: [],
      relationships: [],
      configuration: [],
    });
  };

  addWorkspace(
    "architecture",
    "Architecture",
    "architecture",
    `Detected architecture for ${sourceLabel}. Confirmed components come from source files; inferred relationships are marked for review.`,
    analysis.components,
    [
      { key: "Source", value: sourceLabel },
      { key: "Files", value: String(analysis.fileCount) },
      { key: "Languages", value: analysis.languages.map((entry) => entry.name).join(", ") || "none detected" },
      { key: "Frameworks", value: analysis.frameworks.join(", ") || "none detected" },
      ...(analysis.stylingSystem?.length ? [{ key: "Styling", value: analysis.stylingSystem.join(", ") }] : []),
      ...(analysis.routes?.length ? [{ key: "Routes", value: `${analysis.routes.length} detected` }] : []),
    ],
    [
      {
        id: "import-summary",
        title: "Import analysis",
        body: [
          `Confirmed components: ${analysis.components.filter((component) => component.level === "confirmed").length}. Inferred: ${analysis.components.filter((component) => component.level === "inferred").length}.`,
          ...(analysis.routes?.length ? [`Routes: ${analysis.routes.slice(0, 10).join(", ")}`] : []),
          ...(analysis.sampleFiles?.length ? [`Key files captured: ${analysis.sampleFiles.map((f) => f.path).join(", ")}`] : []),
          ...(analysis.concerns.length ? [`Concerns: ${analysis.concerns.join(" ")}`] : []),
          ...(analysis.uncertain.length ? [`Needs confirmation: ${analysis.uncertain.join(" ")}`] : []),
        ].join("\n"),
        items: [],
      },
    ],
  );

  const typeBuckets: Array<{ type: NodeType; workspaceId: string; label: string; workspaceType: WorkspaceType; description: string }> = [
    { type: "frontend", workspaceId: "frontend", label: "Frontend", workspaceType: "frontend", description: "Detected client-side components and views." },
    { type: "api", workspaceId: "apis", label: "APIs", workspaceType: "apis", description: "Detected API routes and contracts." },
    { type: "database", workspaceId: "database", label: "Database", workspaceType: "database", description: "Detected data stores and persistence." },
    { type: "auth", workspaceId: "auth", label: "Authentication", workspaceType: "auth", description: "Detected identity and access components." },
    { type: "infra", workspaceId: "infrastructure", label: "Infrastructure", workspaceType: "infrastructure", description: "Detected deployment and runtime configuration." },
  ];
  for (const bucket of typeBuckets) {
    const match = analysis.components.filter((component) => component.type === bucket.type);
    if (match.length === 0) continue;
    addWorkspace(
      bucket.workspaceId,
      bucket.label,
      bucket.workspaceType,
      bucket.description,
      match,
      match.map((component) => ({ key: component.name, value: component.description })),
      bucket.type === "api" && endpoints.length > 0
        ? [{ id: "endpoints", title: "Detected endpoints", body: "", items: endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path} — ${endpoint.summary}`) }]
        : [],
    );
  }
  addWorkspace(
    "security",
    "Security & review",
    "security",
    "Security, license, and confirmation items found during import analysis.",
    analysis.components.filter((component) => component.type === "auth"),
    [
      ...analysis.concerns.map((concern, index) => ({ key: `Concern ${index + 1}`, value: concern })),
      ...analysis.uncertain.map((item, index) => ({ key: `Confirm ${index + 1}`, value: item })),
    ].slice(0, 12),
  );

  return {
    id: `import-${analysis.source}-${Date.now().toString(36)}`,
    name,
    description,
    category: analysis.source === "repository" ? "Open-source import" : "Codebase import",
    understanding: {
      summary: description,
      coreFunctionality: analysis.components.map((component) => component.name),
      functional: analysis.techStack.map((tech) => `${tech.name} (${tech.role}): ${tech.reason}`),
      nonFunctional: analysis.uncertain,
      technologies: analysis.techStack.map((tech) => tech.name),
      data: analysis.components.filter((component) => component.type === "database").map((component) => component.name),
      integrations: [],
      security: analysis.concerns.filter((concern) => /license|security|risk/i.test(concern)),
      infrastructure: analysis.components.filter((component) => component.type === "infra").map((component) => component.name),
      scalability: [],
      followUps: analysis.uncertain.slice(0, 4),
    },
    workspaces,
    architecture: {
      summary: `Initial graph drafted from ${sourceLabel}. Confirm inferred relationships in the review step.`,
      nodes,
      edges,
      tables: [],
      endpoints,
    },
    dependencies: [],
    technologies: analysis.techStack.map((tech) => ({ name: tech.name, role: tech.role, reason: tech.reason })),
    engine: {
      mode: "local",
      label: analysis.source === "repository" ? "Repository analyzer" : "Local codebase analyzer",
      note:
        analysis.source === "repository"
          ? "Built from the repository analyzer snapshot. No language model was called."
          : "Built from file names and small manifests in this browser. No language model was called.",
    },
    research: {
      status: "unavailable",
      summary: "Import analysis does not use live web research.",
      queries: [],
      references: [],
      checkedAt: new Date().toISOString(),
    },
    createdAt: new Date().toISOString(),
    lastChange: `Draft built from ${sourceLabel}.`,
  };
}

/* ------------------------------------------------------------------ */
/* Minimal ZIP reader (browser DecompressionStream, no dependency)     */
/* Reads the central directory; never executes archive content.        */
/* ------------------------------------------------------------------ */

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZipFile(file: File): Promise<LocalInput[]> {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();

  let eocd = -1;
  const start = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= start; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This file is not a valid ZIP archive.");
  const total = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries: LocalInput[] = [];

  for (let index = 0; index < total; index += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    if (name.startsWith("__MACOSX/") || name.startsWith(".git/")) continue;
    if (entries.length >= 4000) break;
    const entry: LocalInput = { path: name, size: uncompressedSize };
    if (isReadableManifest(name) && uncompressedSize <= MAX_READ_BYTES && localOffset + 30 <= bytes.length) {
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const data = bytes.subarray(dataStart, dataStart + compressedSize);
      try {
        const raw = method === 0 ? data : method === 8 ? await inflateRaw(data) : null;
        if (raw) entry.text = decoder.decode(raw.subarray(0, MAX_READ_BYTES));
      } catch {
        /* A manifest that cannot be read does not stop the import. */
      }
    }
    entries.push(entry);
  }
  return entries;
}

export async function readLocalFiles(fileList: FileList | File[]): Promise<LocalInput[]> {
  const files = Array.from(fileList);
  const out: LocalInput[] = [];
  for (const file of files) {
    const relative =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (/\.zip$/i.test(file.name) && files.length === 1) {
      const entries = await readZipFile(file);
      const root = entries[0]?.path.split("/")[0];
      const singleRoot =
        root && entries.every((entry) => entry.path.startsWith(`${root}/`));
      for (const entry of entries) {
        out.push({
          ...entry,
          path: singleRoot ? entry.path.slice(root.length + 1) : entry.path,
        });
      }
      continue;
    }
    if (file.size > MAX_READ_BYTES * 8) {
      out.push({ path: relative, size: file.size });
      continue;
    }
    const entry: LocalInput = { path: relative, size: file.size };
    if (isReadableManifest(relative)) {
      try {
        entry.text = await file.slice(0, MAX_READ_BYTES).text();
      } catch {
        /* Ignore unreadable manifest. */
      }
    }
    out.push(entry);
  }
  return out;
}

export function guessProjectNameFromFiles(files: LocalInput[]): string {
  const first = files[0]?.path ?? "";
  const root = topSegment(first);
  if (!root || /^(src|app|packages|lib|backend|frontend)$/i.test(root)) return "";
  return root
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .slice(0, 48);
}
