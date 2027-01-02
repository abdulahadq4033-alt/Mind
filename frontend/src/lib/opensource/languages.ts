import type { FileKind } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Language and file classification                                    */
/* ------------------------------------------------------------------ */

export const LANGUAGE_BY_EXT: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".mts": "TypeScript",
  ".cts": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".py": "Python",
  ".pyi": "Python",
  ".go": "Go",
  ".rs": "Rust",
  ".java": "Java",
  ".kt": "Kotlin",
  ".kts": "Kotlin",
  ".rb": "Ruby",
  ".php": "PHP",
  ".cs": "C#",
  ".c": "C",
  ".h": "C",
  ".cpp": "C++",
  ".cc": "C++",
  ".hpp": "C++",
  ".swift": "Swift",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".scala": "Scala",
  ".dart": "Dart",
  ".lua": "Lua",
  ".sh": "Shell",
  ".bash": "Shell",
  ".zsh": "Shell",
  ".ps1": "PowerShell",
  ".sql": "SQL",
  ".prisma": "Prisma",
  ".graphql": "GraphQL",
  ".gql": "GraphQL",
  ".proto": "Protobuf",
  ".css": "CSS",
  ".scss": "SCSS",
  ".less": "Less",
  ".html": "HTML",
  ".htm": "HTML",
  ".md": "Markdown",
  ".mdx": "Markdown",
  ".rst": "reStructuredText",
  ".txt": "Text",
  ".json": "JSON",
  ".jsonc": "JSON",
  ".yml": "YAML",
  ".yaml": "YAML",
  ".toml": "TOML",
  ".ini": "INI",
  ".cfg": "Config",
  ".xml": "XML",
  ".svg": "SVG",
  ".env": "Environment",
};

/** Languages that get symbol-level analysis (functions, classes, routes). */
export const SYMBOL_LANGUAGES = new Set([
  "TypeScript",
  "JavaScript",
  "Python",
  "Go",
  "Rust",
  "Java",
]);

/** Languages that are recognized code but only receive file-level nodes. */
export const FILE_ONLY_CODE_LANGUAGES = new Set([
  "Kotlin",
  "Ruby",
  "PHP",
  "C#",
  "C",
  "C++",
  "Swift",
  "Vue",
  "Svelte",
  "Scala",
  "Dart",
  "Lua",
  "Shell",
  "PowerShell",
  "SQL",
  "Prisma",
  "GraphQL",
  "Protobuf",
]);

export const CONFIG_LANGUAGES = new Set([
  "JSON",
  "YAML",
  "TOML",
  "INI",
  "Config",
  "XML",
  "Environment",
]);

const BINARY_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "tiff", "psd", "ai",
  "woff", "woff2", "ttf", "otf", "eot", "mp3", "mp4", "wav", "ogg", "mov",
  "avi", "webm", "pdf", "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "jar",
  "war", "class", "so", "dll", "dylib", "exe", "bin", "o", "a", "pyc", "wasm",
  "sqlite", "db", "lockb", "node", "map", "snap", "parquet", "onnx", "pt",
  "pth", "ckpt", "safetensors", "h5", "pb", "tflite", "dmg", "iso", "deb", "rpm",
]);

export function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const lower = base.toLowerCase();
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) return ".dockerfile";
  if (lower === "makefile" || lower === "gnumakefile") return ".makefile";
  if (lower.startsWith(".env")) return ".env";
  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return "";
  return lower.slice(dot);
}

export function isBinaryPath(path: string): boolean {
  const ext = extensionOf(path).replace(/^\./, "");
  return BINARY_EXTENSIONS.has(ext);
}

export function languageForPath(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const ext = extensionOf(path);
  if (ext === ".env") return "Environment";
  if (ext === ".dockerfile") return "Dockerfile";
  if (ext === ".makefile") return "Makefile";
  if (base === "license" || base.startsWith("license.") || base === "copying") {
    return "Text";
  }
  return LANGUAGE_BY_EXT[ext] ?? "Other";
}

export function isCodeLanguage(language: string): boolean {
  return SYMBOL_LANGUAGES.has(language) || FILE_ONLY_CODE_LANGUAGES.has(language);
}

const TEST_PATH_RE =
  /(^|\/)(__tests__|__test__|tests?|specs?|e2e|integration-tests?)(\/|$)|\.(test|spec)\.[a-z0-9]+$|(^|\/)(test_[^/]+|[^/]+_test)\.(py|go|rb|rs)$/i;

export function isTestPath(path: string): boolean {
  return TEST_PATH_RE.test(path);
}

const DOC_BASENAMES = /^(readme|changelog|changes|contributing|history|authors|code_of_conduct|security|support|governance|notice)(\.[a-z0-9]+)?$/i;

export function isDocumentationPath(path: string, language: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1);
  if (DOC_BASENAMES.test(base)) return true;
  if (path.startsWith("docs/") || path.startsWith("doc/") || path.startsWith("documentation/")) {
    return language === "Markdown" || language === "reStructuredText" || language === "Text" || language === "HTML";
  }
  return language === "Markdown" || language === "reStructuredText";
}

export function isManifestPath(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  return (
    base === "package.json" ||
    base === "requirements.txt" ||
    base === "requirements-dev.txt" ||
    base === "pyproject.toml" ||
    base === "pipfile" ||
    base === "setup.py" ||
    base === "setup.cfg" ||
    base === "go.mod" ||
    base === "cargo.toml" ||
    base === "composer.json" ||
    base === "gemfile" ||
    base === "pom.xml" ||
    base === "build.gradle" ||
    base === "build.gradle.kts"
  );
}

export function isLicensePath(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (!/^(licen[cs]e|copying|unlicense|notice)(\.(md|txt|rst))?$/.test(base)) {
    return false;
  }
  return path.split("/").length <= 3;
}

export function isWorkflowPath(path: string): boolean {
  return /^\.github\/workflows\/.+\.ya?ml$/i.test(path);
}

export function fileKindFor(path: string, language: string): FileKind {
  if (isLicensePath(path)) return "license";
  if (isManifestPath(path)) return "manifest";
  if (isWorkflowPath(path)) return "workflow";
  if (isTestPath(path) && isCodeLanguage(language)) return "test";
  if (isCodeLanguage(language)) return "code";
  if (language === "Dockerfile" || language === "Makefile" || CONFIG_LANGUAGES.has(language)) {
    return "config";
  }
  if (isDocumentationPath(path, language)) return "docs";
  return "other";
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".parcel-cache",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".venv",
  "venv",
  "env",
  "site-packages",
  "__pycache__",
  "dist",
  "build",
  "out",
  "coverage",
  ".nyc_output",
  "vendor",
  "third_party",
  "third-party",
  "target",
  "bin",
  "obj",
  "Pods",
  "DerivedData",
  "bower_components",
  "jspm_packages",
  ".idea",
  ".vscode",
  "tmp",
  "temp",
]);

export function isSkippedDirPath(path: string): boolean {
  const parts = path.split("/");
  for (let index = 0; index < parts.length - 1; index += 1) {
    if (SKIP_DIRS.has(parts[index])) return true;
  }
  return false;
}

const GENERATED_FILE_RE =
  /\.min\.(js|css)$|\.bundle\.js$|^dist\/|\.d\.ts$|\.snap$|^package-lock\.json$|^yarn\.lock$|^pnpm-lock\.yaml$|^poetry\.lock$|^cargo\.lock$/i;

export function isGeneratedPath(path: string): boolean {
  return GENERATED_FILE_RE.test(path);
}
