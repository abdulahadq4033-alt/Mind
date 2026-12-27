import type { ManifestInfo } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Manifest parsing and cluster classification                         */
/* ------------------------------------------------------------------ */

export type DeclaredDependency = {
  name: string;
  version?: string;
  ecosystem: "npm" | "pypi" | "go" | "cargo" | "other";
  dependencyType: "runtime" | "dev" | "peer" | "unknown";
};

export type NpmScript = { path: string; name: string; command: string };

export type ManifestParseResult = {
  declared: Map<string, DeclaredDependency>;
  manifests: ManifestInfo[];
  npmScripts: NpmScript[];
  goModule: string | null;
};

export function manifestKey(ecosystem: string, name: string): string {
  return `${ecosystem}:${name.toLowerCase()}`;
}

function addDep(
  map: Map<string, DeclaredDependency>,
  dep: DeclaredDependency,
) {
  const key = manifestKey(dep.ecosystem, dep.name);
  const existing = map.get(key);
  if (!existing) {
    map.set(key, dep);
    return;
  }
  /* Runtime wins over dev/peer/unknown. */
  if (existing.dependencyType !== "runtime" && dep.dependencyType === "runtime") {
    map.set(key, dep);
  } else if (!existing.version && dep.version) {
    map.set(key, { ...existing, version: dep.version });
  }
}

function parsePackageJson(
  path: string,
  text: string,
  declared: Map<string, DeclaredDependency>,
  npmScripts: NpmScript[],
): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name : undefined;
  const sections: Array<
    [string, DeclaredDependency["dependencyType"]]
  > = [
    ["dependencies", "runtime"],
    ["peerDependencies", "peer"],
    ["optionalDependencies", "runtime"],
    ["devDependencies", "dev"],
  ];
  for (const [field, type] of sections) {
    const value = record[field];
    if (!value || typeof value !== "object") continue;
    for (const [depName, version] of Object.entries(value as Record<string, unknown>)) {
      if (typeof depName !== "string" || !depName) continue;
      addDep(declared, {
        name: depName,
        version: typeof version === "string" ? version.slice(0, 40) : undefined,
        ecosystem: "npm",
        dependencyType: type,
      });
    }
  }
  if (record.scripts && typeof record.scripts === "object") {
    for (const [scriptName, command] of Object.entries(
      record.scripts as Record<string, unknown>,
    )) {
      if (typeof command === "string") {
        npmScripts.push({ path, name: scriptName, command: command.slice(0, 400) });
      }
    }
  }
  return name ?? null;
}

function parseRequirements(
  path: string,
  text: string,
  declared: Map<string, DeclaredDependency>,
): number {
  let count = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line || line.startsWith("-")) continue;
    const match = /^([A-Za-z0-9_.-]+)(\[[^\]]*\])?\s*(.*)$/.exec(line);
    if (!match) continue;
    const name = match[1];
    const version = (match[3] ?? "").replace(/[;\s].*$/, "").trim().slice(0, 30);
    addDep(declared, {
      name,
      version: version || undefined,
      ecosystem: "pypi",
      dependencyType: "runtime",
    });
    count += 1;
  }
  return count;
}

function parsePyproject(
  path: string,
  text: string,
  declared: Map<string, DeclaredDependency>,
): { name?: string; count: number } {
  let name: string | undefined;
  const projectName = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(text);
  if (projectName) name = projectName[1];
  let count = 0;
  /* [project] dependencies = [ ... ] */
  const depsBlock = /dependencies\s*=\s*\[([\s\S]*?)\]/.exec(text);
  const rawLists: string[] = [];
  if (depsBlock) rawLists.push(depsBlock[1]);
  const poetryDeps = /\[tool\.poetry\.dependencies\]([\s\S]*?)(?:\n\[|$)/.exec(text);
  if (poetryDeps) {
    for (const line of poetryDeps[1].split("\n")) {
      const dep = /^\s*([A-Za-z0-9_.-]+)\s*=\s*["'^~>=<]*([^"']*)["']?/.exec(line);
      if (dep && dep[1].toLowerCase() !== "python") {
        addDep(declared, {
          name: dep[1],
          version: dep[2]?.trim() || undefined,
          ecosystem: "pypi",
          dependencyType: "runtime",
        });
        count += 1;
      }
    }
  }
  const devBlock = /(?:dev-|optional-)dependencies\s*=\s*\[([\s\S]*?)\]/.exec(text);
  if (devBlock) rawLists.push(devBlock[1]);
  for (const raw of rawLists) {
    const matches = raw.match(/["']([^"']+)["']/g) ?? [];
    for (const quoted of matches) {
      const spec = quoted.slice(1, -1).trim();
      const dep = /^([A-Za-z0-9_.-]+)(\[[^\]]*\])?\s*([<>=!~^].*)?$/.exec(spec);
      if (!dep) continue;
      addDep(declared, {
        name: dep[1],
        version: dep[3]?.trim().slice(0, 30),
        ecosystem: "pypi",
        dependencyType: raw === devBlock?.[1] ? "dev" : "runtime",
      });
      count += 1;
    }
  }
  void path;
  return { name, count };
}

function parsePipfile(
  text: string,
  declared: Map<string, DeclaredDependency>,
): number {
  let count = 0;
  let section = "";
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[([^\]]+)\]/.exec(line);
    if (header) {
      section = header[1];
      continue;
    }
    if (section !== "packages" && section !== "dev-packages") continue;
    const dep = /^["']?([A-Za-z0-9_.-]+)["']?\s*=\s*["']?([^"'\n]*)/.exec(line);
    if (dep) {
      addDep(declared, {
        name: dep[1],
        version: dep[2]?.replace(/^[~^=<>]+/, "").trim() || undefined,
        ecosystem: "pypi",
        dependencyType: section === "dev-packages" ? "dev" : "runtime",
      });
      count += 1;
    }
  }
  return count;
}

function parseGoMod(
  text: string,
  declared: Map<string, DeclaredDependency>,
): { moduleName: string | null; count: number } {
  const moduleName = /^\s*module\s+(\S+)/m.exec(text)?.[1] ?? null;
  let count = 0;
  const lines = text.split("\n");
  let inRequire = false;
  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (/^require\s*\($/.test(line)) {
      inRequire = true;
      continue;
    }
    if (inRequire && line === ")") {
      inRequire = false;
      continue;
    }
    const single = /^require\s+(\S+)\s+(\S+)/.exec(line);
    const block = inRequire ? /^(\S+)\s+(v\S+)/.exec(line) : null;
    const dep = single ?? block;
    if (dep) {
      addDep(declared, {
        name: dep[1],
        version: dep[2],
        ecosystem: "go",
        dependencyType: "runtime",
      });
      count += 1;
    }
  }
  return { moduleName, count };
}

function parseCargo(
  text: string,
  declared: Map<string, DeclaredDependency>,
): { name?: string; count: number } {
  const name = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(text)?.[1];
  let count = 0;
  let section = "";
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[([^\]]+)\]/.exec(line);
    if (header) {
      section = header[1];
      continue;
    }
    if (!/dependencies/.test(section)) continue;
    const dep = /^([A-Za-z0-9_-]+)\s*=\s*(?:\{[^}]*version\s*=\s*["']([^"']+)["']|["']([^"']+)["'])/.exec(line);
    if (dep && dep[1] !== "crate") {
      addDep(declared, {
        name: dep[1],
        version: dep[2] ?? dep[3],
        ecosystem: "cargo",
        dependencyType: section.includes("dev-") ? "dev" : "runtime",
      });
      count += 1;
    }
  }
  return { name, count };
}

export function parseManifests(
  texts: Map<string, string>,
): ManifestParseResult {
  const declared = new Map<string, DeclaredDependency>();
  const manifests: ManifestInfo[] = [];
  const npmScripts: NpmScript[] = [];
  let goModule: string | null = null;

  const packagePaths = [...texts.keys()]
    .filter((path) => path.endsWith("package.json"))
    .sort((a, b) => a.split("/").length - b.split("/").length)
    .slice(0, 8);
  for (const path of packagePaths) {
    const text = texts.get(path) ?? "";
    if (text.length > 120_000) continue;
    const before = declared.size;
    const name = parsePackageJson(path, text, declared, npmScripts);
    manifests.push({
      path,
      ecosystem: "npm",
      name: name ?? undefined,
      dependencyCount: declared.size - before,
    });
  }

  for (const path of texts.keys()) {
    const base = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
    if (path.split("/").length > 3) continue;
    const text = texts.get(path) ?? "";
    if (base === "requirements.txt" || base === "requirements-dev.txt") {
      const before = declared.size;
      parseRequirements(path, text, declared);
      manifests.push({ path, ecosystem: "pypi", dependencyCount: declared.size - before });
    } else if (base === "pyproject.toml") {
      const before = declared.size;
      const result = parsePyproject(path, text, declared);
      manifests.push({
        path,
        ecosystem: "pypi",
        name: result.name,
        dependencyCount: declared.size - before,
      });
    } else if (base === "pipfile") {
      const before = declared.size;
      parsePipfile(text, declared);
      manifests.push({ path, ecosystem: "pypi", dependencyCount: declared.size - before });
    } else if (base === "go.mod") {
      const before = declared.size;
      const result = parseGoMod(text, declared);
      goModule = result.moduleName;
      manifests.push({
        path,
        ecosystem: "go",
        name: result.moduleName ?? undefined,
        dependencyCount: declared.size - before,
      });
    } else if (base === "cargo.toml") {
      const before = declared.size;
      const result = parseCargo(text, declared);
      manifests.push({
        path,
        ecosystem: "cargo",
        name: result.name,
        dependencyCount: declared.size - before,
      });
    }
  }

  return { declared, manifests, npmScripts, goModule };
}

/* ---------- Cluster classification from real directory signals ---------- */

const CLUSTER_RULES: Array<{ re: RegExp; kind: string }> = [
  { re: /^(tests?|specs?|__tests__|e2e|testing)$/i, kind: "Tests" },
  { re: /^(docs?|documentation|site|website|examples?|samples?|demos?|tutorials?)$/i, kind: "Docs & examples" },
  { re: /^(\.github|infra|infrastructure|deploy|deployment|docker|k8s|kubernetes|terraform|helm|ci|ops|devops)$/i, kind: "Infrastructure & delivery" },
  { re: /(config|configs|settings|scripts|tooling|tool|bin|cli|cmd|commands|hack)/i, kind: "Configuration & tooling" },
  { re: /(auth|authentication|security|oauth|session|passport|jwt|permissions|acl)/i, kind: "Authentication & security" },
  { re: /(database|db|models?|schema|migrations?|prisma|storage|store|repository|repositories|dao|persistence)/i, kind: "Data & persistence" },
  { re: /(frontend|client|web|ui|components?|pages?|views?|screens?|layouts?|styles?|public|static|assets?|hooks?)/i, kind: "Frontend module" },
  { re: /(server|backend|api|routes?|routers?|controllers?|handlers?|endpoints?|middleware|middlewares|graphql|rest|grpc)/i, kind: "Backend / API module" },
  { re: /(utils?|utilities|helpers?|common|shared|lib|libs|core|internal|src|source|pkg|packages?|modules?|app|apps)/i, kind: "Core source module" },
  { re: /(integrations?|providers?|adapters?|plugins?|extensions?|connectors?|services?)/i, kind: "Packages & extensions" },
];

export function classifyCluster(
  path: string,
  fileNames: string[],
  languages: string[],
): { kind: string; description: string } {
  const label = path === "" ? fileNames.slice(0, 6).join(" ") : path;
  for (const rule of CLUSTER_RULES) {
    const segments = path.split("/");
    for (const segment of segments) {
      if (segment && rule.re.test(segment)) {
        return {
          kind: rule.kind,
          description: `${rule.kind} found at ${path || "the repository root"}.`,
        };
      }
    }
  }
  /* Fall back to file-level signals. */
  for (const rule of CLUSTER_RULES) {
    if (rule.re.test(label)) {
      return {
        kind: rule.kind,
        description: `${rule.kind} found at ${path || "the repository root"}.`,
      };
    }
  }
  const primary = languages[0];
  return {
    kind: "Source module",
    description: `${primary ? `${primary} source files` : "Source files"} grouped under ${path || "the repository root"}.`,
  };
}

export function cleanReadmeExcerpt(text: string): string {
  const cleaned = text
    .replace(/\r\n/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+/g, " ")
    .trim();
  return cleaned.slice(0, 900);
}
