/* ------------------------------------------------------------------ */
/* MIND — Open Source Explorer: structural extraction                  */
/*                                                                     */
/* A deterministic, dependency-free structural analyzer for JS/TS,     */
/* Python, Go, Rust and Java. Other languages get file-level nodes.    */
/* Parser boundaries are kept narrow so a tree-sitter (WASM) backend   */
/* can replace `extractFile` later without touching the graph builder. */
/* ------------------------------------------------------------------ */

export type ExtractedSymbolKind =
  | "function"
  | "class"
  | "method"
  | "interface"
  | "component"
  | "route"
  | "model";

export type ExtractedSymbol = {
  key: string;
  kind: ExtractedSymbolKind;
  name: string;
  lineStart: number;
  lineEnd: number;
  exported: boolean;
  signature: string;
  parent?: string;
  extendsName?: string;
  implementsNames?: string[];
  routePath?: string;
  routeMethod?: string;
};

export type ExtractedImport = {
  specifier: string;
  names: string[];
  line: number;
  dynamic: boolean;
};

export type ExtractedCall = {
  name: string;
  line: number;
  enclosingKey?: string;
};

export type ExtractedFile = {
  language: string;
  symbols: ExtractedSymbol[];
  imports: ExtractedImport[];
  exports: string[];
  calls: ExtractedCall[];
  envVars: string[];
  hints: string[];
  limitation?: string;
};

const JS_KEYWORDS = new Set([
  "if", "for", "while", "switch", "catch", "function", "return", "typeof",
  "await", "super", "import", "require", "constructor", "new", "delete",
  "void", "yield", "throw", "case", "do", "else", "try", "finally", "with",
  "class", "extends", "async", "of", "in", "instanceof", "this", "export",
  "default", "const", "let", "var", "def", "elif", "except", "print", "len",
  "range", "str", "int", "float", "bool", "list", "dict", "set", "tuple",
  "type", "open", "isinstance", "enumerate", "zip", "map", "filter", "any", "all",
]);

const FRAMEWORK_HINTS: Array<{ name: string; re: RegExp }> = [
  { name: "React", re: /\b(?:from\s+['"]react['"]|react-dom|useState\b|useEffect\b)/ },
  { name: "Next.js", re: /from\s+['"]next\/|next\.config|next\/navigation|next\/server/ },
  { name: "Vue", re: /from\s+['"]vue['"]|require\(\s*['"]vue['"]\s*\)|defineComponent\s*\(/ },
  { name: "Angular", re: /@angular\/core|@Component\(/ },
  { name: "Svelte", re: /from\s+['"]svelte/ },
  { name: "Express", re: /from\s+['"]express['"]|require\(['"]express['"]\)/ },
  { name: "Fastify", re: /from\s+['"]fastify['"]/ },
  { name: "Koa", re: /from\s+['"]koa['"]/ },
  { name: "NestJS", re: /@nestjs\// },
  { name: "Prisma", re: /@prisma\/client|prisma\.schema/ },
  { name: "Drizzle ORM", re: /drizzle-orm/ },
  { name: "Sequelize", re: /from\s+['"]sequelize['"]/ },
  { name: "Mongoose", re: /from\s+['"]mongoose['"]/ },
  { name: "GraphQL", re: /graphql|@apollo\// },
  { name: "tRPC", re: /@trpc\// },
  { name: "Zod", re: /from\s+['"]zod['"]/ },
  { name: "Tailwind CSS", re: /tailwindcss/ },
  { name: "Vite", re: /from\s+['"]vite['"]/ },
  { name: "Jest", re: /\bjest\b/ },
  { name: "Vitest", re: /from\s+['"]vitest['"]/ },
  { name: "Playwright", re: /@playwright\/test/ },
  { name: "Axios", re: /from\s+['"]axios['"]/ },
  { name: "Socket.IO", re: /socket\.io/ },
  { name: "Redux", re: /@reduxjs\/toolkit|from\s+['"]redux['"]/ },
  { name: "Zustand", re: /from\s+['"]zustand['"]/ },
  { name: "React Query", re: /@tanstack\/react-query/ },
  { name: "Passport", re: /from\s+['"]passport['"]/ },
  { name: "jsonwebtoken", re: /from\s+['"]jsonwebtoken['"]/ },
  { name: "bcrypt", re: /from\s+['"]bcrypt(js)?['"]/ },
  { name: "FastAPI", re: /\bfrom\s+fastapi\b|\bimport\s+fastapi\b/ },
  { name: "Flask", re: /\bfrom\s+flask\b|\bimport\s+flask\b/ },
  { name: "Django", re: /\bfrom\s+django\b|\bimport\s+django\b/ },
  { name: "SQLAlchemy", re: /\b(?:from|import)\s+sqlalchemy\b/ },
  { name: "Pydantic", re: /\b(?:from|import)\s+pydantic\b/ },
  { name: "Celery", re: /\b(?:from|import)\s+celery\b/ },
  { name: "LangChain", re: /\b(?:from|import)\s+langchain/ },
  { name: "OpenAI SDK", re: /\bopenai\b/ },
  { name: "Anthropic SDK", re: /\banthropic\b/ },
  { name: "NumPy", re: /\b(?:from|import)\s+numpy\b/ },
  { name: "Pandas", re: /\b(?:from|import)\s+pandas\b/ },
  { name: "PyTorch", re: /\b(?:from|import)\s+torch\b/ },
  { name: "Gin", re: /github\.com\/gin-gonic\/gin/ },
  { name: "GORM", re: /gorm\.io\/gorm/ },
];

/* ---------- Text helpers ---------- */

function newlineIndexes(text: string): number[] {
  const result: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) result.push(index);
  }
  return result;
}

function lineAt(newlines: number[], index: number): number {
  let low = 0;
  let high = newlines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (newlines[mid] < index) low = mid + 1;
    else high = mid;
  }
  return low + 1;
}

/** Replace comments with spaces, keeping length and newlines. Strings stay. */
export function stripComments(text: string, language: string): string {
  const out = text.split("");
  const hashStyle = !["TypeScript", "JavaScript", "Go", "Rust", "Java", "C", "C++", "C#", "Kotlin", "Swift", "Scala", "Dart"].includes(language);
  let index = 0;
  while (index < out.length) {
    const ch = text[index];
    const next = text[index + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      const triple = text.startsWith(quote.repeat(3), index) && (quote === '"' || quote === "'");
      if (triple) {
        let cursor = index + 3;
        while (cursor < out.length && !text.startsWith(quote.repeat(3), cursor)) {
          cursor += 1;
        }
        index = cursor + 3;
        continue;
      }
      let cursor = index + 1;
      while (cursor < out.length && text[cursor] !== quote && text[cursor] !== "\n") {
        if (text[cursor] === "\\") cursor += 1;
        cursor += 1;
      }
      index = cursor + 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      let cursor = index;
      while (cursor < out.length && text[cursor] !== "\n") {
        out[cursor] = " ";
        cursor += 1;
      }
      index = cursor;
      continue;
    }
    if (ch === "/" && next === "*") {
      let cursor = index;
      while (cursor < out.length && !(text[cursor] === "*" && text[cursor + 1] === "/")) {
        if (text[cursor] !== "\n") out[cursor] = " ";
        cursor += 1;
      }
      if (cursor < out.length) {
        out[cursor] = " ";
        out[cursor + 1] = " ";
        cursor += 2;
      }
      index = cursor;
      continue;
    }
    if (hashStyle && ch === "#") {
      let cursor = index;
      while (cursor < out.length && text[cursor] !== "\n") {
        out[cursor] = " ";
        cursor += 1;
      }
      index = cursor;
      continue;
    }
    index += 1;
  }
  return out.join("");
}

/** Blank comments and string bodies. Used for structure (braces, names). */
function maskForStructure(text: string, language: string): string {
  const noComments = stripComments(text, language);
  const out = noComments.split("");
  let index = 0;
  while (index < out.length) {
    const ch = noComments[index];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let cursor = index + 1;
      out[index] = " ";
      while (cursor < out.length && noComments[cursor] !== quote) {
        if (noComments[cursor] === "\\") {
          out[cursor] = " ";
          cursor += 1;
        }
        if (cursor < out.length && noComments[cursor] !== "\n") out[cursor] = " ";
        cursor += 1;
      }
      if (cursor < out.length) out[cursor] = " ";
      index = cursor + 1;
      continue;
    }
    index += 1;
  }
  return out.join("");
}

function matchBrace(masked: string, openIndex: number): number {
  let depth = 0;
  const limit = Math.min(masked.length, openIndex + 120_000);
  for (let index = openIndex; index < limit; index += 1) {
    const ch = masked[index];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return limit - 1;
}

function braceDepthAt(masked: string, from: number, to: number): number[] {
  const depths = new Array<number>(to - from + 1);
  let depth = 0;
  for (let index = from; index <= to; index += 1) {
    const ch = masked[index];
    if (ch === "}") depth -= 1;
    depths[index - from] = depth;
    if (ch === "{") depth += 1;
  }
  return depths;
}

function cleanSignature(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 180);
}

function detectHints(text: string): string[] {
  const hints: string[] = [];
  for (const hint of FRAMEWORK_HINTS) {
    if (hint.re.test(text)) hints.push(hint.name);
  }
  return hints;
}

function resetEnvVars(patterns: RegExp[], text: string): string[] {
  const result: string[] = [];
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match = pattern.exec(text);
    let guard = 0;
    while (match && guard < 40) {
      const name = match[1];
      if (name && !result.includes(name)) result.push(name);
      match = pattern.exec(text);
      guard += 1;
    }
  }
  return result;
}

const JS_ENV_PATTERNS = [
  /process\.env\.([A-Z][A-Z0-9_]{1,})/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]{1,})['"]\s*\]/g,
  /import\.meta\.env\.([A-Z][A-Z0-9_]{1,})/g,
];

const PY_ENV_PATTERNS = [
  /os\.environ(?:\.get)?\s*[\[(]\s*['"]([A-Z][A-Z0-9_]{1,})['"]/g,
  /os\.getenv\s*\(\s*['"]([A-Z][A-Z0-9_]{1,})['"]/g,
];

const GO_ENV_PATTERNS = [/os\.Getenv\s*\(\s*"([A-Z][A-Z0-9_]{1,})"/g, /os\.LookupEnv\s*\(\s*"([A-Z][A-Z0-9_]{1,})"/g];

const RS_ENV_PATTERNS = [/(?:std::)?env::var\s*\(\s*"([A-Z][A-Z0-9_]{1,})"/g];

/* ---------- JavaScript / TypeScript ---------- */

const JS_IDENT = "[A-Za-z_$][A-Za-z0-9_$]*";

function parseImportNames(clause: string): string[] {
  const names: string[] = [];
  const trimmed = clause.trim();
  if (!trimmed) return names;
  const brace = /\{([\s\S]*?)\}/.exec(trimmed);
  if (brace) {
    for (const part of brace[1].split(",")) {
      const clean = part.replace(/\btype\b/g, "").trim();
      if (!clean) continue;
      const alias = clean.split(/\s+as\s+/);
      const name = (alias[alias.length - 1] ?? "").trim();
      if (new RegExp(`^${JS_IDENT}$`).test(name)) names.push(name);
    }
  }
  const withoutBrace = trimmed.replace(/\{[\s\S]*?\}/g, "").replace(/,/g, " ").trim();
  const star = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(withoutBrace);
  if (star) names.push(star[1]);
  else {
    const defaultName = withoutBrace.split(/\s+/)[0];
    if (defaultName && new RegExp(`^${JS_IDENT}$`).test(defaultName) && defaultName !== "type") {
      names.push(defaultName);
    }
  }
  return names;
}

function extractJavaScript(text: string, path: string, language: string): ExtractedFile {
  const newlines = newlineIndexes(text);
  const noComments = stripComments(text, language);
  const masked = maskForStructure(text, language);
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const exportsList: string[] = [];
  const calls: ExtractedCall[] = [];
  const isJsx = /\.(jsx|tsx)$/i.test(path);

  const lineOf = (index: number) => lineAt(newlines, index);

  /* Imports */
  const importRe = new RegExp(
    `\\bimport\\s+(?:type\\s+)?([^;'"]*?)\\s+from\\s*['"]([^'"]+)['"]`,
    "g",
  );
  let match = importRe.exec(noComments);
  let guard = 0;
  while (match && guard < 200) {
    imports.push({
      specifier: match[2],
      names: parseImportNames(match[1]),
      line: lineOf(match.index),
      dynamic: false,
    });
    match = importRe.exec(noComments);
    guard += 1;
  }
  const reExportRe = new RegExp(
    `\\bexport\\s+(?:type\\s+)?([^;'"]*?)\\s+from\\s*['"]([^'"]+)['"]`,
    "g",
  );
  guard = 0;
  match = reExportRe.exec(noComments);
  while (match && guard < 60) {
    imports.push({
      specifier: match[2],
      names: parseImportNames(match[1]),
      line: lineOf(match.index),
      dynamic: false,
    });
    match = reExportRe.exec(noComments);
    guard += 1;
  }
  const sideEffectRe = /\bimport\s*['"]([^'"]+)['"]/g;
  guard = 0;
  match = sideEffectRe.exec(noComments);
  while (match && guard < 60) {
    imports.push({ specifier: match[1], names: [], line: lineOf(match.index), dynamic: false });
    match = sideEffectRe.exec(noComments);
    guard += 1;
  }
  const requireRe = /(?:^|[^.\w$])require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  guard = 0;
  match = requireRe.exec(noComments);
  while (match && guard < 120) {
    imports.push({ specifier: match[1], names: [], line: lineOf(match.index), dynamic: false });
    match = requireRe.exec(noComments);
    guard += 1;
  }
  const dynamicRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  guard = 0;
  match = dynamicRe.exec(noComments);
  while (match && guard < 40) {
    imports.push({ specifier: match[1], names: [], line: lineOf(match.index), dynamic: true });
    match = dynamicRe.exec(noComments);
    guard += 1;
  }

  /* Exports */
  const exportDeclRe = new RegExp(
    `\\bexport\\s+(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:function\\*?|class|const|let|var|interface|type|enum)\\s+(${JS_IDENT})`,
    "g",
  );
  guard = 0;
  match = exportDeclRe.exec(masked);
  while (match && guard < 120) {
    if (!exportsList.includes(match[1])) exportsList.push(match[1]);
    match = exportDeclRe.exec(masked);
    guard += 1;
  }
  const exportListRe = /\bexport\s*\{([^}]*)\}/g;
  guard = 0;
  match = exportListRe.exec(noComments);
  while (match && guard < 40) {
    for (const part of match[1].split(",")) {
      const clean = part.replace(/\btype\b/g, "").trim();
      if (!clean) continue;
      const pieces = clean.split(/\s+as\s+/);
      const name = (pieces[pieces.length - 1] ?? "").trim();
      if (name && !exportsList.includes(name)) exportsList.push(name);
    }
    match = exportListRe.exec(noComments);
    guard += 1;
  }

  /* Functions */
  const isExportedAt = (index: number) => {
    const before = masked.slice(Math.max(0, index - 40), index);
    return /\bexport\s+(?:default\s+)?(?:async\s+)?$/.test(before) || /\bexport\s*$/.test(before);
  };
  const isAsyncAt = (index: number) => /\basync\s*$/.test(masked.slice(Math.max(0, index - 12), index));

  const functionRe = new RegExp(
    `\\b(?:function\\s*\\*?\\s*(${JS_IDENT})\\s*(?:<[^>()]*>)?\\s*\\(([^)]*)\\))`,
    "g",
  );
  const seen = new Set<string>();
  guard = 0;
  match = functionRe.exec(masked);
  while (match && guard < 300) {
    const name = match[1];
    const startIndex = match.index;
    const afterParams = masked.indexOf(")", match.index + match[0].length - 1);
    let bodyOpen = -1;
    for (let cursor = afterParams + 1; cursor < Math.min(masked.length, afterParams + 240); cursor += 1) {
      if (masked[cursor] === "{") {
        bodyOpen = cursor;
        break;
      }
      if (masked[cursor] === ";") break;
    }
    const lineStart = lineOf(startIndex);
    const endIndex = bodyOpen >= 0 ? matchBrace(masked, bodyOpen) : afterParams;
    const kind: ExtractedSymbolKind =
      /^[A-Z]/.test(name) && (isJsx || /return\s*\(?\s*</.test(text.slice(bodyOpen, Math.min(text.length, bodyOpen + 800))))
        ? "component"
        : "function";
    const key = `sym:${path}#${name}@${lineStart}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind,
        name,
        lineStart,
        lineEnd: lineOf(Math.max(endIndex, startIndex)),
        exported: isExportedAt(startIndex),
        signature: cleanSignature(`${isAsyncAt(startIndex) ? "async " : ""}function ${name}(${match[2]})`),
      });
    }
    guard += 1;
    match = functionRe.exec(masked);
  }

  /* Arrow / function expressions assigned to const */
  const arrowRe = new RegExp(
    `\\b(?:const|let|var)\\s+(${JS_IDENT})\\s*(?::[^=;]+)?=\\s*(?:async\\s+)?(?:\\(([^)]*)\\)|(${JS_IDENT}))\\s*=>`,
    "g",
  );
  guard = 0;
  match = arrowRe.exec(masked);
  while (match && guard < 400) {
    const name = match[1];
    const startIndex = match.index;
    // Find the start of the statement (including `export`).
    const stmtStart = masked.lastIndexOf("\n", startIndex);
    const prefix = masked.slice(stmtStart + 1, startIndex);
    const bodyOpen = masked.indexOf("{", startIndex + match[0].length);
    const arrowEnd = masked.indexOf("\n", startIndex + match[0].length);
    const isBlock = bodyOpen !== -1 && arrowEnd !== -1 && bodyOpen < arrowEnd;
    const endIndex = isBlock ? matchBrace(masked, bodyOpen) : Math.min(masked.length - 1, (arrowEnd === -1 ? masked.length : arrowEnd) - 1);
    const slice = text.slice(startIndex, Math.min(text.length, endIndex + 1));
    const kind: ExtractedSymbolKind =
      /^[A-Z]/.test(name) && (isJsx || /return\s*\(?\s*</.test(slice))
        ? "component"
        : "function";
    const lineStart = lineOf(startIndex);
    const key = `sym:${path}#${name}@${lineStart}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind,
        name,
        lineStart,
        lineEnd: lineOf(Math.max(endIndex, startIndex)),
        exported: /\bexport\b/.test(prefix),
        signature: cleanSignature(
          `${/\basync\b/.test(masked.slice(startIndex, startIndex + match[0].length + 8)) ? "async " : ""}const ${name} = (${match[2] ?? match[3] ?? ""}) =>`,
        ),
      });
    }
    guard += 1;
    match = arrowRe.exec(masked);
  }

  /* Classes, interfaces, types */
  const classRe = new RegExp(
    `\\bclass\\s+(${JS_IDENT})(?:\\s*<[^>{]*>)?(?:\\s+extends\\s+([A-Za-z_$][\\w$.]*)(?:<[^>{]*>)?)?(?:\\s+implements\\s+([^{]+))?\\s*\\{`,
    "g",
  );
  guard = 0;
  match = classRe.exec(masked);
  while (match && guard < 120) {
    const name = match[1];
    const openIndex = match.index + match[0].length - 1;
    const closeIndex = matchBrace(masked, openIndex);
    const lineStart = lineOf(match.index);
    const key = `sym:${path}#${name}@${lineStart}`;
    if (!seen.has(key)) {
      seen.add(key);
      const impl = match[3]
        ? match[3].split(",").map((part) => part.replace(/<[^>]*>/g, "").trim().split(/\s+/)[0]).filter(Boolean)
        : undefined;
      symbols.push({
        key,
        kind: "class",
        name,
        lineStart,
        lineEnd: lineOf(closeIndex),
        exported: isExportedAt(match.index),
        signature: cleanSignature(
          `class ${name}${match[2] ? ` extends ${match[2]}` : ""}${match[3] ? ` implements ${cleanSignature(match[3])}` : ""}`,
        ),
        extendsName: match[2]?.split(".")[0],
        implementsNames: impl,
      });
      /* Methods at class-body depth 1. */
      const bodyText = masked.slice(openIndex, closeIndex + 1);
      const depths = braceDepthAt(masked, openIndex, closeIndex);
      const methodRe = new RegExp(
        `(?:^|\\n)[ \\t]*(?:(?:public|private|protected|static|readonly|override|abstract|async|get|set)\\s+)*(${JS_IDENT})\\s*(?:<[^>()]*>)?\\s*\\(([^)]*)\\)\\s*(?::[^\\n{;=]+)?\\{`,
        "g",
      );
      let methodMatch = methodRe.exec(bodyText);
      let methodGuard = 0;
      while (methodMatch && methodGuard < 80) {
        const methodName = methodMatch[1];
        const nameIndex = openIndex + methodMatch.index + methodMatch[0].indexOf(methodName);
        const relative = nameIndex - openIndex;
        if (
          !JS_KEYWORDS.has(methodName) &&
          relative >= 0 &&
          relative < depths.length &&
          depths[relative] === 1
        ) {
          const braceIndex = openIndex + methodMatch.index + methodMatch[0].lastIndexOf("{");
          const methodEnd = matchBrace(masked, braceIndex);
          const mLine = lineOf(nameIndex);
          const mKey = `sym:${path}#${name}.${methodName}@${mLine}`;
          if (!seen.has(mKey)) {
            seen.add(mKey);
            symbols.push({
              key: mKey,
              kind: "method",
              name: methodName,
              parent: name,
              lineStart: mLine,
              lineEnd: lineOf(methodEnd),
              exported: false,
              signature: cleanSignature(`${methodName}(${methodMatch[2]})`),
            });
          }
        }
        methodGuard += 1;
        methodMatch = methodRe.exec(bodyText);
      }
    }
    guard += 1;
    match = classRe.exec(masked);
  }

  const typeRe = new RegExp(
    `\\b(?:interface|type|enum)\\s+(${JS_IDENT})(?:\\s*<[^>{]*>)?(?:\\s*=\\s*[^;\\n]+)?\\s*(?:\\{|extends\\s+([^{]+)\\{)?`,
    "g",
  );
  guard = 0;
  match = typeRe.exec(masked);
  while (match && guard < 200) {
    const name = match[1];
    const lineStart = lineOf(match.index);
    const key = `sym:${path}#${name}@${lineStart}`;
    if (!seen.has(key) && !symbols.some((entry) => entry.name === name && entry.kind !== "method")) {
      seen.add(key);
      let end = lineStart;
      if (match[0].trim().endsWith("{") || /interface\s/.test(match[0])) {
        const brace = masked.indexOf("{", match.index);
        if (brace !== -1 && brace < match.index + 300) end = lineOf(matchBrace(masked, brace));
      }
      symbols.push({
        key,
        kind: "interface",
        name,
        lineStart,
        lineEnd: Math.max(lineStart, end),
        exported: isExportedAt(match.index),
        signature: cleanSignature(match[0].split("{")[0]),
      });
    }
    guard += 1;
    match = typeRe.exec(masked);
  }

  /* Next.js route handlers */
  const routeFile = /(?:^|\/)route\.(?:t|j)sx?$/.test(path) || /\/(?:pages|app)\/api\//.test(path);
  if (routeFile) {
    const handlerRe = new RegExp(
      `\\bexport\\s+(?:async\\s+)?function\\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\\b[^{]*\\{`,
      "g",
    );
    match = handlerRe.exec(masked);
    guard = 0;
    while (match && guard < 12) {
      const method = match[1];
      const brace = masked.indexOf("{", match.index);
      const end = matchBrace(masked, brace);
      const lineStart = lineOf(match.index);
      const routePath = `/${path.replace(/(?:^|\/)route\.(?:t|j)sx?$/, "").replace(/^(?:src\/)?app\/api\/?/, "").replace(/\/page$/, "")}`;
      const key = `sym:${path}#${method} ${routePath}@${lineStart}`;
      if (!seen.has(key)) {
        seen.add(key);
        symbols.push({
          key,
          kind: "route",
          name: `${method} ${routePath === "/" ? "/" : `/${routePath}`}`,
          lineStart,
          lineEnd: lineOf(end),
          exported: true,
          signature: cleanSignature(`export async function ${method}(${method === "GET" || method === "DELETE" ? "" : "request"})`),
          routePath: routePath === "/" ? "/" : `/${routePath}`,
          routeMethod: method,
        });
      }
      guard += 1;
      match = handlerRe.exec(masked);
    }
  }

  /* Express / Fastify / Koa style routes */
  const expressRe = new RegExp(
    `\\b(?:app|router|server|api|fastify)\\.(get|post|put|patch|delete|all)\\s*\\(\\s*['"](\\/[^'"]*|\\*)['"]`,
    "g",
  );
  guard = 0;
  match = expressRe.exec(noComments);
  while (match && guard < 80) {
    const method = match[1].toUpperCase();
    const routePath = match[2];
    const lineStart = lineOf(match.index);
    const key = `sym:${path}#${method} ${routePath}@${lineStart}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind: "route",
        name: `${method} ${routePath}`,
        lineStart,
        lineEnd: lineStart,
        exported: true,
        signature: cleanSignature(`${method} ${routePath}`),
        routePath,
        routeMethod: method,
      });
    }
    guard += 1;
    match = expressRe.exec(noComments);
  }

  /* NestJS decorators */
  const nestRe = /@(Get|Post|Put|Patch|Delete)\(\s*['"]([^'"]*)['"]\s*\)\s*(?:async\s+)?(\w+)\s*\(/g;
  guard = 0;
  match = nestRe.exec(noComments);
  while (match && guard < 40) {
    const method = match[1].toUpperCase();
    const routePath = match[2] || "/";
    const lineStart = lineOf(match.index);
    const key = `sym:${path}#${method} ${routePath}@${lineStart}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind: "route",
        name: `${method} ${routePath}`,
        lineStart,
        lineEnd: lineStart,
        exported: true,
        signature: cleanSignature(`${method} ${routePath} -> ${match[3]}`),
        routePath,
        routeMethod: method,
      });
    }
    guard += 1;
    match = nestRe.exec(noComments);
  }

  /* Calls */
  const callRe = new RegExp(`(${JS_IDENT})\\s*\\(`, "g");
  guard = 0;
  match = callRe.exec(masked);
  const callNames = new Set<string>();
  while (match && guard < 2600) {
    const name = match[1];
    if (!JS_KEYWORDS.has(name) && !callNames.has(`${name}@${lineOf(match.index)}`)) {
      callNames.add(`${name}@${lineOf(match.index)}`);
      calls.push({ name, line: lineOf(match.index) });
    }
    match = callRe.exec(masked);
    guard += 1;
  }

  return {
    language,
    symbols,
    imports,
    exports: exportsList,
    calls,
    envVars: resetEnvVars(JS_ENV_PATTERNS, noComments),
    hints: detectHints(noComments),
  };
}

/* ---------- Python ---------- */

function pythonBlocks(text: string, noComments: string, newlines: number[]) {
  type Block = {
    kind: "class" | "function";
    name: string;
    indent: number;
    lineStart: number;
    lineEnd: number;
    parent?: string;
    params: string;
    bases?: string[];
  };
  const lines = noComments.split("\n");
  const rawLines = text.split("\n");
  const blocks: Block[] = [];
  const stack: Block[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    while (stack.length > 0 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const classMatch = /^(?:@\w+(?:\([^)]*\))?\s*)*class\s+(\w+)\s*(?:\(([^)]*)\))?\s*:/.exec(line.trimStart());
    const defMatch = /^(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)\s*(?:->[^:]+)?\s*:/.exec(line.trimStart());
    if (classMatch) {
      const block: Block = {
        kind: "class",
        name: classMatch[1],
        indent,
        lineStart: index + 1,
        lineEnd: lines.length,
        parent: stack.length > 0 && stack[stack.length - 1].kind === "class" ? stack[stack.length - 1].name : undefined,
        params: "",
        bases: classMatch[2]
          ? classMatch[2].split(",").map((part) => part.trim().split(".").pop() ?? "").filter(Boolean)
          : undefined,
      };
      blocks.push(block);
      stack.push(block);
      continue;
    }
    if (defMatch) {
      const parent = [...stack].reverse().find((entry) => entry.kind === "class");
      const block: Block = {
        kind: "function",
        name: defMatch[1],
        indent,
        lineStart: index + 1,
        lineEnd: lines.length,
        parent: parent?.name,
        params: defMatch[2],
      };
      blocks.push(block);
      stack.push(block);
      continue;
    }
    /* Decorated routes may sit on the def line's decorators; keep raw for routes. */
    void rawLines;
  }
  /* Compute ends: next block with indent <= current indent and later line. */
  for (const block of blocks) {
    const next = blocks.find(
      (other) =>
        other !== block &&
        other.lineStart > block.lineStart &&
        other.indent <= block.indent,
    );
    block.lineEnd = next ? next.lineStart - 1 : lines.length;
  }
  return { blocks, lines };
}

function extractPython(text: string, path: string, language: string): ExtractedFile {
  const newlines = newlineIndexes(text);
  const noComments = stripComments(text, language);
  const masked = maskForStructure(text, language);
  const { blocks } = pythonBlocks(text, noComments, newlines);
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const exportsList: string[] = [];
  const calls: ExtractedCall[] = [];
  const seen = new Set<string>();

  const importRe = /^[ \t]*import[ \t]+([\w\., \t]+)$/gm;
  let match = importRe.exec(noComments);
  let guard = 0;
  while (match && guard < 120) {
    const line = lineAt(newlines, match.index);
    for (const raw of match[1].split(",")) {
      const name = raw.trim().split(/\s+as\s+/)[0].trim();
      if (!name) continue;
      imports.push({ specifier: name, names: [], line, dynamic: false });
    }
    match = importRe.exec(noComments);
    guard += 1;
  }
  const collectFrom = (re: RegExp) => {
    let local = re.exec(noComments);
    let localGuard = 0;
    while (local && localGuard < 160) {
      const specifier = local[1];
      const names = local[2]
        .split(",")
        .map((part) => part.replace(/#.*$/gm, "").trim().split(/\s+as\s+/)[0].trim())
        .filter((name) => /^\w+$/.test(name));
      imports.push({ specifier, names, line: lineAt(newlines, local.index), dynamic: false });
      local = re.exec(noComments);
      localGuard += 1;
    }
  };
  /* Multi-line parenthesized imports first. */
  collectFrom(/^[ \t]*from[ \t]+(\.*[\w\.]*)[ \t]+import[ \t]+\(([\s\S]*?)\)/gm);
  collectFrom(/^[ \t]*from[ \t]+(\.*[\w\.]*)[ \t]+import[ \t]+([^\n(#]+)/gm);

  /* __all__ */
  const allMatch = /__all__\s*=\s*[\[\(]([^\]\)]*)[\]\)]/.exec(noComments);
  if (allMatch) {
    for (const part of allMatch[1].split(",")) {
      const name = part.replace(/['"\s]/g, "");
      if (name) exportsList.push(name);
    }
  }

  /* Decorator routes */
  const rawLines = text.split("\n");
  for (const block of blocks) {
    if (block.kind === "class") {
      const key = `sym:${path}#${block.name}@${block.lineStart}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const base = block.bases?.[0];
      symbols.push({
        key,
        kind: "class",
        name: block.name,
        lineStart: block.lineStart,
        lineEnd: block.lineEnd,
        exported: !block.name.startsWith("_"),
        signature: cleanSignature(`class ${block.name}${base ? `(${base})` : ""}`),
        extendsName: base && base !== "object" ? base : undefined,
      });
      continue;
    }
    let routeMethod: string | undefined;
    let routePath: string | undefined;
    for (let cursor = block.lineStart - 2; cursor >= Math.max(0, block.lineStart - 6); cursor -= 1) {
      const decorator = /^\s*@[\w.]+\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/.exec(rawLines[cursor] ?? "");
      if (decorator) {
        routeMethod = decorator[1] === "route" ? "ROUTE" : decorator[1].toUpperCase();
        routePath = decorator[2];
        break;
      }
      if (!/^\s*@/.test(rawLines[cursor] ?? "")) break;
    }
    const kind: ExtractedSymbolKind = routeMethod
      ? "route"
      : block.parent
        ? "method"
        : block.name.startsWith("test_")
          ? "function"
          : "function";
    const key = `sym:${path}#${block.parent ? `${block.parent}.` : ""}${block.name}@${block.lineStart}`;
    if (seen.has(key)) continue;
    seen.add(key);
    symbols.push({
      key,
      kind,
      name: routeMethod ? `${routeMethod} ${routePath} -> ${block.name}` : block.name,
      parent: block.parent,
      lineStart: block.lineStart,
      lineEnd: block.lineEnd,
      exported: !block.name.startsWith("_"),
      signature: cleanSignature(`${kind === "route" ? "route " : block.parent ? "" : "def "}${block.name}(${block.params})`),
      routePath,
      routeMethod,
    });
    if (routeMethod) exportsList.push(block.name);
  }

  const callRe = /\b([A-Za-z_]\w*)\s*\(/g;
  guard = 0;
  match = callRe.exec(masked);
  while (match && guard < 1800) {
    const name = match[1];
    if (!JS_KEYWORDS.has(name)) {
      calls.push({ name, line: lineAt(newlines, match.index) });
    }
    match = callRe.exec(masked);
    guard += 1;
  }

  return {
    language,
    symbols,
    imports,
    exports: exportsList,
    calls,
    envVars: resetEnvVars(PY_ENV_PATTERNS, noComments),
    hints: detectHints(noComments),
  };
}

/* ---------- Go / Rust / Java (basic) ---------- */

function extractGo(text: string, path: string, language: string): ExtractedFile {
  const newlines = newlineIndexes(text);
  const noComments = stripComments(text, language);
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const seen = new Set<string>();
  const funcRe = /^func\s+(?:\(([^)]*)\)\s*)?(\w+)\s*\(([^)]*)\)/gm;
  let match = funcRe.exec(noComments);
  let guard = 0;
  while (match && guard < 200) {
    const receiver = match[1]?.trim().split(/\s+/).pop();
    const line = lineAt(newlines, match.index);
    const key = `sym:${path}#${receiver ? `${receiver}.` : ""}${match[2]}@${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind: receiver ? "method" : "function",
        name: match[2],
        parent: receiver,
        lineStart: line,
        lineEnd: line,
        exported: /^[A-Z]/.test(match[2]),
        signature: cleanSignature(`func ${match[2]}(${match[3]})`),
      });
    }
    guard += 1;
    match = funcRe.exec(noComments);
  }
  const typeRe = /^type\s+(\w+)\s+(struct|interface)\b/gm;
  match = typeRe.exec(noComments);
  guard = 0;
  while (match && guard < 120) {
    const line = lineAt(newlines, match.index);
    const key = `sym:${path}#${match[1]}@${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind: match[2] === "interface" ? "interface" : "class",
        name: match[1],
        lineStart: line,
        lineEnd: line,
        exported: /^[A-Z]/.test(match[1]),
        signature: `type ${match[1]} ${match[2]}`,
      });
    }
    guard += 1;
    match = typeRe.exec(noComments);
  }
  const track = imports.length;
  const single = /^import\s+(?:[\w.]+\s+)?"([^"]+)"/gm;
  match = single.exec(noComments);
  guard = 0;
  while (match && guard < 100) {
    imports.push({ specifier: match[1], names: [], line: lineAt(newlines, match.index), dynamic: false });
    guard += 1;
    match = single.exec(noComments);
  }
  const groupRe = /^import\s*\(([\s\S]*?)\)/gm;
  match = groupRe.exec(noComments);
  guard = 0;
  while (match && guard < 30) {
    const line = lineAt(newlines, match.index);
    for (const part of match[1].split("\n")) {
      const quoted = /"([^"]+)"/.exec(part);
      if (quoted) imports.push({ specifier: quoted[1], names: [], line, dynamic: false });
    }
    guard += 1;
    match = groupRe.exec(noComments);
  }
  void track;
  return {
    language,
    symbols,
    imports,
    exports: symbols.filter((entry) => entry.exported).map((entry) => entry.name),
    calls: [],
    envVars: resetEnvVars(GO_ENV_PATTERNS, noComments),
    hints: detectHints(noComments),
  };
}

function extractRust(text: string, path: string, language: string): ExtractedFile {
  const newlines = newlineIndexes(text);
  const noComments = stripComments(text, language);
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const seen = new Set<string>();
  const fnRe = /(?:^|\n)\s*(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+(\w+)(?:<[^>]*>)?\s*\(([^)]*)\)/g;
  let match = fnRe.exec(noComments);
  let guard = 0;
  while (match && guard < 260) {
    const line = lineAt(newlines, match.index);
    const key = `sym:${path}#${match[2]}@${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind: "function",
        name: match[2],
        lineStart: line,
        lineEnd: line,
        exported: Boolean(match[1]),
        signature: cleanSignature(`${match[1] ? "pub " : ""}fn ${match[2]}(${match[3]})`),
      });
    }
    guard += 1;
    match = fnRe.exec(noComments);
  }
  const typeRe = /(?:^|\n)\s*(pub(?:\([^)]*\))?\s+)?(struct|enum|trait)\s+(\w+)/g;
  match = typeRe.exec(noComments);
  guard = 0;
  while (match && guard < 140) {
    const line = lineAt(newlines, match.index);
    const key = `sym:${path}#${match[3]}@${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push({
        key,
        kind: match[2] === "trait" ? "interface" : "class",
        name: match[3],
        lineStart: line,
        lineEnd: line,
        exported: Boolean(match[1]),
        signature: `${match[2]} ${match[3]}`,
      });
    }
    guard += 1;
    match = typeRe.exec(noComments);
  }
  const useRe = /^\s*use\s+([^;]+);/gm;
  match = useRe.exec(noComments);
  guard = 0;
  while (match && guard < 120) {
    const crate = match[1].trim().split("::")[0];
    if (crate && crate !== "crate" && crate !== "self" && crate !== "super" && crate !== "std") {
      imports.push({ specifier: crate, names: [], line: lineAt(newlines, match.index), dynamic: false });
    }
    guard += 1;
    match = useRe.exec(noComments);
  }
  const modRe = /^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm;
  match = modRe.exec(noComments);
  guard = 0;
  while (match && guard < 80) {
    imports.push({ specifier: `./${match[1]}`, names: [], line: lineAt(newlines, match.index), dynamic: false });
    guard += 1;
    match = modRe.exec(noComments);
  }
  return {
    language,
    symbols,
    imports,
    exports: symbols.filter((entry) => entry.exported).map((entry) => entry.name),
    calls: [],
    envVars: resetEnvVars(RS_ENV_PATTERNS, noComments),
    hints: detectHints(noComments),
  };
}

function extractJava(text: string, path: string, language: string): ExtractedFile {
  const newlines = newlineIndexes(text);
  const noComments = stripComments(text, language);
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const seen = new Set<string>();
  const classRe = /\b(?:public\s+|protected\s+|private\s+)?(?:abstract\s+|final\s+)?(?:class|interface|enum|record)\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([^{]+))?/g;
  let match = classRe.exec(noComments);
  let guard = 0;
  while (match && guard < 120) {
    const line = lineAt(newlines, match.index);
    const key = `sym:${path}#${match[1]}@${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      const isInterface = /\binterface\b/.test(match[0]);
      symbols.push({
        key,
        kind: isInterface ? "interface" : "class",
        name: match[1],
        lineStart: line,
        lineEnd: line,
        exported: /\bpublic\b/.test(match[0]),
        extendsName: match[2],
        signature: cleanSignature(match[0]),
      });
    }
    guard += 1;
    match = classRe.exec(noComments);
  }
  const methodRe = /(?:public|protected|private)\s+(?:static\s+|final\s+|abstract\s+|synchronized\s+)*[\w<>\[\],.?\s]+\s+(\w+)\s*\(([^)]*)\)/g;
  match = methodRe.exec(noComments);
  guard = 0;
  while (match && guard < 260) {
    if (!["if", "for", "while", "switch", "catch", "new"].includes(match[1])) {
      const line = lineAt(newlines, match.index);
      const key = `sym:${path}#${match[1]}@${line}`;
      if (!seen.has(key) && !symbols.some((entry) => entry.name === match![1] && entry.kind === "class")) {
        seen.add(key);
        symbols.push({
          key,
          kind: "method",
          name: match[1],
          lineStart: line,
          lineEnd: line,
          exported: /\bpublic\b/.test(match[0]),
          signature: cleanSignature(`${match[1]}(${match[2]})`),
        });
      }
    }
    guard += 1;
    match = methodRe.exec(noComments);
  }
  const importRe = /^\s*import\s+(?:static\s+)?([\w.*]+)\s*;/gm;
  match = importRe.exec(noComments);
  guard = 0;
  while (match && guard < 140) {
    imports.push({ specifier: match[1], names: [], line: lineAt(newlines, match.index), dynamic: false });
    guard += 1;
    match = importRe.exec(noComments);
  }
  return {
    language,
    symbols,
    imports,
    exports: symbols.filter((entry) => entry.exported).map((entry) => entry.name),
    calls: [],
    envVars: [],
    hints: detectHints(noComments),
  };
}

/** Main entry: extract structure from one source file. Never throws. */
export function extractFile(
  path: string,
  text: string,
  language: string,
): ExtractedFile {
  try {
    if (language === "TypeScript" || language === "JavaScript") {
      return extractJavaScript(text, path, language);
    }
    if (language === "Python") return extractPython(text, path, language);
    if (language === "Go") return extractGo(text, path, language);
    if (language === "Rust") return extractRust(text, path, language);
    if (language === "Java") return extractJava(text, path, language);
  } catch {
    /* Fall back to file-level below. */
  }
  return {
    language,
    symbols: [],
    imports: [],
    exports: [],
    calls: [],
    envVars: [],
    hints: detectHints(stripComments(text, language)),
    limitation: "No symbol parser for this language. The file appears as a file-level node.",
  };
}

/** Find the smallest enclosing symbol for a line (for call attribution). */
export function enclosingSymbol(
  symbols: ExtractedSymbol[],
  line: number,
): ExtractedSymbol | undefined {
  let best: ExtractedSymbol | undefined;
  let bestSpan = Number.MAX_SAFE_INTEGER;
  for (const symbol of symbols) {
    if (symbol.kind === "interface") continue;
    if (line >= symbol.lineStart && line <= symbol.lineEnd) {
      const span = symbol.lineEnd - symbol.lineStart;
      if (span < bestSpan) {
        best = symbol;
        bestSpan = span;
      }
    }
  }
  return best;
}
