import { promises as dns } from "node:dns";
import { inflateRawSync, inflateSync } from "node:zlib";
import { makeId } from "@/lib/seed";
import {
  downloadTarball,
  fetchRepository,
  parseRepoInput,
  resolveCommit,
  GitHubError,
} from "@/lib/opensource/github";
import { extractTarGz, looksBinary } from "@/lib/opensource/tar";
import { detectLicense } from "@/lib/opensource/license";
import type { LicenseInfo } from "@/lib/opensource/types";
import type {
  DesignAsset,
  DesignComponent,
  DesignComponentProp,
  DesignEvidence,
  DesignImportKind,
  DesignInteraction,
  DesignNavigationItem,
  DesignPage,
  DesignPreview,
  DesignRecord,
  DesignRequirements,
  DesignSecurityFinding,
  DesignSourceInfo,
  DesignSpec,
  DesignToken,
  DesignTokenKind,
} from "@/lib/design/types";

/* ------------------------------------------------------------------ */
/* Design Importer — deterministic extraction pipeline.                */
/* Import Source -> Extract -> Analyse -> DesignSpec.                  */
/* Everything here is static: no imported script or binary is run.     */
/* ------------------------------------------------------------------ */

export class DesignImportError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "DesignImportError";
    this.status = status;
  }
}

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_DOC_BYTES = 512 * 1024;
export const MAX_ZIP_BYTES = 40 * 1024 * 1024;
const MAX_ZIP_FILES = 700;
const MAX_ZIP_ENTRY_BYTES = 1024 * 1024;
const MAX_ZIP_TOTAL = 48 * 1024 * 1024;
const MAX_SOURCE_FILES = 140;
const MAX_SOURCE_FILE_CHARS = 90_000;
const MAX_SOURCE_TOTAL_CHARS = 900_000;

export type ImportInput = {
  projectId: string;
  userId: string;
  kind: DesignImportKind;
  name?: string;
  fileName?: string;
  mime?: string;
  dataBase64?: string;
  text?: string;
  url?: string;
  note?: string;
};

export type ExtractedDesign = {
  record: DesignRecord;
  assets: Array<{ name: string; data: Buffer }>;
};

type SpecMeta = {
  name: string;
  summary: string;
  source: DesignSourceInfo;
};

const TEXT = (value: string, max = 400) =>
  value.replace(/\s+/g, " ").trim().slice(0, max);

function slug(value: string, fallback = "item"): string {
  const out = value
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return out || fallback;
}

function titleCase(value: string): string {
  return value
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
}

function emptyRequirements(): DesignRequirements {
  return { framework: null, styling: [], packages: [], fonts: [], runtime: null };
}

function emptyLicense(): LicenseInfo {
  return detectLicense({ filePath: null, text: "", githubSpdx: null, githubName: null });
}

function normalizeSpec(
  meta: SpecMeta,
  parts: {
    tokens: DesignToken[];
    pages: DesignPage[];
    components: DesignComponent[];
    assets: DesignAsset[];
    navigation: DesignNavigationItem[];
    breakpoints: DesignSpec["breakpoints"];
    interactions: DesignInteraction[];
    accessibility: string[];
    requirements: DesignRequirements;
    assumptions: DesignSpec["assumptions"];
    notes: string[];
  },
): DesignSpec {
  const tokens = parts.tokens.slice(0, 120);
  const pages = parts.pages.slice(0, 24);
  const components = parts.components.slice(0, 48);
  let observed = 0;
  let inferred = 0;
  let proposed = 0;
  const bump = (evidence: DesignEvidence) => {
    if (evidence === "observed") observed += 1;
    else if (evidence === "inferred") inferred += 1;
    else proposed += 1;
  };
  tokens.forEach((entry) => bump(entry.evidence));
  pages.forEach((entry) => bump(entry.evidence));
  components.forEach((entry) => bump(entry.evidence));
  parts.navigation.forEach((entry) => bump(entry.evidence));
  parts.interactions.forEach((entry) => bump(entry.evidence));
  const total = observed + inferred + proposed;
  const ratio = total > 0 ? observed / total : 0;
  const overall = total === 0 ? "low" : ratio >= 0.65 ? "high" : ratio >= 0.35 ? "medium" : "low";
  const notes = [...parts.notes];
  if (inferred > 0) {
    notes.push(`${inferred} detail${inferred === 1 ? " is" : "s are"} inferred from heuristics and need confirmation.`);
  }
  if (proposed > 0) {
    notes.push(`${proposed} detail${proposed === 1 ? " is" : "s are"} proposed from the design idea, not observed in a source.`);
  }
  if (tokens.length === 0) notes.push("No color or typography tokens were found in the source.");
  return {
    id: `spec-${slug(meta.name, "design")}`,
    name: meta.name,
    summary: meta.summary,
    tokens,
    pages,
    components,
    assets: parts.assets.slice(0, 60),
    navigation: parts.navigation.slice(0, 24),
    breakpoints: parts.breakpoints.slice(0, 8),
    interactions: parts.interactions.slice(0, 24),
    accessibility: [...new Set(parts.accessibility)].slice(0, 16),
    requirements: parts.requirements,
    source: meta.source,
    confidence: {
      overall,
      observed,
      inferred,
      proposed,
      notes,
    },
    assumptions: parts.assumptions.slice(0, 14),
    analysisNotes: notes.slice(0, 14),
  };
}

/* ---------- Shared token extraction ---------- */

const HEX_RE = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

function expandHex(hex: string): string {
  const clean = hex.toUpperCase();
  if (clean.length === 4) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean.slice(0, 7);
}

function colorTokens(
  colors: Array<{ value: string; source?: string; name?: string; evidence: DesignEvidence }>,
  prefix = "color",
): DesignToken[] {
  const seen = new Set<string>();
  const out: DesignToken[] = [];
  for (const entry of colors) {
    const value = expandHex(entry.value);
    if (seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push({
      id: `tok-${slug(entry.name ?? `${prefix}-${value}`)}`,
      kind: "color",
      name: entry.name ?? `${prefix}-${value.slice(1).toLowerCase()}`,
      value,
      evidence: entry.evidence,
      confidence: entry.evidence === "observed" ? "high" : entry.evidence === "inferred" ? "medium" : "low",
      source: entry.source,
    });
  }
  return out;
}

function tokenKindForVar(name: string, value: string): DesignTokenKind {
  const n = name.toLowerCase();
  if (/color|bg|background|text|border|surface|accent|primary|secondary|muted|danger|success|warning|ring/.test(n) || /^#|rgb|hsl/.test(value.trim())) return "color";
  if (/font|family|text-/.test(n) || /px serif|sans-serif|monospace|inter|system-ui/.test(value)) return "font";
  if (/radius|rounded/.test(n)) return "radius";
  if (/shadow|elevation/.test(n)) return "shadow";
  if (/space|gap|padding|margin/.test(n)) return "spacing";
  if (/breakpoint|screen|bp-/.test(n)) return "breakpoint";
  return "size";
}

function parseCssVariables(css: string, source: string): DesignToken[] {
  const out: DesignToken[] = [];
  const re = /(--[a-zA-Z0-9-_]+)\s*:\s*([^;}{]+);/g;
  let match: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((match = re.exec(css)) && out.length < 70) {
    const name = match[1];
    const value = TEXT(match[2], 80);
    if (!value || value.startsWith("var(") || seen.has(name)) continue;
    seen.add(name);
    const kind = tokenKindForVar(name, value);
    out.push({
      id: `tok-${slug(name)}`,
      kind,
      name,
      value,
      evidence: "observed",
      confidence: "high",
      source,
    });
  }
  return out;
}

const FONT_STACKS = [
  "Inter", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "DM Sans", "Manrope",
  "Space Grotesk", "IBM Plex Sans", "IBM Plex Mono", "JetBrains Mono", "Fira Code", "Geist",
  "Playfair Display", "Merriweather", "Source Sans 3", "Nunito", "Work Sans", "Outfit",
  "system-ui", "ui-sans-serif", "ui-monospace", "Georgia", "Helvetica", "Arial",
];

function fontsIn(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();
  for (const font of FONT_STACKS) {
    if (lower.includes(font.toLowerCase())) found.add(font);
  }
  const gf = /fonts\.googleapis\.com\/css2?\?([^"'\s)]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = gf.exec(text))) {
    const families = match[1].match(/family=([^&:]+)/gi) ?? [];
    for (const entry of families) {
      const name = decodeURIComponent(entry.replace(/^family=/i, "").replace(/\+/g, " "));
      if (name) found.add(name.slice(0, 40));
    }
  }
  return [...found].slice(0, 8);
}

function fontTokens(fonts: string[], evidence: DesignEvidence, source?: string): DesignToken[] {
  return fonts.map((font) => ({
    id: `tok-font-${slug(font)}`,
    kind: "font" as DesignTokenKind,
    name: `font-${slug(font)}`,
    value: font,
    evidence,
    confidence: evidence === "observed" ? "high" : evidence === "inferred" ? "medium" : "low",
    source,
  }));
}

function spacingTokensFromText(text: string): DesignToken[] {
  const out: DesignToken[] = [];
  const seen = new Set<string>();
  const re = /(?:padding|margin|gap|spacing|space)[^#\n]{0,30}?(\d+(?:\.\d+)?(?:px|rem|em))/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) && out.length < 12) {
    const value = match[1];
    if (seen.has(value)) continue;
    seen.add(value);
    out.push({
      id: `tok-space-${slug(value)}`,
      kind: "spacing",
      name: `space-${slug(value)}`,
      value,
      evidence: "observed",
      confidence: "high",
    });
  }
  return out;
}

function radiusTokensFromText(text: string): DesignToken[] {
  const out: DesignToken[] = [];
  const seen = new Set<string>();
  const re = /(?:border-radius|radius)\s*[:=]?\s*(\d+(?:\.\d+)?(?:px|rem)|0|full)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) && out.length < 8) {
    const value = match[1];
    if (seen.has(value)) continue;
    seen.add(value);
    out.push({
      id: `tok-radius-${slug(value)}`,
      kind: "radius",
      name: `radius-${slug(value)}`,
      value,
      evidence: "observed",
      confidence: "high",
    });
  }
  return out;
}

function makeComponent(input: {
  name: string;
  kind?: string;
  role?: string;
  description?: string;
  pageId?: string;
  parentId?: string;
  evidence: DesignEvidence;
  confidence?: "high" | "medium" | "low";
  props?: DesignComponentProp[];
  variants?: string[];
  tokenIds?: string[];
  sourcePath?: string;
  lineStart?: number;
  excerpt?: string;
}): DesignComponent {
  return {
    id: `cmp-${slug(input.name, "component")}-${Math.random().toString(36).slice(2, 6)}`,
    name: titleCase(input.name),
    kind: input.kind ?? "component",
    role: input.role ?? "UI component",
    description: input.description ?? "",
    pageId: input.pageId,
    parentId: input.parentId,
    evidence: input.evidence,
    confidence: input.confidence ?? (input.evidence === "observed" ? "high" : input.evidence === "inferred" ? "medium" : "low"),
    props: input.props ?? [],
    variants: input.variants ?? [],
    tokenIds: input.tokenIds ?? [],
    sourcePath: input.sourcePath,
    lineStart: input.lineStart,
    excerpt: input.excerpt?.slice(0, 600),
  };
}

/* ---------- Security ---------- */

const SECRET_RULES: Array<{ title: string; re: RegExp }> = [
  { title: "Possible private key", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { title: "Possible AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { title: "Possible API secret key", re: /\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/ },
  { title: "Possible hard-coded password", re: /(?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["'][^"'\s]{8,}["']/i },
];

function scanSecrets(
  files: Array<{ path: string; text: string }>,
): DesignSecurityFinding[] {
  const findings: DesignSecurityFinding[] = [];
  for (const file of files) {
    if (/\.env(?:\.|$)/i.test(file.path) && !/\.env\.example$/i.test(file.path)) {
      findings.push({
        level: "warning",
        title: "Environment file was not imported",
        detail: "Environment files can hold credentials. Mind did not copy this file into the design analysis.",
        file: file.path,
      });
    }
    for (const rule of SECRET_RULES) {
      if (rule.re.test(file.text)) {
        findings.push({
          level: "high",
          title: rule.title,
          detail: "The file appears to contain a credential. The value is redacted and was not stored. Rotate it if it is real.",
          file: file.path,
        });
        break;
      }
    }
    if (file.path === "package.json" && /"(?:pre|post)?install"\s*:/.test(file.text)) {
      findings.push({
        level: "warning",
        title: "Package install script detected",
        detail: "The manifest declares an install script. Mind does not run npm scripts during analysis. Review it before you run npm install.",
        file: file.path,
      });
    }
    if (findings.length >= 20) break;
  }
  return findings;
}

function redactSecrets(text: string): string {
  let output = text;
  for (const rule of SECRET_RULES) {
    output = output.replace(new RegExp(rule.re.source, "gi"), "[redacted]");
  }
  return output;
}

/* ---------- Markdown / plain text spec ---------- */

export function parseMarkdownSpec(text: string, meta: SpecMeta): {
  spec: DesignSpec;
  security: DesignSecurityFinding[];
} {
  const clean = text.slice(0, MAX_DOC_BYTES);
  const colors: Array<{ value: string; evidence: DesignEvidence; name?: string }> = [];
  const colorNameRe = /(?:^|\n)\s*[-*]?\s*(?:color|colour|accent|background|surface|text|primary|secondary|border|muted|danger|success|warning|brand|neutral)[a-z0-9 _-]*[:\s]+[^\n#]*?(#[0-9a-fA-F]{3,8})/gi;
  let match: RegExpExecArray | null;
  while ((match = colorNameRe.exec(clean)) && colors.length < 40) {
    const line = clean.slice(Math.max(0, match.index), match.index + 90).split("\n").pop() ?? "";
    const nameMatch = /^[-*\s]*([A-Za-z0-9 _-]{2,30}?)[:\s=]/.exec(line.trim());
    colors.push({
      value: match[1],
      evidence: "observed",
      name: nameMatch ? slug(nameMatch[1]) : undefined,
    });
  }
  const allHex = clean.match(HEX_RE) ?? [];
  for (const hex of allHex.slice(0, 24)) colors.push({ value: hex, evidence: "observed" });

  const fonts = fontsIn(clean);
  const tokens: DesignToken[] = [
    ...colorTokens(colors),
    ...fontTokens(fonts, "observed"),
    ...spacingTokensFromText(clean),
    ...radiusTokensFromText(clean),
  ];
  /* Font sizes, line heights, shadows */
  const sizeRe = /(?:font-size|text-size)[:\s]+(\d+(?:\.\d+)?(?:px|rem|em))/gi;
  const sizes = new Set<string>();
  while ((match = sizeRe.exec(clean)) && sizes.size < 10) {
    const value = match[1];
    if (sizes.has(value)) continue;
    sizes.add(value);
    tokens.push({
      id: `tok-size-${slug(value)}`,
      kind: "size",
      name: `text-${slug(value)}`,
      value,
      evidence: "observed",
      confidence: "high",
    });
  }
  const shadowRe = /(?:box-shadow|shadow)[:\s]+([^\n;]{4,80})/gi;
  let shadowCount = 0;
  while ((match = shadowRe.exec(clean)) && shadowCount < 5) {
    const value = TEXT(match[1], 80);
    if (!value || value.startsWith(":")) continue;
    shadowCount += 1;
    tokens.push({
      id: `tok-shadow-${shadowCount}`,
      kind: "shadow",
      name: `shadow-${shadowCount}`,
      value,
      evidence: "observed",
      confidence: "high",
    });
  }

  /* Headings -> pages and components */
  const headings: string[] = [];
  const headingRe = /^#{1,4}\s+(.+)$/gm;
  while ((match = headingRe.exec(clean)) && headings.length < 40) {
    headings.push(TEXT(match[1], 70));
  }
  const pages: DesignPage[] = [];
  const components: DesignComponent[] = [];
  const navigation: DesignNavigationItem[] = [];
  const interactions: DesignInteraction[] = [];
  const breakpoints: DesignSpec["breakpoints"] = [];
  const accessibility: string[] = [];
  const seenPage = new Set<string>();

  const pageWords = /page|screen|view|dashboard|login|sign in|sign up|settings|profile|home|landing|checkout|onboarding/i;
  for (const heading of headings) {
    if (pageWords.test(heading) && !/component|button|card|nav|modal|token|typograph|color|spacing|accessib/i.test(heading)) {
      const key = heading.toLowerCase();
      if (seenPage.has(key)) continue;
      seenPage.add(key);
      pages.push({
        id: `page-${slug(heading)}`,
        name: titleCase(heading.replace(/\bpage\b/i, "").trim() || heading),
        route: `/${slug(heading.replace(/\bpage\b/i, ""))}`,
        layout: "Specified in the design document",
        description: `Page section from the imported document: ${heading}.`,
        evidence: "observed",
      });
    } else {
      const kind = /button/i.test(heading) ? "button"
        : /card/i.test(heading) ? "card"
        : /nav|sidebar|menu|header/i.test(heading) ? "navigation"
        : /input|form|field/i.test(heading) ? "form"
        : /modal|dialog/i.test(heading) ? "modal"
        : /table|list/i.test(heading) ? "data-display"
        : "component";
      components.push(
        makeComponent({
          name: heading.replace(/\b(components?|specifications?|rules?)\b/gi, "").trim() || heading,
          kind,
          role: `Defined by the "${heading}" section of the design document`,
          description: `The document specifies this ${kind}. See the imported specification for exact details.`,
          evidence: "observed",
          confidence: "medium",
        }),
      );
    }
  }
  const navRe = /(?:^|\n)\s*[-*]?\s*(?:nav(?:igation)?|menu|link)[^\n:]*[:\-]\s*([^\n]+)/gi;
  while ((match = navRe.exec(clean)) && navigation.length < 16) {
    for (const piece of match[1].split(/[,;|]/)) {
      const label = TEXT(piece.replace(/\(.*?\)/g, "").replace(/[-–>]+/g, ""), 40);
      if (!label || label.length < 2) continue;
      navigation.push({
        label,
        target: `/${slug(label)}`,
        kind: "link",
        evidence: "observed",
      });
    }
  }
  const intRe = /(?:hover|focus|active|click|transition|animate|loading|disabled)[^\n.]{4,140}/gi;
  while ((match = intRe.exec(clean)) && interactions.length < 14) {
    const line = TEXT(match[0], 140);
    interactions.push({
      name: line.split(/[:\-]/)[0].trim().slice(0, 40) || "Interaction",
      trigger: /hover/i.test(line) ? "hover" : /focus/i.test(line) ? "focus" : /click/i.test(line) ? "click" : "state change",
      behavior: line,
      evidence: "observed",
    });
  }
  const bpRe = /(\d{3,4})\s*px|\b(mobile|tablet|desktop|sm|md|lg|xl)\b[^\n]{0,80}(breakpoint|responsive)/gi;
  while ((match = bpRe.exec(clean)) && breakpoints.length < 6) {
    const width = match[1] ? `${match[1]}px` : match[2].toLowerCase() === "mobile" ? "480px" : match[2].toLowerCase() === "tablet" ? "768px" : "1024px";
    if (breakpoints.some((bp) => bp.width === width)) continue;
    breakpoints.push({
      name: match[2] ? titleCase(match[2]) : `Breakpoint ${width}`,
      width,
      behavior: "Defined in the imported design document.",
      evidence: "observed",
    });
  }
  const lines = clean.split(/\n+/);
  for (const line of lines) {
    if (/accessib|aria|contrast|keyboard|focus|screen reader|wcag/i.test(line)) {
      accessibility.push(TEXT(line.replace(/^[-*#\s]+/, ""), 160));
      if (accessibility.length >= 8) break;
    }
  }
  const frameworkMatch = /\b(react|next\.?js|vue|svelte|angular|vite|html|css|tailwind)\b/i.exec(clean);
  const requirements: DesignRequirements = {
    framework: frameworkMatch ? frameworkMatch[1] : null,
    styling: /tailwind/i.test(clean) ? ["Tailwind CSS"] : /css modules/i.test(clean) ? ["CSS Modules"] : /scss|sass/i.test(clean) ? ["Sass"] : /css/i.test(clean) ? ["CSS"] : [],
    packages: /lucide/i.test(clean) ? [{ name: "lucide-react", reason: "Icon library named in the document" }] : [],
    fonts,
    runtime: /react|next/i.test(clean) ? "Node.js" : null,
  };
  const assumptions: DesignSpec["assumptions"] = [];
  if (pages.length === 0) {
    pages.push({
      id: "page-main",
      name: meta.name,
      route: "/",
      layout: "Derived from the document structure",
      description: "The document does not name separate pages. This single page holds the described interface.",
      evidence: "inferred",
    });
    assumptions.push({ text: "The design document describes one page. It does not name separate pages.", evidence: "inferred" });
  }
  if (components.length === 0) {
    assumptions.push({ text: "No explicit component sections were found. Components can be derived from the pages during integration.", evidence: "inferred" });
  }
  const spec = normalizeSpec(meta, {
    tokens,
    pages,
    components,
    assets: [],
    navigation,
    breakpoints,
    interactions,
    accessibility,
    requirements,
    assumptions,
    notes: [
      `Parsed ${clean.split(/\n/).length} lines of design text.`,
      "Values come from the document text. Layout and responsive details are only known where the document states them.",
    ],
  });
  const security = scanSecrets([{ path: meta.source.filename ?? "design.md", text: redactSecrets(clean) }]);
  return { spec, security };
}

/* ---------- Idea (text) ---------- */

export function parseIdeaSpec(text: string, meta: SpecMeta): { spec: DesignSpec; security: DesignSecurityFinding[] } {
  const clean = text.slice(0, 8000);
  const lower = clean.toLowerCase();
  const colors: Array<{ value: string; evidence: DesignEvidence; name?: string }> = [];
  const explicit = clean.match(HEX_RE) ?? [];
  for (const hex of explicit.slice(0, 16)) colors.push({ value: hex, evidence: "observed" });
  const isDark = /dark|black|charcoal|night/.test(lower);
  const isLight = /light|white|bright/.test(lower);
  if (isDark) {
    colors.push({ value: "#0b0b0d", name: "background", evidence: "proposed" });
    colors.push({ value: "#16161a", name: "surface", evidence: "proposed" });
    colors.push({ value: "#f5f5f2", name: "foreground", evidence: "proposed" });
    colors.push({ value: "#9a9a95", name: "muted", evidence: "proposed" });
  } else if (isLight) {
    colors.push({ value: "#ffffff", name: "background", evidence: "proposed" });
    colors.push({ value: "#f4f4f1", name: "surface", evidence: "proposed" });
    colors.push({ value: "#141416", name: "foreground", evidence: "proposed" });
    colors.push({ value: "#6b6b66", name: "muted", evidence: "proposed" });
  }
  const accent = /\b(blue|green|red|orange|purple|violet|teal|amber|yellow)\b/i.exec(clean);
  if (accent) {
    const map: Record<string, string> = { blue: "#3b82f6", green: "#22c55e", red: "#ef4444", orange: "#f97316", purple: "#a855f7", violet: "#8b5cf6", teal: "#14b8a6", amber: "#f59e0b", yellow: "#eab308" };
    colors.push({ value: map[accent[1].toLowerCase()], name: "accent", evidence: "proposed" });
  } else {
    colors.push({ value: "#6366f1", name: "accent", evidence: "proposed" });
  }
  const fonts = fontsIn(clean);
  if (fonts.length === 0) fonts.push("Inter");
  const tokens: DesignToken[] = [...colorTokens(colors)];
  for (const font of fonts) {
    tokens.push({ id: `tok-font-${slug(font)}`, kind: "font", name: `font-${slug(font)}`, value: font, evidence: fontsIn(clean).includes(font) ? "observed" : "proposed", confidence: "low" });
  }
  const dense = /dense|compact|minimal|tight/.test(lower);
  const spacingBase = dense ? "4px" : "8px";
  for (let step = 1; step <= 4; step += 1) {
    tokens.push({ id: `tok-space-${step}`, kind: "spacing", name: `space-${step}`, value: `${parseInt(spacingBase) * step}px`, evidence: "proposed", confidence: "low" });
  }
  tokens.push({ id: "tok-radius-sm", kind: "radius", name: "radius-sm", value: dense ? "4px" : "6px", evidence: "proposed", confidence: "low" });
  tokens.push({ id: "tok-radius-lg", kind: "radius", name: "radius-lg", value: dense ? "8px" : "12px", evidence: "proposed", confidence: "low" });

  const featureWords: Array<{ re: RegExp; name: string; kind: string; role: string }> = [
    { re: /sidebar|navigation panel|nav(?:igation)?\b|menu/, name: "Sidebar navigation", kind: "navigation", role: "Primary navigation between areas" },
    { re: /header|top bar|toolbar/, name: "Top bar", kind: "layout", role: "Page title and global actions" },
    { re: /graph|visualization|visualisation|diagram/, name: "Graph canvas", kind: "visualization", role: "Interactive graph display" },
    { re: /inspector|details panel|properties panel/, name: "Inspector panel", kind: "panel", role: "Shows properties of the selected item" },
    { re: /card|tile/, name: "Card", kind: "card", role: "Groups related content" },
    { re: /table|list|grid/, name: "Data list", kind: "data-display", role: "Shows collections of items" },
    { re: /form|input|field/, name: "Form", kind: "form", role: "Collects user input" },
    { re: /button|action/, name: "Button", kind: "button", role: "Triggers an action" },
    { re: /modal|dialog/, name: "Dialog", kind: "modal", role: "Focused task over the page" },
    { re: /search/, name: "Search field", kind: "form", role: "Finds items by text" },
    { re: /dashboard|overview/, name: "Dashboard overview", kind: "page-section", role: "Shows a summary of the workspace" },
    { re: /chart|analytics|metric/, name: "Metric chart", kind: "chart", role: "Shows trends and numbers" },
  ];
  const components: DesignComponent[] = [];
  for (const feature of featureWords) {
    if (feature.re.test(lower)) {
      components.push(
        makeComponent({
          name: feature.name,
          kind: feature.kind,
          role: feature.role,
          description: `Proposed from the design idea because the text mentions this element. Confirm its behavior before implementation.`,
          evidence: "proposed",
        }),
      );
    }
  }
  if (components.length === 0) {
    components.push(
      makeComponent({
        name: "Main content area",
        kind: "layout",
        role: "Main content for the described interface",
        description: "The idea does not name specific components. This is a placeholder structure to start from.",
        evidence: "proposed",
      }),
    );
  }
  const pages: DesignPage[] = [
    {
      id: "page-main",
      name: meta.name,
      route: "/",
      layout: "Derived from the design idea",
      description: text.slice(0, 300),
      evidence: "proposed",
    },
  ];
  const navLabels = [...clean.matchAll(/\b(?:with|and|plus)\s+(?:a\s+)?(?:collapsible\s+)?([a-z][a-z ]{2,24})/gi)]
    .map((m) => titleCase(m[1].trim()))
    .filter((label) => /nav|sidebar|header|panel|inspector|graph|dashboard|search|settings/i.test(label))
    .slice(0, 5);
  const navigation: DesignNavigationItem[] = navLabels.map((label) => ({
    label,
    target: `/${slug(label)}`,
    kind: "nav",
    evidence: "proposed",
  }));
  if (navigation.length === 0 && components.some((c) => c.kind === "navigation")) {
    navigation.push({ label: "Home", target: "/", kind: "nav", evidence: "proposed" });
  }
  const breakpoints: DesignSpec["breakpoints"] = [];
  if (/responsive|mobile/.test(lower)) {
    breakpoints.push({ name: "Mobile", width: "640px", behavior: "Stack horizontal regions and collapse the navigation.", evidence: "proposed" });
    breakpoints.push({ name: "Desktop", width: "1024px", behavior: "Show the full multi-column layout.", evidence: "proposed" });
  }
  const interactions: DesignInteraction[] = [];
  if (/collapsible|collapse|toggle/.test(lower)) {
    interactions.push({ name: "Collapse navigation", trigger: "click", behavior: "Toggle the navigation between expanded and collapsed states.", evidence: "proposed" });
  }
  if (/interactive|drag|hover/.test(lower)) {
    interactions.push({ name: "Pointer interaction", trigger: "pointer", behavior: "Respond to hover and drag on interactive elements.", evidence: "proposed" });
  }
  const accessibility = ["Interactive controls need visible focus states.", "Text and background colors should meet WCAG AA contrast."];
  const requirements: DesignRequirements = {
    framework: /react|next/i.test(clean) ? "React" : null,
    styling: /tailwind/i.test(lower) ? ["Tailwind CSS"] : ["CSS"],
    packages: [],
    fonts,
    runtime: null,
  };
  const spec = normalizeSpec(meta, {
    tokens,
    pages,
    components,
    assets: [],
    navigation,
    breakpoints,
    interactions,
    accessibility,
    requirements,
    assumptions: [
      { text: "All tokens and components are proposals from the text. They are not observed in an existing product.", evidence: "proposed" },
      { text: "Exact spacing, typography sizes and colors need confirmation unless stated in the idea.", evidence: "proposed" },
    ],
    notes: ["Generated from a text design idea with deterministic keyword rules. No AI model is used for this analysis."],
  });
  return { spec, security: [] };
}

/* ---------- Image extraction (PNG palette + dimensions) ---------- */

type ImageInfo = { width?: number; height?: number; palette: Array<{ value: string; count: number }> };

function pngInfo(buffer: Buffer): ImageInfo {
  if (buffer.length < 33) throw new DesignImportError("This PNG file is too small or damaged.");
  if (buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new DesignImportError("This file is not a valid PNG image.");
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  const interlace = buffer[28];
  const palette: ImageInfo["palette"] = [];
  if (interlace !== 0 || bitDepth !== 8 || ![0, 2, 3, 4, 6].includes(colorType)) {
    return { width, height, palette };
  }
  const idat: Buffer[] = [];
  let plte: Buffer | null = null;
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IDAT") idat.push(data);
    else if (type === "PLTE") plte = data;
    else if (type === "IEND") break;
    offset += 12 + length;
  }
  if (idat.length === 0) return { width, height, palette };
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: 64 * 1024 * 1024 });
  } catch {
    return { width, height, palette };
  }
  const channels = colorType === 0 || colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 2 ? 3 : 4;
  const stride = width * channels;
  const expected = (stride + 1) * height;
  if (raw.length < expected || width * height > 16_000_000) return { width, height, palette };
  const pixels = Buffer.alloc(stride * height);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? out[x - channels] : 0;
      const up = previous[x] ?? 0;
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      out[x] = value & 0xff;
    }
    out.copy(pixels, y * stride);
    previous = out;
  }
  const buckets = new Map<string, { count: number; r: number; g: number; b: number }>();
  const step = Math.max(1, Math.floor((width * height) / 6000));
  for (let index = 0; index < width * height; index += step) {
    const base = index * channels;
    let r = 0, g = 0, b = 0, a = 255;
    if (colorType === 0 || colorType === 4) {
      r = g = b = pixels[base];
      if (colorType === 4) a = pixels[base + 1];
    } else if (colorType === 3) {
      const pi = (pixels[base] ?? 0) * 3;
      if (!plte || pi + 2 >= plte.length) continue;
      r = plte[pi]; g = plte[pi + 1]; b = plte[pi + 2];
    } else {
      r = pixels[base]; g = pixels[base + 1]; b = pixels[base + 2];
      if (colorType === 6) a = pixels[base + 3];
    }
    if (a < 40) continue;
    const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
    const entry = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    entry.count += 1; entry.r += r; entry.g += g; entry.b += b;
    buckets.set(key, entry);
  }
  const top = [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  for (const entry of top) {
    const r = Math.round(entry.r / entry.count);
    const g = Math.round(entry.g / entry.count);
    const b = Math.round(entry.b / entry.count);
    palette.push({
      value: `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase(),
      count: entry.count,
    });
  }
  return { width, height, palette };
}

function jpegSize(buffer: Buffer): { width?: number; height?: number } {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new DesignImportError("This file is not a valid JPEG image.");
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) { offset += 1; continue; }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return {};
}

function webpSize(buffer: Buffer): { width?: number; height?: number } {
  if (buffer.length < 30 || buffer.subarray(0, 4).toString("ascii") !== "RIFF" || buffer.subarray(8, 12).toString("ascii") !== "WEBP") {
    throw new DesignImportError("This file is not a valid WebP image.");
  }
  const format = buffer.subarray(12, 16).toString("ascii");
  if (format === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
  if (format === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  if (format === "VP8L") {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return {};
}

function specFromImage(
  buffer: Buffer,
  mime: string,
  filename: string,
  info: ImageInfo,
  meta: SpecMeta,
): DesignSpec {
  const tokens: DesignToken[] = [];
  if (info.palette.length > 0) {
    const names = ["dominant", "secondary", "surface", "muted", "accent", "detail"];
    info.palette.forEach((entry, index) => {
      tokens.push({
        id: `tok-color-${slug(names[index] ?? `sample-${index}`)}`,
        kind: "color",
        name: names[index] ?? `sample-${index}`,
        value: entry.value,
        evidence: "observed",
        confidence: "medium",
        source: filename,
      });
    });
  }
  tokens.push({
    id: "tok-size-image-width",
    kind: "size",
    name: "reference-width",
    value: info.width ? `${info.width}px` : "unknown",
    evidence: info.width ? "observed" : "inferred",
    confidence: info.width ? "high" : "low",
    source: filename,
  });
  if (info.height) {
    tokens.push({ id: "tok-size-image-height", kind: "size", name: "reference-height", value: `${info.height}px`, evidence: "observed", confidence: "high", source: filename });
  }
  tokens.push({ id: "tok-font-inferred", kind: "font", name: "font-family", value: "Inter", evidence: "inferred", confidence: "low" });
  for (let step = 1; step <= 4; step += 1) {
    tokens.push({ id: `tok-space-${step}`, kind: "spacing", name: `space-${step}`, value: `${step * 4}px`, evidence: "inferred", confidence: "low" });
  }
  tokens.push({ id: "tok-radius-md", kind: "radius", name: "radius-md", value: "8px", evidence: "inferred", confidence: "low" });

  const wide = !info.width || info.width >= 1000;
  const pages: DesignPage[] = [
    {
      id: "page-main",
      name: titleCase(meta.name),
      route: "/",
      layout: "Single-screen design from an image",
      description: "Screen structure is inferred from the image because pixel layout is not parsed automatically.",
      evidence: "inferred",
    },
  ];
  const components: DesignComponent[] = [
    makeComponent({
      name: "Page shell",
      kind: "layout",
      role: "Outer frame of the design",
      description: "Full-page container visible in the imported image. Exact grid values are not measured automatically.",
      pageId: "page-main",
      evidence: "observed",
      confidence: "medium",
    }),
    makeComponent({
      name: "Top navigation",
      kind: "navigation",
      role: "Header or navigation region",
      description: "Inferred because the design is a full-screen interface. Confirm the actual navigation pattern by viewing the image.",
      pageId: "page-main",
      parentId: "cmp-page-shell",
      evidence: "inferred",
    }),
    makeComponent({
      name: "Primary content",
      kind: "content",
      role: "Main content region",
      description: "Inferred content region. Add or rename components in the hierarchy after inspecting the image.",
      pageId: "page-main",
      parentId: "cmp-page-shell",
      evidence: "inferred",
    }),
  ];
  if (wide) {
    components.push(
      makeComponent({
        name: "Side panel",
        kind: "panel",
        role: "Secondary region beside the main content",
        description: "Inferred from the landscape image ratio. Not confirmed.",
        pageId: "page-main",
        parentId: "cmp-page-shell",
        evidence: "inferred",
      }),
    );
  }
  const navigation: DesignNavigationItem[] = [
    { label: "Overview", target: "/", kind: "nav", evidence: "inferred" },
  ];
  const breakpoints: DesignSpec["breakpoints"] = [
    { name: "Mobile", width: "640px", behavior: "Not visible in a single image. Needs a responsive design decision.", evidence: "inferred" },
    { name: "Desktop", width: "1024px", behavior: `Reference canvas${info.width ? ` is ${info.width}×${info.height ?? "?"}px` : ""}.`, evidence: info.width ? "observed" : "inferred" },
  ];
  const interactions: DesignInteraction[] = [
    { name: "Interactive controls", trigger: "click", behavior: "Behavior cannot be derived from a still image. Define interactions after viewing the design.", evidence: "inferred" },
  ];
  return normalizeSpec(meta, {
    tokens,
    pages,
    components,
    assets: [],
    navigation,
    breakpoints,
    interactions,
    accessibility: ["Choose semantic HTML elements for the regions shown in the image.", "Check text contrast with the extracted colors."],
    requirements: emptyRequirements(),
    assumptions: [
      { text: "Colors are sampled from the image pixels. They are close approximations, not exact design tokens.", evidence: "observed" },
      { text: "Typography, spacing, responsive behavior and component semantics are inferred and need confirmation.", evidence: "inferred" },
    ],
    notes: [
      `Image dimensions: ${info.width ?? "unknown"}×${info.height ?? "unknown"} (${mime}).`,
      info.palette.length > 0 ? "Dominant colors were sampled from PNG pixels." : "Palette sampling is available for non-interlaced 8-bit PNG files only.",
      "Mind does not run OCR or layout detection on images. Use the text idea or DESIGN.md import for exact structure.",
    ],
  });
}

/* ---------- Frontend template inspection (ZIP and GitHub) ---------- */

export type SourceFile = { path: string; content: string; bytes: number; kind: "code" | "style" | "config" | "asset" | "doc" };

const CODE_EXT = /\.(tsx|jsx|ts|js|mjs|cjs|vue|svelte|html|htm)$/i;
const STYLE_EXT = /\.(css|scss|sass|less)$/i;
const CONFIG_EXT = /(^|\/)(package\.json|tsconfig.*\.json|vite\.config\.[jt]s|next\.config\.[jm]s|tailwind\.config\.[jt]s|postcss\.config\.[cm]?js|index\.html|README\.md|DESIGN\.md)$/i;
const ASSET_EXT = /\.(svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf)$/i;
const LICENSE_RE = /^(LICENSE|LICENCE|COPYING)(\.[a-z0-9]+)?$/i;
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|coverage|\.next|vendor|__pycache__|\.cache)\//i;

function findLicense(
  files: Array<{ path: string; text: string }>,
  githubSpdx: string | null,
  githubName: string | null,
): LicenseInfo {
  const licenseFile = files.find((file) => LICENSE_RE.test(file.path.split("/").pop() ?? ""));
  return detectLicense({
    filePath: licenseFile?.path ?? null,
    text: licenseFile?.text ?? "",
    githubSpdx,
    githubName,
  });
}

function extractPropsFrom(source: string, name: string): DesignComponentProp[] {
  const props: DesignComponentProp[] = [];
  const typeRe = new RegExp(`(?:interface|type)\\s+${name}Props\\s*(?:=\\s*)?\\{([^}]{0,700})\\}`, "s");
  const match = typeRe.exec(source);
  if (match) {
    const lineRe = /^\s*([A-Za-z_][A-Za-z0-9_]*)(\?)?\s*:\s*([^;\n]+);?/gm;
    let prop: RegExpExecArray | null;
    while ((prop = lineRe.exec(match[1])) && props.length < 14) {
      props.push({
        name: prop[1],
        type: TEXT(prop[3], 50),
        required: !prop[2],
        defaultValue: undefined,
      });
    }
  }
  const destructure = new RegExp(`function\\s+${name}\\s*\\(\\s*\\{([^}]{0,240})\\}`, "s").exec(source);
  if (destructure && props.length === 0) {
    for (const raw of destructure[1].split(",")) {
      const propName = raw.trim().split(/[=:]/)[0].trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(propName) && props.length < 12) {
        props.push({ name: propName, type: "unknown", required: true });
      }
    }
  }
  return props;
}

function detectFramework(pkg: Record<string, unknown> | null, files: SourceFile[]): { framework: string | null; styling: string[]; packages: DesignRequirements["packages"]; runtime: string | null } {
  const deps = {
    ...((pkg?.dependencies as Record<string, string> | undefined) ?? {}),
    ...((pkg?.devDependencies as Record<string, string> | undefined) ?? {}),
  };
  const has = (name: string) => Object.prototype.hasOwnProperty.call(deps, name);
  let framework: string | null = null;
  if (has("next")) framework = `Next.js ${deps.next ?? ""}`.trim();
  else if (has("react")) framework = `React ${deps.react ?? ""}`.trim() + (has("vite") ? " with Vite" : "");
  else if (has("vue")) framework = "Vue";
  else if (has("svelte") || has("@sveltejs/kit")) framework = "Svelte";
  else if (has("@angular/core")) framework = "Angular";
  else if (files.some((file) => /\.html?$/i.test(file.path))) framework = has("vite") ? "Vite (HTML)" : "HTML/CSS/JavaScript";
  else if (files.some((file) => /\.(tsx|jsx)$/i.test(file.path))) framework = "React (inferred from JSX files)";
  const styling: string[] = [];
  if (has("tailwindcss") || files.some((file) => /tailwind\.config\.[jt]s$/.test(file.path) || /@tailwind\s/.test(file.content))) styling.push("Tailwind CSS");
  if (has("styled-components") || has("@emotion/react") || has("@emotion/styled")) styling.push("CSS-in-JS");
  if (has("sass")) styling.push("Sass");
  if (files.some((file) => /\.module\.css$/.test(file.path))) styling.push("CSS Modules");
  if (styling.length === 0 && files.some((file) => STYLE_EXT.test(file.path))) styling.push("CSS");
  const packages: DesignRequirements["packages"] = [];
  const interesting = ["react", "react-dom", "next", "vite", "tailwindcss", "framer-motion", "motion", "lucide-react", "react-router-dom", "react-router", "@tanstack/react-query", "zustand", "redux", "@reduxjs/toolkit", "clsx", "tailwind-merge", "class-variance-authority", "three", "@react-three/fiber", "react-force-graph-3d", "zod", "axios", "styled-components", "@emotion/react", "sass", "postcss", "autoprefixer", "typescript", "vue", "svelte", "@angular/core"];
  for (const name of interesting) {
    if (has(name)) {
      packages.push({
        name,
        version: deps[name],
        dev: Boolean((pkg?.devDependencies as Record<string, string> | undefined)?.[name]),
        reason: `Declared in ${name === "next" || name === "react" ? "the app manifest" : "package.json"}`,
      });
    }
  }
  const runtime = framework && /Next|React|Vue|Svelte|Angular|Vite/.test(framework) ? "Node.js" : null;
  return { framework, styling, packages, runtime };
}

function routeFromPath(path: string): string | null {
  const clean = path.replace(/\\/g, "/");
  let match = /(?:^|\/)src\/app\/(.*)\/page\.(tsx|jsx|ts|js)$/.exec(clean) ?? /(?:^|\/)app\/(.*)\/page\.(tsx|jsx|ts|js)$/.exec(clean);
  if (match) {
    const segments = match[1].split("/").filter((part) => !/^\(.*\)$/.test(part) && !part.startsWith("@"));
    return `/${segments.map((part) => part.replace(/^\[\.\.\.[^\]]+\]$/, "*").replace(/^\[([^\]]+)\]$/, ":$1")).join("/")}`;
  }
  if (/(?:^|\/)(?:src\/)?app\/page\.(tsx|jsx|ts|js)$/.test(clean)) return "/";
  match = /(?:^|\/)(?:src\/)?pages\/(.*)\.(tsx|jsx|ts|js)$/.exec(clean);
  if (match && !match[1].startsWith("api/") && !match[1].startsWith("_")) {
    const name = match[1].replace(/\/index$/, "").replace(/^index$/, "");
    return name ? `/${name}` : "/";
  }
  if (/\.html?$/i.test(clean) && !/node_modules/.test(clean)) {
    const base = clean.split("/").pop()!.replace(/\.html?$/i, "");
    return base === "index" ? "/" : `/${base}`;
  }
  match = /(?:^|\/)src\/routes\/(.*)\.(tsx|jsx|ts|js)$/.exec(clean);
  if (match) return `/${match[1].replace(/\/index$/, "").replace(/\[([^\]]+)\]/g, ":$1")}`;
  return null;
}

function inspectFrontend(
  files: Array<{ path: string; content: string; bytes?: number }>,
  meta: SpecMeta,
  license: LicenseInfo,
): { spec: DesignSpec; sourceFiles: SourceFile[]; security: DesignSecurityFinding[] } {
  const normalized = files
    .map((file) => ({ path: file.path.replace(/\\/g, "/").replace(/^\.?\//, ""), content: file.content }))
    .filter((file) => file.path && !SKIP_DIR.test(file.path) && !/(^|\/)\.env(\.|$)/i.test(file.path));

  const security = scanSecrets(
    normalized.filter((file) => /\.(json|js|ts|tsx|jsx|css|html|md|txt)$/i.test(file.path)).map((file) => ({ path: file.path, text: file.content })),
  );

  const pkgFile = normalized.find((file) => /(^|\/)package\.json$/.test(file.path) && !file.path.includes("/"));
  let pkg: Record<string, unknown> | null = null;
  try {
    pkg = pkgFile ? (JSON.parse(pkgFile.content) as Record<string, unknown>) : null;
  } catch {
    security.push({ level: "warning", title: "Invalid package.json", detail: "The manifest is not valid JSON. Framework detection falls back to file inspection.", file: pkgFile?.path });
  }
  const framework = detectFramework(pkg, normalized.map((file) => ({ path: file.path, content: file.content, bytes: file.content.length, kind: "code" as const })));
  const description = typeof pkg?.description === "string" ? pkg.description : "";

  const sourceFiles: SourceFile[] = [];
  let totalChars = 0;
  for (const file of normalized) {
    if (sourceFiles.length >= MAX_SOURCE_FILES || totalChars >= MAX_SOURCE_TOTAL_CHARS) break;
    if (LICENSE_RE.test(file.path.split("/").pop() ?? "")) continue;
    const isCode = CODE_EXT.test(file.path);
    const isStyle = STYLE_EXT.test(file.path);
    const isConfig = CONFIG_EXT.test(file.path) || /\.(json|mjs|cjs|md|txt)$/i.test(file.path);
    const isAsset = ASSET_EXT.test(file.path);
    if (!isCode && !isStyle && !isConfig && !isAsset) continue;
    const content = redactSecrets(file.content.slice(0, MAX_SOURCE_FILE_CHARS));
    totalChars += content.length;
    sourceFiles.push({
      path: file.path,
      content,
      bytes: Buffer.byteLength(content),
      kind: isCode ? "code" : isStyle ? "style" : isAsset ? "asset" : isConfig ? "config" : "doc",
    });
  }

  /* Tokens */
  const tokens: DesignToken[] = [];
  const tokenSeen = new Set<string>();
  const pushToken = (token: DesignToken) => {
    if (tokens.length >= 100 || tokenSeen.has(token.id)) return;
    tokenSeen.add(token.id);
    tokens.push(token);
  };
  for (const file of sourceFiles.filter((entry) => entry.kind === "style" || /\.(tsx|jsx|ts|js|html)$/.test(entry.path))) {
    const vars = parseCssVariables(file.content, file.path);
    vars.forEach((token) => pushToken(token));
    if (tokens.length >= 100) break;
    const colors = file.content.match(HEX_RE) ?? [];
    for (const hex of colors.slice(0, 10)) {
      const value = expandHex(hex);
      pushToken({
        id: `tok-color-${slug(value)}`,
        kind: "color",
        name: `color-${value.slice(1).toLowerCase()}`,
        value,
        evidence: "observed",
        confidence: "medium",
        source: file.path,
      });
    }
  }
  /* tailwind config colors */
  const tailwind = normalized.find((file) => /tailwind\.config\.[jt]s$/.test(file.path));
  if (tailwind) {
    const re = /["']?([a-z][a-z0-9-]{1,24})["']?\s*:\s*["'](#[0-9a-fA-F]{3,8})["']/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(tailwind.content)) && tokens.length < 100) {
      pushToken({ id: `tok-color-${slug(match[1])}`, kind: "color", name: match[1], value: expandHex(match[2]), evidence: "observed", confidence: "medium", source: tailwind.path });
    }
  }
  const fontSource = sourceFiles.filter((entry) => entry.kind !== "asset").map((entry) => entry.content).join("\n").slice(0, 300_000);
  const fonts = fontsIn(fontSource);
  fonts.forEach((font) => pushToken({ id: `tok-font-${slug(font)}`, kind: "font", name: `font-${slug(font)}`, value: font, evidence: "observed", confidence: "high" }));
  const breakpointRe = /@media[^{]*\(min-width\s*:\s*([\d.]+px)\)/g;
  const seenBp = new Set<string>();
  let bp: RegExpExecArray | null;
  while ((bp = breakpointRe.exec(fontSource)) && tokens.length < 110) {
    if (seenBp.has(bp[1])) continue;
    seenBp.add(bp[1]);
    tokens.push({ id: `tok-bp-${slug(bp[1])}`, kind: "breakpoint", name: `bp-${slug(bp[1])}`, value: bp[1], evidence: "observed", confidence: "high" });
  }
  const shadowRe = /box-shadow\s*:\s*([^;}{]+);/g;
  let shadow = 0;
  let sm: RegExpExecArray | null;
  while ((sm = shadowRe.exec(fontSource)) && shadow < 4 && tokens.length < 115) {
    const value = TEXT(sm[1], 70);
    if (!value || /^var\(/.test(value)) continue;
    shadow += 1;
    tokens.push({ id: `tok-shadow-${shadow}`, kind: "shadow", name: `shadow-${shadow}`, value, evidence: "observed", confidence: "medium" });
  }
  const radiusRe = /border-radius\s*:\s*([^;}{]+);/g;
  let radius: RegExpExecArray | null;
  const seenRadius = new Set<string>();
  while ((radius = radiusRe.exec(fontSource)) && seenRadius.size < 5 && tokens.length < 120) {
    const value = TEXT(radius[1], 30);
    if (!value || value.startsWith("var(") || seenRadius.has(value)) continue;
    seenRadius.add(value);
    tokens.push({ id: `tok-radius-${slug(value)}`, kind: "radius", name: `radius-${slug(value)}`, value, evidence: "observed", confidence: "medium" });
  }

  /* Pages */
  const pages: DesignPage[] = [];
  const pageSeen = new Set<string>();
  for (const file of sourceFiles) {
    const route = routeFromPath(file.path);
    if (!route || pageSeen.has(route)) continue;
    pageSeen.add(route);
    const base = file.path.split("/").pop() ?? "page";
    const routeName = route === "/" ? "Home" : route.split("/").filter(Boolean).map((part) => titleCase(part.replace(/^:/, ""))).join(" / ");
    pages.push({
      id: `page-${slug(route === "/" ? "home" : route)}`,
      name: routeName || titleCase(base),
      route,
      layout: /app\/(?:.*\/)?page\./.test(file.path) ? "Next.js App Router page" : /pages\//.test(file.path) ? "Pages Router / file-based route" : "HTML document",
      description: `Defined in ${file.path}.`,
      evidence: "observed",
      sourcePath: file.path,
    });
    if (pages.length >= 20) break;
  }
  const navSet = new Set<string>();
  const navigation: DesignNavigationItem[] = [];
  const navSources = sourceFiles.filter((entry) => entry.kind === "code");
  for (const file of navSources.slice(0, 60)) {
    const re = /href\s*=\s*["']([^"']{1,120})["']/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(file.content)) && navigation.length < 20) {
      const target = match[1];
      if (target.startsWith("http") || target.startsWith("mailto:") || target.startsWith("tel:") || target.startsWith("#")) continue;
      if (navSet.has(target)) continue;
      navSet.add(target);
      navigation.push({
        label: target === "/" ? "Home" : titleCase(target.split("/").filter(Boolean).pop() ?? "Link"),
        target,
        kind: /<nav|sidebar|nav/i.test(file.content.slice(Math.max(0, match.index - 120), match.index)) ? "nav" : "link",
        evidence: "observed",
      });
    }
  }

  /* Components */
  const components: DesignComponent[] = [];
  const componentSeen = new Set<string>();
  const pageByPath = new Map(pages.filter((page) => page.sourcePath).map((page) => [page.sourcePath!, page.id]));
  for (const file of sourceFiles) {
    if (!/\.(tsx|jsx|vue|svelte)$/i.test(file.path)) continue;
    if (components.length >= 34) break;
    const base = file.path.split("/").pop()!.replace(/\.[^.]+$/, "");
    if (/^(page|layout|loading|error|not-found|template|route|_app|_document|main|index)$/i.test(base) && !/components?\//i.test(file.path) && !/[A-Z]/.test(base[0] ?? "")) continue;
    const isHtml = /\.html?$/i.test(file.path);
    void isHtml;
    const candidates: Array<{ name: string; line: number; excerpt: string }> = [];
    const fnRe = /export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Z][A-Za-z0-9_]*)/g;
    let fm: RegExpExecArray | null;
    while ((fm = fnRe.exec(file.content)) && candidates.length < 3) {
      candidates.push({ name: fm[1], line: file.content.slice(0, fm.index).split("\n").length, excerpt: file.content.slice(Math.max(0, fm.index - 40), fm.index + 380) });
    }
    if (candidates.length === 0) {
      const arrow = /(?:export\s+)?const\s+([A-Z][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(?:\([^)]*\)|[A-Za-z0-9_]+)\s*=>/g;
      while ((fm = arrow.exec(file.content)) && candidates.length < 2) {
        candidates.push({ name: fm[1], line: file.content.slice(0, fm.index).split("\n").length, excerpt: file.content.slice(Math.max(0, fm.index - 40), fm.index + 380) });
      }
    }
    const componentName = candidates[0]?.name ?? (/^[A-Z]/.test(base) ? base : /components?\//i.test(file.path) ? titleCase(base) : null);
    if (!componentName || componentSeen.has(`${componentName}|${file.path}`)) continue;
    componentSeen.add(`${componentName}|${file.path}`);
    const content = file.content;
    const kind = /nav|sidebar|header|menu|topbar/i.test(componentName)
      ? "navigation"
      : /modal|dialog|drawer|sheet/i.test(componentName)
        ? "modal"
        : /form|input|field|search/i.test(componentName)
          ? "form"
          : /button|btn/i.test(componentName)
            ? "button"
            : /card|tile|item/i.test(componentName)
              ? "card"
              : /table|list/i.test(componentName)
                ? "data-display"
                : /graph|chart|canvas/i.test(componentName)
                  ? "visualization"
                  : /page|view|screen/i.test(base) || !/components?\//i.test(file.path)
                    ? "page"
                    : "component";
    const variants: string[] = [];
    if (/variant|size|tone/i.test(content)) variants.push("styled variants (detected in props)");
    if (/hover:/.test(content)) variants.push("hover state");
    if (/disabled/.test(content)) variants.push("disabled state");
    const usedTokens = tokens.filter((token) => content.includes(token.value) || content.includes(token.name)).map((token) => token.id).slice(0, 10);
    components.push(
      makeComponent({
        name: componentName,
        kind,
        role: kind === "page" ? "Page implementation" : `${titleCase(kind)} component`,
        description: `Defined in ${file.path}${catalogRole(componentName) ? `. ${catalogRole(componentName)}` : ""}.`,
        pageId: pageByPath.get(file.path),
        evidence: "observed",
        confidence: "high",
        props: extractPropsFrom(content, componentName),
        variants,
        tokenIds: usedTokens,
        sourcePath: file.path,
        lineStart: candidates[0]?.line,
        excerpt: candidates[0]?.excerpt ?? content.slice(0, 400),
      }),
    );
    /* Child components used inside this file */
    const used = new Set<string>();
    for (const child of components) {
      if (child.id === components[components.length - 1].id || !child.name) continue;
      if (new RegExp(`<${child.name}[\\s/>]`).test(content) && !used.has(child.id)) {
        used.add(child.id);
      }
    }
    if (used.size > 0 && components.length <= 34) {
      const parent = components[components.length - 1];
      if (!parent.description.includes("Composes:")) parent.description += ` Composes: ${[...used].map((id) => components.find((c) => c.id === id)?.name).filter(Boolean).join(", ")}.`;
    }
  }
  /* HTML-only component inference */
  if (components.length === 0) {
    for (const page of pages.filter((entry) => entry.sourcePath)) {
      components.push(
        makeComponent({
          name: `${page.name} page`,
          kind: "page",
          role: "HTML page",
          description: `Document structure from ${page.sourcePath}. Markup is available in the file explorer.`,
          pageId: page.id,
          evidence: "observed",
          confidence: "medium",
          sourcePath: page.sourcePath,
        }),
      );
    }
  }
  if (components.length === 0) {
    components.push(
      makeComponent({
        name: "Application shell",
        kind: "layout",
        role: "Root layout",
        description: "The import contains frontend files but no component declarations were detected. Inspect files directly.",
        evidence: "inferred",
      }),
    );
  }

  /* Assets and previewable files */
  const assets: DesignAsset[] = sourceFiles
    .filter((file) => ASSET_EXT.test(file.path))
    .slice(0, 30)
    .map((file, index) => ({
      id: `asset-${index}-${slug(file.path.split("/").pop() ?? "asset")}`,
      name: file.path.split("/").pop() ?? "asset",
      kind: /\.(woff2?|ttf|otf)$/i.test(file.path) ? "font" : /\.svg$/i.test(file.path) ? "icon" : "image",
      sourcePath: file.path,
      bytes: file.bytes,
      mime: mimeFor(file.path),
      previewable: false,
    }));
  for (const file of sourceFiles.filter((entry) => entry.kind === "style").slice(0, 8)) {
    assets.push({ id: `asset-style-${slug(file.path.split("/").pop() ?? "style")}`, name: file.path.split("/").pop() ?? "style", kind: "style", sourcePath: file.path, bytes: file.bytes, mime: "text/css", excerpt: file.content.slice(0, 600) });
  }

  const interactions: DesignInteraction[] = [];
  const eventRe = /on(?:Click|Submit|Change|KeyDown|Focus|Blur|MouseEnter)\s*=\s*\{\s*(?:\(\)\s*=>\s*)?([^}]{1,90})\}/g;
  const seenInt = new Set<string>();
  for (const file of navSources.slice(0, 40)) {
    let match: RegExpExecArray | null;
    while ((match = eventRe.exec(file.content)) && interactions.length < 12) {
      const behavior = TEXT(match[0], 90);
      if (seenInt.has(behavior)) continue;
      seenInt.add(behavior);
      const trigger = /Submit/i.test(behavior) ? "form submit" : /Change/i.test(behavior) ? "value change" : /KeyDown/i.test(behavior) ? "key press" : /Focus|Blur/i.test(behavior) ? "focus change" : "click";
      interactions.push({ name: `Handler in ${file.path.split("/").pop()}`, trigger, behavior, evidence: "observed" });
    }
    if (interactions.length >= 12) break;
  }
  const breakpoints: DesignSpec["breakpoints"] = [...seenBp].slice(0, 6).map((width) => ({
    name: `Breakpoint ${width}`,
    width,
    behavior: "Declared in CSS media queries. Behavior at this width needs review in the source.",
    evidence: "observed",
  }));
  if (breakpoints.length === 0) {
    breakpoints.push({ name: "Desktop", width: "1024px", behavior: "No explicit CSS breakpoints were found in the inspected source.", evidence: "inferred" });
  }
  const accessibility: string[] = [];
  const ariaCount = (fontSource.match(/aria-[a-z]+/g) ?? []).length;
  const altCount = (fontSource.match(/\balt\s*=/g) ?? []).length;
  const roleCount = (fontSource.match(/\brole\s*=/g) ?? []).length;
  if (ariaCount > 0) accessibility.push(`${ariaCount} ARIA attribute${ariaCount === 1 ? "" : "s"} found in the source.`);
  if (altCount > 0) accessibility.push(`${altCount} image alt attribute${altCount === 1 ? "" : "s"} found in the source.`);
  if (roleCount > 0) accessibility.push(`${roleCount} explicit ARIA role${roleCount === 1 ? "" : "s"} found in the source.`);
  if (accessibility.length === 0) accessibility.push("No explicit accessibility attributes were found. Review focus states, labels and contrast during integration.");
  accessibility.push("Check color contrast and keyboard focus in the target application. Mind does not run an accessibility audit.");

  const requirements: DesignRequirements = {
    framework: framework.framework,
    styling: framework.styling,
    packages: framework.packages,
    fonts,
    runtime: framework.runtime,
  };
  const assumptions: DesignSpec["assumptions"] = [];
  if (!framework.framework) assumptions.push({ text: "The framework could not be identified from the manifest or file extensions.", evidence: "inferred" });
  if (pages.length === 0) assumptions.push({ text: "No routes or pages were detected in the inspected files.", evidence: "inferred" });
  const spec = normalizeSpec(
    { ...meta, summary: description || meta.summary },
    {
      tokens,
      pages,
      components,
      assets,
      navigation,
      breakpoints,
      interactions,
      accessibility,
      requirements,
      assumptions,
      notes: [
        `Inspected ${sourceFiles.length} files from the import. Code was read as text only and never executed.`,
        `License: ${license.name}${license.spdx ? ` (${license.spdx})` : ""}. ${license.reuse}`,
        sourceFiles.length > 0 ? "Source files are available in the file explorer for this design." : "No source files were kept for this design.",
      ],
    },
  );
  return { spec, sourceFiles, security };
}

function catalogRole(name: string): string {
  const lower = name.toLowerCase();
  if (/sidebar|nav/.test(lower)) return "Handles navigation between sections.";
  if (/header|topbar/.test(lower)) return "Shows the page heading and global actions.";
  if (/modal|dialog/.test(lower)) return "Shows a focused task over the page.";
  if (/button|btn/.test(lower)) return "Triggers a user action.";
  if (/card/.test(lower)) return "Groups related information.";
  if (/form|input|field/.test(lower)) return "Collects user input.";
  if (/graph|chart/.test(lower)) return "Displays a visual data view.";
  if (/table|list/.test(lower)) return "Displays a collection of records.";
  return "";
}

function mimeFor(path: string): string {
  if (/\.png$/i.test(path)) return "image/png";
  if (/\.jpe?g$/i.test(path)) return "image/jpeg";
  if (/\.webp$/i.test(path)) return "image/webp";
  if (/\.svg$/i.test(path)) return "image/svg+xml";
  if (/\.gif$/i.test(path)) return "image/gif";
  if (/\.(woff2?|ttf|otf)$/i.test(path)) return "font/woff";
  return "application/octet-stream";
}

/* ---------- ZIP reader ---------- */

export type ZipEntry = { path: string; data: Buffer; size: number };

export function extractZip(buffer: Buffer): { entries: ZipEntry[]; warnings: DesignSecurityFinding[]; skipped: number } {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new DesignImportError("This file is not a valid ZIP archive. The archive may be corrupted.");
  }
  /* Locate End Of Central Directory (max comment 65535). */
  let eocd = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 22 - 65535); offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd === -1) throw new DesignImportError("This ZIP archive is damaged or incomplete. The central directory is missing.");
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  if (totalEntries === 0) throw new DesignImportError("This ZIP archive is empty.");
  if (totalEntries > 20000 || cdOffset + cdSize > buffer.length) {
    throw new DesignImportError("This ZIP archive is damaged or too large to inspect safely.");
  }
  if (totalEntries > MAX_ZIP_FILES) {
    throw new DesignImportError(`This ZIP archive has ${totalEntries} entries. The limit is ${MAX_ZIP_FILES} files per import.`);
  }
  const warnings: DesignSecurityFinding[] = [];
  const entries: ZipEntry[] = [];
  let offset = cdOffset;
  let skipped = 0;
  let total = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > cdOffset + cdSize || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new DesignImportError("This ZIP archive is damaged. The file table cannot be read.");
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const rawName = buffer.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");
    offset += 46 + nameLen + extraLen + commentLen;

    /* Reject absolute paths, drive letters and traversal outright. */
    const slashName = rawName.replace(/\\/g, "/");
    if (slashName.startsWith("/") || /^[a-zA-Z]:\//.test(slashName) || slashName.split("/").some((part) => part === "..")) {
      warnings.push({ level: "high", title: "Unsafe archive path blocked", detail: "An entry tried to escape the archive folder. The entry was skipped and nothing was extracted.", file: rawName.slice(0, 160) });
      skipped += 1;
      continue;
    }
    const path = slashName.replace(/^\.\//, "");
    if (!path || path.endsWith("/")) continue;
    if (flags & 0x1) {
      warnings.push({ level: "warning", title: "Encrypted archive entry skipped", detail: "Password-protected entries are not supported.", file: path });
      skipped += 1;
      continue;
    }
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      warnings.push({ level: "info", title: "Large file skipped", detail: `The file is ${Math.round(uncompressedSize / 1024)} KB, above the per-file analysis limit of ${MAX_ZIP_ENTRY_BYTES / 1024} KB.`, file: path });
      skipped += 1;
      continue;
    }
    if (total + uncompressedSize > MAX_ZIP_TOTAL) {
      warnings.push({ level: "warning", title: "Archive size limit reached", detail: "Remaining entries were skipped to prevent an archive bomb.", file: path });
      skipped += 1 + (totalEntries - index - 1);
      break;
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new DesignImportError("This ZIP archive is damaged. A local file header is missing.");
    }
    const lNameLen = buffer.readUInt16LE(localOffset + 26);
    const lExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) throw new DesignImportError("This ZIP archive is damaged. A file is truncated.");
    const compressed = buffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) {
      try {
        data = inflateRawSync(compressed, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
      } catch {
        throw new DesignImportError(`A file in this ZIP archive is corrupted and cannot be read (${path.slice(0, 80)}).`);
      }
    } else {
      warnings.push({ level: "info", title: "Unsupported compression method skipped", detail: "Only stored and deflate ZIP entries are supported.", file: path });
      skipped += 1;
      continue;
    }
    if (data.length > MAX_ZIP_ENTRY_BYTES) {
      warnings.push({ level: "warning", title: "Decompressed file too large", detail: "The file expanded above the per-file limit and was skipped.", file: path });
      skipped += 1;
      continue;
    }
    total += data.length;
    entries.push({ path, data, size: data.length });
  }
  if (entries.length === 0) throw new DesignImportError("No usable files were found in this ZIP archive.");
  return { entries, warnings, skipped };
}

/** Remove a single shared top-level folder, as ZIP tools often add one. */
function stripCommonRoot(paths: string[]): (path: string) => string {
  const first = paths[0]?.split("/")[0] ?? "";
  if (first && paths.every((path) => path.includes("/") && path.startsWith(`${first}/`))) {
    return (path) => path.slice(first.length + 1);
  }
  return (path) => path;
}

/* ---------- Website fetch ---------- */

function isPrivateIp(ip: string): boolean {
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (/^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)) return true;
  if (lower.startsWith("::ffff:")) return isPrivateIp(lower.slice(7));
  return false;
}

async function assertPublicUrl(url: URL): Promise<void> {
  if (!/^https?:$/.test(url.protocol)) throw new DesignImportError("Only http and https website URLs are supported.");
  if (url.username || url.password) throw new DesignImportError("Website URLs with embedded credentials are not supported.");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new DesignImportError("Local and internal network addresses are blocked for website imports.");
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host.replace(/^\[|\]$/g, ""))) throw new DesignImportError("Private network addresses are blocked for website imports.");
    return;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new DesignImportError("The website address could not be resolved. Check the URL.");
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new DesignImportError("This website resolves to a private network address. Mind does not fetch internal services.");
  }
}

export async function fetchWebsiteHtml(rawUrl: string): Promise<{ url: string; html: string }> {
  let current: URL;
  try {
    current = new URL(rawUrl.includes("://") ? rawUrl : `https://${rawUrl}`);
  } catch {
    throw new DesignImportError("Enter a valid website URL.");
  }
  for (let hop = 0; hop < 4; hop += 1) {
    await assertPublicUrl(current);
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "MindDesignImporter/1.0 (+static design analysis)" },
        signal: AbortSignal.timeout(12_000),
        cache: "no-store",
      });
    } catch (cause) {
      const timeout = cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError");
      throw new DesignImportError(timeout ? "The website did not answer in time. Try again." : "Mind could not reach this website.", 502);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new DesignImportError("The website returned a redirect without a target.", 502);
      current = new URL(location, current);
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw new DesignImportError("The website refused anonymous access (HTTP " + response.status + "). Mind does not bypass sign-in, paywalls or access controls.", 422);
    }
    if (response.status === 404) throw new DesignImportError("The website page was not found (HTTP 404).", 404);
    if (!response.ok) throw new DesignImportError(`The website returned HTTP ${response.status}.`, 502);
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!type.includes("text/html") && !type.includes("application/xhtml")) {
      throw new DesignImportError("That URL does not return an HTML page.");
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_DOC_BYTES) throw new DesignImportError("The website page is too large to analyse (limit 512 KB).");
    const html = (await response.text()).slice(0, MAX_DOC_BYTES);
    return { url: current.toString(), html };
  }
  throw new DesignImportError("The website redirected too many times.");
}

export function parseWebsiteSpec(html: string, url: string, meta: SpecMeta): { spec: DesignSpec; security: DesignSecurityFinding[] } {
  const clean = html.slice(0, MAX_DOC_BYTES);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(clean)?.[1]?.trim() ?? "";
  const description = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(clean)?.[1] ?? "";
  const textOnly = clean
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const styles = (clean.match(/<style[^>]*>[\s\S]*?<\/style>/gi) ?? []).map((block) => block.replace(/<[^>]+>/g, " ")).join("\n");
  const inline = (clean.match(/style=["'][^"']+["']/gi) ?? []).join("\n");
  const colors: Array<{ value: string; evidence: DesignEvidence; name?: string }> = [];
  for (const hex of (styles + inline + clean).match(HEX_RE)?.slice(0, 30) ?? []) {
    colors.push({ value: hex, evidence: "observed" });
  }
  const fonts = fontsIn(clean);
  const tokens: DesignToken[] = [
    ...colorTokens(colors),
    ...fontTokens(fonts, "observed"),
    ...parseCssVariables(styles, url).slice(0, 20),
    ...spacingTokensFromText(styles + inline).slice(0, 8),
  ];
  if (tokens.filter((token) => token.kind === "color").length === 0) {
    tokens.push({ id: "tok-color-background", kind: "color", name: "background", value: "#FFFFFF", evidence: "inferred", confidence: "low" });
    tokens.push({ id: "tok-color-foreground", kind: "color", name: "foreground", value: "#111111", evidence: "inferred", confidence: "low" });
  }
  const headingRe = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const headings: string[] = [];
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(clean)) && headings.length < 14) {
    const text = TEXT(hm[2].replace(/<[^>]+>/g, " "), 80);
    if (text) headings.push(text);
  }
  const navRe = /<nav[\s\S]*?<\/nav>/i.exec(clean)?.[0] ?? "";
  const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const navigation: DesignNavigationItem[] = [];
  const seenNav = new Set<string>();
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(navRe || clean)) && navigation.length < 14) {
    const label = TEXT(lm[2].replace(/<[^>]+>/g, " "), 30);
    const target = lm[1];
    if (!label || target.startsWith("javascript:") || seenNav.has(label)) continue;
    seenNav.add(label);
    navigation.push({ label, target: target.slice(0, 120), kind: navRe ? "nav" : "link", evidence: "observed" });
  }
  const components: DesignComponent[] = [];
  const addComponent = (name: string, kind: string, role: string, description: string) => {
    if (components.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) return;
    components.push(makeComponent({ name, kind, role, description, evidence: "observed", confidence: "medium" }));
  };
  if (/<nav[\s>]/i.test(clean)) addComponent("Navigation", "navigation", "Site navigation", "A <nav> element is present in the page HTML.");
  if (/<header[\s>]/i.test(clean)) addComponent("Header", "layout", "Page header", "A <header> element is present in the page HTML.");
  if (/<main[\s>]/i.test(clean)) addComponent("Main content", "content", "Primary content", "A <main> element is present in the page HTML.");
  if (/<footer[\s>]/i.test(clean)) addComponent("Footer", "layout", "Page footer", "A <footer> element is present in the page HTML.");
  if (/<form[\s>]/i.test(clean)) addComponent("Form", "form", "User input", "A <form> element is present in the page HTML.");
  if (/<button[\s>]/i.test(clean)) addComponent("Button", "button", "Triggers an action", "One or more <button> elements are present in the page HTML.");
  if (headings.length > 0) addComponent("Hero / heading section", "content", "Page heading", `The page has ${headings.length} heading${headings.length === 1 ? "" : "s"}, starting with "${headings[0]}".`);
  if (/<img[\s>]/i.test(clean)) addComponent("Image gallery", "media", "Images", "One or more <img> elements are present in the page HTML.");
  if (components.length === 0) addComponent("Page content", "content", "Page body", "No semantic landmark elements were found. The page structure cannot be inferred reliably.");
  const pages: DesignPage[] = [
    {
      id: `page-${slug(new URL(url).pathname === "/" ? "home" : new URL(url).pathname)}`,
      name: titleCase(title || new URL(url).hostname),
      route: new URL(url).pathname || "/",
      layout: "Observed page structure, inferred layout",
      description: TEXT(description || headings[0] || `Imported from ${url}`, 200),
      evidence: "observed",
    },
  ];
  const breakpoints: DesignSpec["breakpoints"] = [];
  const bpRe = /@media[^{]*\((?:min|max)-width\s*:\s*([\d.]+px)\)/gi;
  let bpm: RegExpExecArray | null;
  while ((bpm = bpRe.exec(styles)) && breakpoints.length < 5) {
    if (breakpoints.some((entry) => entry.width === bpm![1])) continue;
    breakpoints.push({ name: `Breakpoint ${bpm[1]}`, width: bpm[1], behavior: "Declared in the page's inline CSS media query.", evidence: "observed" });
  }
  if (breakpoints.length === 0) breakpoints.push({ name: "Responsive behavior", width: "unknown", behavior: "No inline responsive breakpoints were found. External stylesheets are not fully fetched.", evidence: "inferred" });
  const interactions: DesignInteraction[] = [];
  if (/<button[\s>]/i.test(clean)) interactions.push({ name: "Button interaction", trigger: "click", behavior: "A button is present. Its handler lives in page scripts, which Mind does not run or analyse for this import.", evidence: "observed" });
  if (/<form[\s>]/i.test(clean)) interactions.push({ name: "Form submission", trigger: "submit", behavior: "A form is present. Submission behavior is not visible in static HTML.", evidence: "observed" });
  if (/<details[\s>]/i.test(clean)) interactions.push({ name: "Expand / collapse", trigger: "click", behavior: "A <details> element provides native expand and collapse behavior.", evidence: "observed" });
  const scripts = (clean.match(/<script\b/gi) ?? []).length;
  const accessibility: string[] = [];
  const lang = /<html[^>]+lang=["']([^"']+)["']/i.exec(clean)?.[1];
  if (lang) accessibility.push(`Page language is set to "${lang}".`);
  const altCount = (clean.match(/<img[^>]+alt=/gi) ?? []).length;
  if (altCount > 0) accessibility.push(`${altCount} image alt attribute${altCount === 1 ? "" : "s"} found.`);
  if (/aria-/.test(clean)) accessibility.push("ARIA attributes are present in the page HTML.");
  accessibility.push("Mind does not run an accessibility audit. Check contrast, labels and keyboard order in the integrated UI.");
  const security: DesignSecurityFinding[] = [];
  if (scripts > 0) security.push({ level: "info", title: "Page scripts were not run", detail: `The page contains ${scripts} script tag${scripts === 1 ? "" : "s"}. Mind analysed static HTML only and did not execute scripts.` });
  if (SECRET_RULES.some((rule) => rule.re.test(clean))) security.push({ level: "high", title: "Possible credential in page source", detail: "The page HTML appears to contain a secret. The value was not stored." });
  const requirements: DesignRequirements = { framework: null, styling: styles ? ["Inline CSS"] : [], packages: [], fonts, runtime: null };
  const spec = normalizeSpec(
    { ...meta, name: title || meta.name, summary: TEXT(description || textOnly.slice(0, 200) || meta.summary, 240) },
    {
      tokens,
      pages,
      components,
      assets: [],
      navigation,
      breakpoints,
      interactions,
      accessibility,
      requirements,
      assumptions: [
        { text: "Only static HTML and inline styles were analysed. External stylesheets and scripts were not run.", evidence: "inferred" },
        { text: "Component structure is based on semantic HTML elements and headings.", evidence: "observed" },
      ],
      notes: [
        `Fetched ${url} without authentication. Access restrictions were respected.`,
        "No code from the website is copied. The spec is a reference for design decisions only.",
      ],
    },
  );
  return { spec, security };
}

/* ---------- Public entry ---------- */

function previewFromSpec(spec: DesignSpec, preview: DesignPreview | null, imageName?: string): DesignPreview {
  if (preview) return preview;
  if (spec.source.kind === "image" && imageName) return preview ?? { kind: "image", imageName, mime: spec.source.mime ?? "image/png" };
  if (spec.source.kind === "template" || spec.source.kind === "github" || spec.source.kind === "website") {
    const colors = spec.tokens.filter((token) => token.kind === "color").slice(0, 4);
    const bg = colors.find((token) => /bg|background|surface|dominant/i.test(token.name))?.value ?? "#0c0c0e";
    const fg = colors.find((token) => /text|foreground|secondary|detail/i.test(token.name))?.value ?? "#f4f4f2";
    const accent = colors.find((token) => /accent|primary|secondary/i.test(token.name))?.value ?? "#8b8b86";
    const font = spec.tokens.find((token) => token.kind === "font")?.value ?? "Inter, system-ui, sans-serif";
    const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch));
    const comps = spec.components.slice(0, 6).map((component) => `<div class="c"><b>${esc(component.name)}</b><span>${esc(component.kind)} · ${esc(component.evidence)}</span></div>`).join("");
    const nav = spec.navigation.slice(0, 5).map((entry) => `<span>${esc(entry.label)}</span>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(spec.name)} — static design preview</title><style>
*{box-sizing:border-box}body{margin:0;background:${esc(bg)};color:${esc(fg)};font-family:${esc(font)};padding:22px}
header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid ${esc(accent)}55;padding-bottom:12px;margin-bottom:18px}
nav{display:flex;gap:14px;font-size:12px;color:${esc(accent)}}h1{font-size:17px;margin:0;font-weight:550}
p{color:${esc(accent)};font-size:12px;line-height:1.5}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.c{border:1px solid ${esc(accent)}44;border-radius:9px;padding:14px;display:flex;flex-direction:column;gap:5px}
.c span{font-size:11px;color:${esc(accent)}}.note{margin-top:18px;font-size:11px;color:${esc(accent)}}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;border:1px solid #0006}
</style></head><body><header><h1>${esc(spec.name)}</h1><nav>${nav}</nav></header><p>${esc(spec.summary)}</p><div class="grid">${comps}</div><p class="note">Static preview generated from the extracted DesignSpec. Imported code and scripts are not executed.</p></body></html>`;
    return { kind: "html", html };
  }
  if (spec.source.kind === "image") return preview ?? { kind: "image", imageName: imageName ?? "image", mime: spec.source.mime ?? "image/png" };
  return { kind: "tokens", text: spec.tokens.slice(0, 24).map((token) => `${token.name}: ${token.value} (${token.evidence})`).join("\n") };
}

export async function extractDesign(input: ImportInput): Promise<ExtractedDesign> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(input.projectId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.userId)) {
    throw new DesignImportError("The project or user id is not valid.");
  }
  const now = new Date().toISOString();
  const id = makeId("dsn").toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const assets: Array<{ name: string; data: Buffer }> = [];
  let spec: DesignSpec;
  let preview: DesignPreview | null = null;
  let security: DesignSecurityFinding[] = [];
  let sourceFiles: SourceFile[] | undefined;
  let defaultName = input.name?.trim().slice(0, 80) || "";
  let source: DesignSourceInfo;
  let license: LicenseInfo = emptyLicense();

  const baseSource = (license: LicenseInfo, extra: Partial<DesignSourceInfo> = {}): DesignSourceInfo => ({
    kind: input.kind,
    label: extra.label ?? input.fileName ?? input.kind,
    detail: extra.detail ?? "",
    license,
    importedAt: now,
    ...extra,
  });

  if (input.kind === "image") {
    const mime = (input.mime ?? "").toLowerCase();
    if (!["image/png", "image/jpeg", "image/webp"].includes(mime)) {
      throw new DesignImportError("Unsupported image type. Use PNG, JPG, JPEG or WebP.");
    }
    const filename = (input.fileName ?? "design.png").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    if (!/\.(png|jpe?g|webp)$/i.test(filename)) throw new DesignImportError("The image file name has an unsupported extension.");
    const buffer = Buffer.from(input.dataBase64 ?? "", "base64");
    if (buffer.length === 0) throw new DesignImportError("The image file is empty.");
    if (buffer.length > MAX_IMAGE_BYTES) throw new DesignImportError("This image is larger than the 8 MB limit.");
    let info: ImageInfo;
    if (mime === "image/png") info = pngInfo(buffer);
    else if (mime === "image/jpeg") {
      const size = jpegSize(buffer);
      if (!size.width) throw new DesignImportError("This JPEG image is damaged or has no readable size.");
      info = { ...size, palette: [] };
    } else {
      const size = webpSize(buffer);
      if (!size.width) throw new DesignImportError("This WebP image is damaged or has no readable size.");
      info = { ...size, palette: [] };
    }
    const name = defaultName || titleCase(filename.replace(/\.[^.]+$/, ""));
    license = emptyLicense();
    source = baseSource(license, { label: filename, filename, mime, bytes: buffer.length, detail: `Uploaded image (${mime})` });
    const meta: SpecMeta = { name, summary: `Visual design imported from ${filename}.`, source };
    spec = specFromImage(buffer, mime, filename, info, meta);
    assets.push({ name: `source${filename.slice(filename.lastIndexOf("."))}`, data: buffer });
    preview = { kind: "image", imageName: `source${filename.slice(filename.lastIndexOf("."))}`, mime, width: info.width, height: info.height };
  } else if (input.kind === "markdown") {
    const raw = (input.text ?? "").slice(0, MAX_DOC_BYTES);
    if (raw.trim().length < 8) throw new DesignImportError("The design document is empty.");
    const filename = (input.fileName ?? "DESIGN.md").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const name = defaultName || TEXT(raw.match(/^#\s+(.+)$/m)?.[1] ?? titleCase(filename.replace(/\.[^.]+$/, "")), 60);
    license = baseLicenseFromDoc(raw);
    source = baseSource(license, { label: filename, filename, mime: "text/markdown", bytes: Buffer.byteLength(raw), detail: "Uploaded design specification" });
    const parsed = parseMarkdownSpec(raw, { name, summary: `Design specification imported from ${filename}.`, source });
    spec = parsed.spec;
    security = parsed.security;
    preview = { kind: "text", text: spec.tokens.slice(0, 16).map((token) => `${token.name}: ${token.value}`).join("\n") || raw.slice(0, 500) };
  } else if (input.kind === "idea") {
    const raw = (input.text ?? "").slice(0, 8000);
    if (raw.trim().length < 12) throw new DesignImportError("Describe the design idea in at least a few words.");
    const name = defaultName || TEXT(raw.split(/[.!?\n]/)[0], 48) || "Design idea";
    license = emptyLicense();
    source = baseSource(license, { label: "Text design idea", detail: "User-written design idea", bytes: Buffer.byteLength(raw) });
    const parsed = parseIdeaSpec(raw, { name, summary: TEXT(raw, 220), source });
    spec = parsed.spec;
    security = parsed.security;
    preview = { kind: "text", text: raw };
  } else if (input.kind === "template") {
    const buffer = Buffer.from(input.dataBase64 ?? "", "base64");
    if (buffer.length === 0) throw new DesignImportError("The ZIP file is empty.");
    if (buffer.length > MAX_ZIP_BYTES) throw new DesignImportError("This ZIP file is larger than the 40 MB limit.");
    const filename = (input.fileName ?? "template.zip").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    if (!/\.zip$/i.test(filename)) throw new DesignImportError("Frontend template imports must be .zip files.");
    const zip = extractZip(buffer);
    const strip = stripCommonRoot(zip.entries.map((entry) => entry.path));
    const allEntries = zip.entries.map((entry) => ({ path: strip(entry.path), data: entry.data, size: entry.size }));
    const licenseFile = allEntries.find((entry) => LICENSE_RE.test(entry.path.split("/").pop() ?? ""));
    license = detectLicense({ filePath: licenseFile?.path ?? null, text: licenseFile ? licenseFile.data.toString("utf8").slice(0, 60_000) : "", githubSpdx: null, githubName: null });
    const textEntries = allEntries
      .filter((entry) => /\.(tsx|jsx|ts|js|mjs|cjs|vue|svelte|html|htm|css|scss|sass|less|json|md|txt|svg)$/i.test(entry.path) && !looksBinary(entry.data))
      .map((entry) => ({ path: entry.path, content: entry.data.toString("utf8"), bytes: entry.size }));
    if (textEntries.length === 0) throw new DesignImportError("The ZIP archive has no frontend source files Mind can inspect.");
    const pkg = textEntries.find((entry) => /(^|\/)package\.json$/.test(entry.path) && entry.path.split("/").length <= 2);
    let pkgName = "";
    try {
      pkgName = pkg ? String((JSON.parse(pkg.content) as { name?: string }).name ?? "") : "";
    } catch { /* handled by inspector */ }
    const name = defaultName || titleCase(pkgName.replace(/^@[^/]+\//, "")) || titleCase(filename.replace(/\.zip$/i, ""));
    source = baseSource(license, { label: filename, filename, mime: "application/zip", bytes: buffer.length, detail: "Uploaded frontend template archive" });
    const inspected = inspectFrontend(textEntries, { name, summary: `Frontend template imported from ${filename}.`, source }, license);
    spec = inspected.spec;
    sourceFiles = inspected.sourceFiles;
    security = [...zip.warnings, ...inspected.security].slice(0, 24);
    spec.source.filesInspected = inspected.sourceFiles.length;
    spec.source.truncated = zip.skipped > 0;
    preview = previewFromSpec(spec, null);
  } else if (input.kind === "github") {
    const parsed = parseRepoInput(input.url ?? "");
    if (!parsed.ok) throw new DesignImportError(parsed.message);
    const { owner, repo } = parsed.value;
    let repoSummary;
    try {
      repoSummary = await fetchRepository(owner, repo);
    } catch (cause) {
      throw githubToDesignError(cause);
    }
    const ref = parsed.value.branch || repoSummary.defaultBranch || "main";
    let commit: { sha: string; date: string };
    try {
      commit = await resolveCommit(owner, repo, ref);
    } catch (cause) {
      throw githubToDesignError(cause);
    }
    let tarball: Buffer;
    try {
      tarball = await downloadTarball(owner, repo, commit.sha);
    } catch (cause) {
      throw githubToDesignError(cause);
    }
    let tarResult;
    try {
      tarResult = extractTarGz(
        tarball,
        { maxFiles: 900, maxTotalBytes: 34 * 1024 * 1024, maxFileBytes: 1024 * 1024 },
        (path) => !SKIP_DIR.test(path) && (CODE_EXT.test(path) || STYLE_EXT.test(path) || CONFIG_EXT.test(path) || ASSET_EXT.test(path) || LICENSE_RE.test(path.split("/").pop() ?? "") || /\.(md|txt|svg)$/i.test(path)),
      );
    } catch {
      throw new DesignImportError("The repository archive could not be read. It may be too large or damaged.", 422);
    }
    const entries = tarResult.entries;
    const licenseFile = entries.find((entry) => LICENSE_RE.test(entry.path.split("/").pop() ?? ""));
    license = detectLicense({
      filePath: licenseFile?.path ?? null,
      text: licenseFile ? licenseFile.data.toString("utf8").slice(0, 60_000) : "",
      githubSpdx: repoSummary.license,
      githubName: repoSummary.licenseName,
    });
    const textEntries = entries
      .filter((entry) => !looksBinary(entry.data) && /\.(tsx|jsx|ts|js|mjs|cjs|vue|svelte|html|htm|css|scss|sass|less|json|md|txt|svg)$/i.test(entry.path))
      .map((entry) => ({ path: entry.path, content: entry.data.toString("utf8"), bytes: entry.size }));
    if (textEntries.length === 0) throw new DesignImportError("This repository has no frontend source files Mind can inspect.");
    const pkg = textEntries.find((entry) => /(^|\/)package\.json$/.test(entry.path) && entry.path.split("/").length <= 2);
    let pkgName = "";
    try {
      pkgName = pkg ? String((JSON.parse(pkg.content) as { name?: string }).name ?? "") : "";
    } catch { /* handled by inspector */ }
    const name = defaultName || titleCase(pkgName.replace(/^@[^/]+\//, "")) || repoSummary.name;
    source = baseSource(license, {
      label: repoSummary.fullName,
      url: repoSummary.url,
      owner,
      repo,
      branch: ref,
      commitSha: commit.sha,
      detail: repoSummary.description || "Public GitHub repository",
      truncated: tarResult.truncated,
    });
    const inspected = inspectFrontend(textEntries, { name, summary: repoSummary.description || `Frontend design imported from ${repoSummary.fullName}.`, source }, license);
    spec = inspected.spec;
    sourceFiles = inspected.sourceFiles;
    security = inspected.security.slice(0, 24);
    spec.source.filesInspected = inspected.sourceFiles.length;
    spec.source.truncated = tarResult.truncated;
    preview = previewFromSpec(spec, null);
  } else if (input.kind === "website") {
    if (!input.url) throw new DesignImportError("Enter a website URL.");
    const fetched = await fetchWebsiteHtml(input.url);
    license = emptyLicense();
    const host = new URL(fetched.url).hostname.replace(/^www\./, "");
    const name = defaultName || titleCase(host);
    source = baseSource(license, { label: fetched.url, url: fetched.url, detail: "Website reference (static HTML analysis)", mime: "text/html", bytes: Buffer.byteLength(fetched.html) });
    const parsed = parseWebsiteSpec(fetched.html, fetched.url, { name, summary: `Website reference imported from ${host}.`, source });
    spec = parsed.spec;
    security = parsed.security;
    preview = previewFromSpec(spec, null);
  } else {
    throw new DesignImportError("This import type is not supported.");
  }

  spec.source = {
    ...source,
    filesInspected: spec.source.filesInspected,
    truncated: spec.source.truncated,
    license,
  };
  spec.confidence.notes = spec.analysisNotes;
  if (spec.name.length > 80) spec.name = spec.name.slice(0, 80);

  const finalPreview = previewFromSpec(spec, preview);
  const record: DesignRecord = {
    id,
    projectId: input.projectId,
    userId: input.userId,
    createdAt: now,
    updatedAt: now,
    status: "ready",
    archived: false,
    name: spec.name,
    source: spec.source,
    spec,
    preview: finalPreview,
    security,
    integrationStatus: "none",
    ...(sourceFiles && sourceFiles.length > 0 ? { sourceFiles } : {}),
  };
  return { record, assets };
}

function baseLicenseFromDoc(text: string): LicenseInfo {
  const lower = text.toLowerCase();
  if (/all rights reserved|proprietary|confidential/.test(lower)) {
    return { ...emptyLicense(), state: "review-required", name: "Proprietary design document", reuse: "The document states restrictive terms. Confirm permission before reusing this design.", obligations: ["Confirm that you are allowed to reuse this design specification."] };
  }
  return emptyLicense();
}

function githubToDesignError(cause: unknown): DesignImportError {
  if (cause instanceof GitHubError) {
    const status = cause.kind === "not-found" ? 404 : cause.kind === "rate-limit" ? 429 : cause.kind === "too-large" ? 413 : cause.kind === "invalid" ? 400 : 502;
    return new DesignImportError(cause.message, status);
  }
  return new DesignImportError(cause instanceof Error ? cause.message : "GitHub import failed.", 502);
}
