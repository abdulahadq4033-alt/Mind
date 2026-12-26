import type { Project } from "@/lib/types";
import type {
  CompatibilityFinding,
  CompatibilityReport,
  CompatibilityStatus,
  ProjectProfile,
  RepoAnalysis,
} from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Project profile + evidence-based compatibility analysis             */
/* No numeric scores. Each finding lists the evidence it is based on.  */
/* ------------------------------------------------------------------ */

export const PACKAGE_TECH: Record<string, string> = {
  react: "React",
  "react-dom": "React",
  next: "Next.js",
  vue: "Vue",
  "@angular/core": "Angular",
  svelte: "Svelte",
  express: "Express",
  fastify: "Fastify",
  koa: "Koa",
  "@nestjs/core": "NestJS",
  fastapi: "FastAPI",
  flask: "Flask",
  django: "Django",
  sqlalchemy: "SQLAlchemy",
  pydantic: "Pydantic",
  celery: "Celery",
  "@prisma/client": "Prisma",
  prisma: "Prisma",
  "drizzle-orm": "Drizzle ORM",
  sequelize: "Sequelize",
  mongoose: "MongoDB",
  pymongo: "MongoDB",
  motor: "MongoDB",
  psycopg2: "PostgreSQL",
  psycopg: "PostgreSQL",
  asyncpg: "PostgreSQL",
  pg: "PostgreSQL",
  sqlite3: "SQLite",
  redis: "Redis",
  ioredis: "Redis",
  "@supabase/supabase-js": "Supabase",
  graphql: "GraphQL",
  "@apollo/server": "GraphQL",
  "@trpc/server": "tRPC",
  zod: "Zod",
  typescript: "TypeScript",
  tailwindcss: "Tailwind CSS",
  langchain: "LangChain",
  openai: "OpenAI SDK",
  anthropic: "Anthropic SDK",
  numpy: "NumPy",
  pandas: "Pandas",
  torch: "PyTorch",
  pytest: "pytest",
  jest: "Jest",
  vitest: "Vitest",
  "@playwright/test": "Playwright",
  passport: "Passport",
  jsonwebtoken: "jsonwebtoken",
  bcrypt: "bcrypt",
  bcryptjs: "bcrypt",
  "socket.io": "Socket.IO",
  axios: "Axios",
  "github.com/gin-gonic/gin": "Gin",
  "gorm.io/gorm": "GORM",
};

export function techForPackage(name: string): string | null {
  return PACKAGE_TECH[name] ?? null;
}

const STACK_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "TypeScript", re: /\btypescript\b|\b\.tsx?\b/i },
  { label: "JavaScript", re: /\bjavascript\b|\bnode(?:\.js)?\b|\becmascript\b/i },
  { label: "React", re: /\breact(?:\.js)?\b/i },
  { label: "Next.js", re: /\bnext\.?js\b|\bnextjs\b/i },
  { label: "Vue", re: /\bvue(?:\.js)?\b/i },
  { label: "Angular", re: /\bangular\b/i },
  { label: "Svelte", re: /\bsvelte\b/i },
  { label: "Node.js", re: /\bnode(?:\.js)?\b|\bexpress\b|\bfastify\b|\bnestjs\b|\bkoa\b/i },
  { label: "Express", re: /\bexpress\b/i },
  { label: "Fastify", re: /\bfastify\b/i },
  { label: "NestJS", re: /\bnestjs\b/i },
  { label: "Python", re: /\bpython\b|\bfastapi\b|\bflask\b|\bdjango\b|\buvicorn\b|\bcelery\b/i },
  { label: "FastAPI", re: /\bfastapi\b/i },
  { label: "Flask", re: /\bflask\b/i },
  { label: "Django", re: /\bdjango\b/i },
  { label: "Go", re: /\bgolang\b|\bgo\s+(?:service|api|backend)\b/i },
  { label: "Rust", re: /\brust\b|\bactix\b|\baxum\b/i },
  { label: "Java", re: /\bjava\b|\bspring\s*boot\b|\bkotlin\b/i },
  { label: "PostgreSQL", re: /\bpostgres(?:ql)?\b|\bpg\b/i },
  { label: "MySQL", re: /\bmysql\b|\bmariadb\b/i },
  { label: "SQLite", re: /\bsqlite\b/i },
  { label: "MongoDB", re: /\bmongo(?:db)?\b|\bmongoose\b/i },
  { label: "Redis", re: /\bredis\b/i },
  { label: "Supabase", re: /\bsupabase\b/i },
  { label: "Prisma", re: /\bprisma\b/i },
  { label: "Drizzle ORM", re: /\bdrizzle\b/i },
  { label: "GraphQL", re: /\bgraphql\b|\bapollo\b/i },
  { label: "tRPC", re: /\btrpc\b/i },
  { label: "Tailwind CSS", re: /\btailwind\b/i },
  { label: "LangChain", re: /\blangchain\b/i },
  { label: "OpenAI SDK", re: /\bopenai\b/i },
  { label: "Anthropic SDK", re: /\banthropic\b|\bclaude\b/i },
  { label: "Stripe", re: /\bstripe\b/i },
  { label: "Clerk", re: /\bclerk\b/i },
  { label: "Auth0", re: /\bauth0\b/i },
  { label: "JWT", re: /\bjwt\b|\bjsonwebtoken\b/i },
];

export function detectStack(text: string): string[] {
  const found: string[] = [];
  for (const entry of STACK_PATTERNS) {
    if (entry.re.test(text)) found.push(entry.label);
  }
  /* "Node.js" also implies JavaScript if only Node.js matched. */
  if (found.includes("Node.js") && !found.includes("JavaScript")) found.push("JavaScript");
  return found;
}

export function projectProfileFromProject(project: Project): ProjectProfile {
  const technologies: string[] = [];
  const nodeNames = new Set<string>();
  const endpoints: string[] = [];
  const tables: string[] = [];
  const clusters: string[] = [];
  const textParts: string[] = [project.name, project.description, project.category ?? ""];

  for (const tech of project.planning?.technologies ?? []) {
    if (tech.name) {
      technologies.push(tech.name);
      nodeNames.add(tech.name);
      textParts.push(`${tech.name} ${tech.role} ${tech.reason}`);
    }
  }
  for (const item of project.items) {
    if (item.kind === "node") {
      nodeNames.add(item.name);
      textParts.push(`${item.name} ${item.description} ${item.type}`);
      for (const prop of [...item.properties, ...item.config]) {
        textParts.push(`${prop.key} ${prop.value}`);
      }
    } else if (item.kind === "comment") {
      textParts.push(item.text);
    } else if (item.kind === "note") {
      textParts.push(`${item.title} ${item.body}`);
    } else if (item.kind === "group") {
      textParts.push(item.title);
      clusters.push(item.title);
    }
  }
  for (const edge of project.edges) {
    if (edge.label) textParts.push(edge.label);
  }
  for (const workspace of project.workspaces ?? []) {
    clusters.push(workspace.name);
    textParts.push(`${workspace.name} ${workspace.description}`);
    for (const component of workspace.requiredComponents ?? []) nodeNames.add(component);
    for (const service of workspace.initialData?.services ?? []) {
      nodeNames.add(service.name);
      textParts.push(`${service.name} ${service.purpose} ${service.technology}`);
    }
    for (const fact of workspace.initialData?.facts ?? []) {
      textParts.push(`${fact.key} ${fact.value}`);
    }
    for (const task of workspace.initialData?.tasks ?? []) textParts.push(task);
    for (const section of workspace.initialData?.sections ?? []) {
      textParts.push(`${section.title} ${section.body} ${(section.items ?? []).join(" ")}`);
    }
    for (const config of workspace.configuration ?? []) {
      textParts.push(`${config.key} ${config.value}`);
    }
  }
  for (const endpoint of project.plan?.endpoints ?? []) {
    endpoints.push(`${endpoint.method} ${endpoint.path}`);
    textParts.push(`${endpoint.method} ${endpoint.path} ${endpoint.summary}`);
  }
  for (const table of project.plan?.tables ?? []) {
    tables.push(table.name);
    textParts.push(`${table.name} ${(table.columns ?? []).join(" ")}`);
  }
  for (const table of project.schema?.tables ?? []) {
    if (!tables.includes(table.name)) tables.push(table.name);
  }
  for (const fact of [...(project.plan?.security ?? []), ...(project.plan?.infrastructure ?? [])]) {
    textParts.push(`${fact.label} ${fact.value}`);
  }
  for (const doc of project.plan?.docs ?? []) {
    textParts.push(`${doc.title} ${doc.body}`.slice(0, 1200));
  }
  for (const workspace of project.workspaces ?? []) {
    for (const relationship of workspace.relationships ?? []) textParts.push(relationship);
    for (const dependency of workspace.dependencies ?? []) textParts.push(dependency);
  }

  const text = textParts.join("\n").slice(0, 60_000);
  const detected = detectStack(text);
  for (const entry of detected) {
    if (!technologies.some((tech) => tech.toLowerCase() === entry.toLowerCase())) {
      technologies.push(entry);
    }
  }
  const signals = [...new Set([...technologies, ...detected].map((value) => value.toLowerCase()))];

  return {
    id: project.id,
    name: project.name,
    description: project.description,
    technologies: [...new Set(technologies)],
    signals,
    nodeNames: [...nodeNames].filter(Boolean).slice(0, 80),
    endpoints: endpoints.slice(0, 40),
    tables: tables.slice(0, 40),
    existingPackages: signals,
    clusters,
  };
}

const FRONTEND_FRAMEWORKS = new Set(["React", "Next.js", "Vue", "Angular", "Svelte"]);
const BACKEND_FRAMEWORKS = new Set(["Express", "Fastify", "Koa", "NestJS", "FastAPI", "Flask", "Django", "Gin"]);
const LANGUAGE_TO_RUNTIME: Record<string, string> = {
  TypeScript: "Node.js",
  JavaScript: "Node.js",
  Python: "Python",
  Go: "Go",
  Rust: "Rust",
  Java: "JVM",
  Kotlin: "JVM",
  "C#": ".NET",
  Ruby: "Ruby",
  PHP: "PHP",
  "C++": "Native",
  C: "Native",
};
const DB_TECHS = ["PostgreSQL", "MySQL", "SQLite", "MongoDB", "Redis", "Supabase"];

function has(profile: ProjectProfile, label: string): boolean {
  return profile.signals.includes(label.toLowerCase()) || profile.technologies.some((tech) => tech.toLowerCase() === label.toLowerCase());
}

export function analyzeCompatibility(
  analysis: RepoAnalysis,
  scopePaths: string[],
  profile: ProjectProfile,
): CompatibilityReport {
  const scopeSet = new Set(scopePaths);
  const scopeFiles = analysis.files.filter((file) => scopeSet.has(file.path));
  const findings: CompatibilityFinding[] = [];
  const projectStack = profile.technologies.slice(0, 12);

  const scopeLanguages = [...new Set(scopeFiles.filter((file) => file.kind !== "docs" && file.kind !== "manifest").map((file) => file.language))];
  const codeLanguages = scopeLanguages.filter((lang) => LANGUAGE_TO_RUNTIME[lang] !== undefined);
  const repoStack = [...new Set([...codeLanguages, ...analysis.frameworkHints])].slice(0, 14);

  /* 1. Language */
  const projectLangs = new Set<string>();
  for (const [lang, runtime] of Object.entries(LANGUAGE_TO_RUNTIME)) {
    if (has(profile, lang) || has(profile, runtime)) {
      if (lang === "Kotlin" && has(profile, "Java")) continue;
      projectLangs.add(lang);
    }
  }
  if (has(profile, "JavaScript") || has(profile, "Node.js")) projectLangs.add("TypeScript");
  if (has(profile, "JavaScript") || has(profile, "Node.js")) projectLangs.add("JavaScript");
  const projectLangList = [...projectLangs];
  if (codeLanguages.length === 0) {
    findings.push({
      id: "language",
      area: "Language",
      status: "unknown",
      title: "No source language in the selected files",
      detail: "The selection has no source code with a known language, so language compatibility cannot be assessed.",
      evidence: scopeFiles.slice(0, 5).map((file) => `${file.path} (${file.language})`),
    });
  } else if (projectLangList.length === 0) {
    findings.push({
      id: "language",
      area: "Language",
      status: "unknown",
      title: "Project language is not recorded",
      detail: `${profile.name} does not record a programming language in its plan, canvas, or workspaces. Confirm the target language before integration.`,
      evidence: [`Selected code: ${codeLanguages.join(", ")}`],
    });
  } else {
    const overlap = codeLanguages.filter((lang) => projectLangList.includes(lang));
    if (overlap.length > 0) {
      findings.push({
        id: "language",
        area: "Language",
        status: "compatible",
        title: `${overlap.join(", ")} matches your project stack`,
        detail: "The selected source uses a language that the project plan also uses.",
        evidence: [
          `Selected code: ${codeLanguages.join(", ")}`,
          `Project stack: ${projectLangList.join(", ")}`,
        ],
      });
    } else {
      findings.push({
        id: "language",
        area: "Language",
        status: "conflict",
        title: `${codeLanguages.join(", ")} code cannot run in a ${projectLangList.join(", ")} project as-is`,
        detail: `${profile.name} is planned with ${projectLangList.join(", ")}. The selected code is written in ${codeLanguages.join(", ")}. Copying the files would not run. Port the logic, run it as a separate service, or choose a component in your project's language.`,
        evidence: [
          `Selected code: ${codeLanguages.join(", ")}`,
          `Project stack: ${projectStack.join(", ") || projectLangList.join(", ")}`,
        ],
      });
    }
  }

  /* 2. Framework layer */
  const repoFrontend = analysis.frameworkHints.filter((hint) => FRONTEND_FRAMEWORKS.has(hint));
  const repoBackend = analysis.frameworkHints.filter((hint) => BACKEND_FRAMEWORKS.has(hint));
  const projectFrontend = [...FRONTEND_FRAMEWORKS].filter((fw) => has(profile, fw));
  const projectBackend = [...BACKEND_FRAMEWORKS].filter((fw) => has(profile, fw));
  const frontendOverlap = repoFrontend.filter((fw) => projectFrontend.includes(fw));
  if (repoFrontend.length > 0) {
    if (frontendOverlap.length > 0) {
      findings.push({
        id: "framework-frontend",
        area: "Framework",
        status: "compatible",
        title: `Frontend framework matches (${frontendOverlap.join(", ")})`,
        detail: "The selected frontend code targets a framework the project already uses.",
        evidence: [`Selected: ${repoFrontend.join(", ")}`, `Project: ${projectFrontend.join(", ") || "not recorded"}`],
      });
    } else if (projectFrontend.length > 0) {
      findings.push({
        id: "framework-frontend",
        area: "Framework",
        status: "adaptation",
        title: `Frontend framework differs (${repoFrontend.join(", ")} → ${projectFrontend.join(", ")})`,
        detail: "The selected code is written for a different frontend framework. The component structure and logic need adaptation to the project framework.",
        evidence: [`Selected: ${repoFrontend.join(", ")}`, `Project: ${projectFrontend.join(", ")}`],
      });
    } else {
      findings.push({
        id: "framework-frontend",
        area: "Framework",
        status: "unknown",
        title: `Selected frontend uses ${repoFrontend.join(", ")}`,
        detail: "The project does not record a frontend framework. The selected code will add a new frontend dependency.",
        evidence: [`Selected: ${repoFrontend.join(", ")}`],
      });
    }
  }
  const backendOverlap = repoBackend.filter((fw) => projectBackend.includes(fw));
  if (repoBackend.length > 0) {
    if (backendOverlap.length > 0) {
      findings.push({
        id: "framework-backend",
        area: "Framework",
        status: "compatible",
        title: `Backend framework matches (${backendOverlap.join(", ")})`,
        detail: "The selected server code targets a framework the project already uses.",
        evidence: [`Selected: ${repoBackend.join(", ")}`, `Project: ${projectBackend.join(", ") || "not recorded"}`],
      });
    } else if (projectBackend.length > 0) {
      findings.push({
        id: "framework-backend",
        area: "Framework",
        status: "adaptation",
        title: `Backend framework differs (${repoBackend.join(", ")} → ${projectBackend.join(", ")})`,
        detail: "The selected code uses a different backend framework. Routes, middleware, and request handling need adaptation to the project framework.",
        evidence: [`Selected: ${repoBackend.join(", ")}`, `Project: ${projectBackend.join(", ")}`],
      });
    } else {
      findings.push({
        id: "framework-backend",
        area: "Framework",
        status: "unknown",
        title: `Selected backend uses ${repoBackend.join(", ")}`,
        detail: "The project does not record a backend framework. The selected code will add a new backend dependency.",
        evidence: [`Selected: ${repoBackend.join(", ")}`],
      });
    }
  }

  /* 3. Runtime */
  const repoRuntimes = [...new Set(codeLanguages.map((lang) => LANGUAGE_TO_RUNTIME[lang]))];
  const projectRuntimes = [...new Set(projectLangList.map((lang) => LANGUAGE_TO_RUNTIME[lang]))];
  if (repoRuntimes.length > 0 && projectRuntimes.length > 0) {
    const overlap = repoRuntimes.filter((runtime) => projectRuntimes.includes(runtime));
    findings.push({
      id: "runtime",
      area: "Runtime",
      status: overlap.length > 0 ? "compatible" : "conflict",
      title:
        overlap.length > 0
          ? `Runtime matches (${overlap.join(", ")})`
          : `Different runtime (${repoRuntimes.join(", ")} vs ${projectRuntimes.join(", ")})`,
      detail:
        overlap.length > 0
          ? "The selected code runs on the same runtime as the project."
          : "The selected code needs a different runtime. It can only be reused through a port, a sidecar service, or a rewrite.",
      evidence: [`Selected runtime: ${repoRuntimes.join(", ")}`, `Project runtime: ${projectRuntimes.join(", ")}`],
    });
  }

  /* 4. External packages in scope */
  const scopePackages = analysis.externalDependencies.filter(
    (dep) => dep.usedBy.some((path) => scopeSet.has(path)) && dep.dependencyType !== "dev",
  );
  const present: string[] = [];
  const missing: Array<{ name: string; install: string }> = [];
  for (const dep of scopePackages.slice(0, 30)) {
    const tech = techForPackage(dep.name);
    const isPresent = profile.signals.includes(dep.name.toLowerCase()) || (tech ? has(profile, tech) : false);
    if (isPresent) present.push(dep.name);
    else {
      const install =
        dep.ecosystem === "npm"
          ? `npm install ${dep.name}`
          : dep.ecosystem === "pypi"
            ? `pip install ${dep.name}`
            : dep.ecosystem === "go"
              ? `go get ${dep.name}`
              : dep.ecosystem === "cargo"
                ? `cargo add ${dep.name}`
                : `install ${dep.name}`;
      missing.push({ name: dep.name, install });
    }
  }
  findings.push({
    id: "packages",
    area: "Dependencies",
    status: missing.length === 0 ? "compatible" : present.length > 0 ? "adaptation" : "adaptation",
    title:
      scopePackages.length === 0
        ? "No external packages required"
        : missing.length === 0
          ? `All ${scopePackages.length} required package(s) appear in the project stack`
          : `${missing.length} package(s) to add`,
    detail:
      scopePackages.length === 0
        ? "The scoped files do not import external packages."
        : missing.length === 0
          ? "Every runtime package used by the scoped files matches a technology recorded in the project."
          : "Install the missing packages, or confirm your project already has them through a package manager.",
    evidence: [
      ...(present.length ? [`Already in project stack: ${present.join(", ")}`] : []),
      ...missing.slice(0, 8).map((item) => `To install: ${item.install}`),
    ],
  });

  /* 5. Database */
  const scopeText = scopeFiles.map((file) => `${file.path} ${file.exported.join(" ")}`).join(" ").toLowerCase();
  const repoDbs = DB_TECHS.filter(
    (tech) =>
      (analysis.frameworkHints.includes(tech) || scopePackages.some((dep) => techForPackage(dep.name) === tech)) &&
      (tech !== "Redis" || /redis|cache|session/i.test(scopeText)),
  );
  const projectDbs = DB_TECHS.filter((tech) => has(profile, tech));
  if (repoDbs.length > 0) {
    const overlap = repoDbs.filter((tech) => projectDbs.includes(tech));
    if (overlap.length > 0) {
      findings.push({
        id: "database",
        area: "Database",
        status: "compatible",
        title: `Database layer matches (${overlap.join(", ")})`,
        detail: "The selected code targets a database technology the project already uses.",
        evidence: [`Selected: ${repoDbs.join(", ")}`, `Project: ${projectDbs.join(", ")}`],
      });
    } else {
      findings.push({
        id: "database",
        area: "Database",
        status: "adaptation",
        title: `Database layer differs (${repoDbs.join(", ")}${projectDbs.length ? ` vs ${projectDbs.join(", ")}` : ""})`,
        detail:
          projectDbs.length > 0
            ? `The selected code uses ${repoDbs.join(", ")}, while the project records ${projectDbs.join(", ")}. Models and queries need adaptation.`
            : `The selected code uses ${repoDbs.join(", ")}. The project does not record a database, so this adds one.`,
        evidence: [`Selected: ${repoDbs.join(", ")}`, `Project tables: ${profile.tables.slice(0, 6).join(", ") || "none recorded"}`],
      });
    }
  }

  /* 6. API style */
  const scopeRoutes = analysis.nodes.filter(
    (node) => node.type === "route" && node.filePath && scopeSet.has(node.filePath),
  );
  const projectRest = profile.endpoints.length > 0;
  if (scopeRoutes.length > 0) {
    const graphql = analysis.frameworkHints.includes("GraphQL");
    const trpc = analysis.frameworkHints.includes("tRPC");
    if ((graphql || trpc) && projectRest) {
      findings.push({
        id: "api",
        area: "API",
        status: "adaptation",
        title: `API style differs (${graphql ? "GraphQL" : "tRPC"} vs REST endpoints)`,
        detail: "The project plan defines REST endpoints. The selected code exposes a different API style and needs an adapter or extra server setup.",
        evidence: [
          `Selected routes: ${scopeRoutes.slice(0, 4).map((node) => node.name).join(", ")}`,
          `Project endpoints: ${profile.endpoints.slice(0, 4).join(", ")}`,
        ],
      });
    } else {
      findings.push({
        id: "api",
        area: "API",
        status: projectRest || profile.endpoints.length === 0 ? "compatible" : "unknown",
        title: `${scopeRoutes.length} route handler${scopeRoutes.length === 1 ? "" : "s"} in scope`,
        detail: projectRest
          ? "The scoped code exposes HTTP routes. The project also defines API endpoints. Check path collisions and mount the router explicitly."
          : "The scoped code exposes HTTP routes. The project plan lists no endpoints yet, so these routes will be new API surface.",
        evidence: [
          ...scopeRoutes.slice(0, 5).map((node) => node.name),
        ],
      });
    }
  }

  /* 7. Authentication */
  const authSignal = /(auth|jwt|session|oauth|login|passport|bcrypt|clerk|auth0)/i;
  const repoAuth = authSignal.test(scopeText) || analysis.frameworkHints.some((hint) => ["Passport", "jsonwebtoken", "bcrypt"].includes(hint));
  if (repoAuth) {
    const projectAuth = /(auth|login|session|jwt|oauth|clerk|auth0|supabase auth|passport)/i.test(
      [profile.description, ...profile.nodeNames, ...profile.signals, ...profile.tables].join(" "),
    );
    findings.push({
      id: "auth",
      area: "Authentication",
      status: projectAuth ? "adaptation" : "adaptation",
      title: projectAuth ? "Auth module overlaps existing authentication" : "Adds an authentication layer",
      detail: projectAuth
        ? "The project already describes authentication components. Keep one source of truth for sessions and tokens; adapt the imported module to the project's auth approach instead of running both."
        : "The project does not record an authentication approach. Importing this code introduces one. Configure its secret and session settings explicitly.",
      evidence: [
        `Selected auth signals: ${[authSignal.test(scopeText) ? "auth-related code" : "", ...analysis.frameworkHints.filter((hint) => ["Passport", "jsonwebtoken", "bcrypt"].includes(hint))].filter(Boolean).join(", ")}`,
        `Project auth signals: ${profile.nodeNames.filter((name) => authSignal.test(name)).slice(0, 4).join(", ") || "none recorded"}`,
      ],
    });
  }

  /* 8. Configuration */
  const scopeEnv = analysis.envVars.filter((entry) => entry.files.some((path) => scopeSet.has(path)));
  if (scopeEnv.length > 0) {
    findings.push({
      id: "config",
      area: "Configuration",
      status: "adaptation",
      title: `${scopeEnv.length} environment variable${scopeEnv.length === 1 ? "" : "s"} required`,
      detail: "The scoped code reads configuration from the environment. Add these values to the project configuration before running it.",
      evidence: scopeEnv.slice(0, 10).map((entry) => entry.name),
    });
  }

  /* 9. Architecture fit */
  const selectedNames = analysis.nodes
    .filter((node) => scopeSet.has(node.filePath ?? "") && node.type !== "file")
    .slice(0, 40)
    .map((node) => node.name.toLowerCase());
  const words = new Set(
    [...selectedNames.join(" ").split(/[^a-z0-9]+/)].filter((word) => word.length > 3),
  );
  const matchedNodes = profile.nodeNames.filter((name) => {
    const lower = name.toLowerCase();
    return [...words].some((word) => lower.includes(word));
  });
  findings.push({
    id: "architecture",
    area: "Architecture",
    status: matchedNodes.length > 0 ? "compatible" : "unknown",
    title:
      matchedNodes.length > 0
        ? `Fits existing architecture areas (${matchedNodes.slice(0, 3).join(", ")})`
        : "No direct match in the current architecture",
    detail:
      matchedNodes.length > 0
        ? "The imported components connect to existing project components with similar names. Confirm the exact relationship after integration."
        : "No existing project component shares terms with the selection. The imported code will be added as a new area in the architecture.",
    evidence: [
      `Existing matches: ${matchedNodes.slice(0, 6).join(", ") || "none"}`,
      `Project components checked: ${profile.nodeNames.length}`,
    ],
  });

  const counts: Record<CompatibilityStatus, number> = {
    compatible: 0,
    adaptation: 0,
    conflict: 0,
    unknown: 0,
  };
  for (const finding of findings) counts[finding.status] += 1;
  const summaryParts: string[] = [];
  if (counts.compatible) summaryParts.push(`${counts.compatible} compatible`);
  if (counts.adaptation) summaryParts.push(`${counts.adaptation} need adaptation`);
  if (counts.conflict) summaryParts.push(`${counts.conflict} conflict${counts.conflict === 1 ? "" : "s"}`);
  if (counts.unknown) summaryParts.push(`${counts.unknown} need confirmation`);
  return {
    projectStack,
    repoStack,
    findings,
    counts,
    summary: summaryParts.join(" · ") || "No compatibility evidence.",
  };
}
