"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import {
  analyzeLocalCodebase,
  createProjectFromImport,
  guessProjectNameFromFiles,
  proposalFromRepoAnalysis,
  readLocalFiles,
  type ImportAnalysis,
} from "@/lib/codebase-import";
import { openSourceService } from "@/lib/opensource-service";
import type { Project } from "@/lib/types";

type Stage = { id: string; label: string; detail: string; status: "pending" | "active" | "done" | "failed" };

const LOCAL_STAGE_DEFS: Array<{ id: string; label: string }> = [
  { id: "read", label: "Read project structure" },
  { id: "languages", label: "Detect programming languages and frameworks" },
  { id: "sides", label: "Identify frontend and backend" },
  { id: "components", label: "Discover components and modules" },
  { id: "data", label: "Inspect API and database structure" },
  { id: "dependencies", label: "Analyse dependencies and config files" },
  { id: "security", label: "Inspect authentication and security structure" },
  { id: "relationships", label: "Extract architectural relationships" },
  { id: "graph", label: "Draft the initial Project Context Graph" },
];

const REPO_STAGE_DEFS: Array<{ id: string; label: string }> = [
  { id: "validate", label: "Validate repository address" },
  { id: "fetch", label: "Fetch repository tree and commit reference" },
  { id: "languages", label: "Detect languages and frameworks" },
  { id: "components", label: "Extract components and relationships" },
  { id: "review", label: "Check license, security, and reuse conditions" },
  { id: "graph", label: "Draft the initial Project Context Graph" },
];

function initStages(defs: Array<{ id: string; label: string }>): Stage[] {
  return defs.map((stage) => ({ ...stage, detail: "", status: "pending" }));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function StageList({ stages }: { stages: Stage[] }) {
  return (
    <ol className="plan-stages import-stages" aria-live="polite">
      {stages.map((stage, index) => (
        <li key={stage.id} className={cx("plan-stage", `is-${stage.status}`)}>
          <span className="plan-stage-marker" aria-hidden="true">
            {stage.status === "done" ? (
              <Icon name="check" size={12} />
            ) : (
              <span>{String(index + 1).padStart(2, "0")}</span>
            )}
          </span>
          <span className="plan-stage-copy">
            <strong>{stage.label}</strong>
            {stage.detail && <span>{stage.detail}</span>}
          </span>
          {stage.status === "active" && <span className="plan-stage-pulse" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function EvidenceTag({ level }: { level: "confirmed" | "inferred" | "uncertain" }) {
  return (
    <span className={cx("import-tag", `is-${level}`)}>
      {level === "confirmed" ? "Confirmed from source" : level === "inferred" ? "AI-inferred" : "Needs confirmation"}
    </span>
  );
}

function AnalysisReview({
  analysis,
  name,
  onNameChange,
  included,
  onToggle,
  editing,
  error,
  creating,
  onBack,
  onApprove,
}: {
  analysis: ImportAnalysis;
  name: string;
  onNameChange: (value: string) => void;
  included: Set<string>;
  onToggle: (id: string) => void;
  editing: boolean;
  error: string;
  creating: boolean;
  onBack: () => void;
  onApprove: () => void;
}) {
  const confirmed = analysis.components.filter((component) => component.level === "confirmed").length;
  const inferred = analysis.components.filter((component) => component.level === "inferred").length;
  const uncertain = analysis.components.filter((component) => component.level === "uncertain").length;

  return (
    <div className="import-review">
      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Project</h3>
          <span className="mono-label">REVIEW BEFORE APPROVAL</span>
        </div>
        <div className="plan-name-field">
          <label className="form-label" htmlFor="import-project-name">
            Project name
          </label>
          <input
            id="import-project-name"
            className="form-input"
            type="text"
            value={name}
            maxLength={60}
            onChange={(event) => onNameChange(event.target.value)}
          />
        </div>
        <div className="import-summary-grid">
          <div>
            <span className="mono-label">FILES</span>
            <strong>{analysis.fileCount.toLocaleString()}</strong>
          </div>
          <div>
            <span className="mono-label">LANGUAGES</span>
            <strong>{analysis.languages.length}</strong>
          </div>
          <div>
            <span className="mono-label">COMPONENTS</span>
            <strong>{analysis.components.length}</strong>
          </div>
          <div>
            <span className="mono-label">RELATIONSHIPS</span>
            <strong>{analysis.edges.length}</strong>
          </div>
        </div>
        {analysis.source === "repository" && analysis.repository && (
          <dl className="import-facts">
            <div>
              <dt>Repository</dt>
              <dd>
                <a href={analysis.repository.url} target="_blank" rel="noreferrer noopener">
                  {analysis.repository.fullName}
                </a>
              </dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>{analysis.repository.branch || "default"}</dd>
            </div>
            <div>
              <dt>Commit</dt>
              <dd>
                <code>{analysis.repository.commitSha.slice(0, 12)}</code>
              </dd>
            </div>
            <div>
              <dt>License</dt>
              <dd>
                {analysis.repository.licenseName}
                {analysis.repository.licenseSpdx ? ` (${analysis.repository.licenseSpdx})` : ""}
                {analysis.repository.licenseState === "none-detected"
                  ? " · not freely reusable"
                  : analysis.repository.licenseState === "review-required" ||
                      analysis.repository.licenseState === "additional-obligations"
                    ? " · review required"
                    : ""}
              </dd>
            </div>
          </dl>
        )}
      </section>

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Detected technologies</h3>
          <span className="mono-label">
            {confirmed} CONFIRMED · {inferred} INFERRED · {uncertain} UNCERTAIN
          </span>
        </div>
        {analysis.techStack.length === 0 ? (
          <p className="plan-hint">No technology was detected from the available files.</p>
        ) : (
          <ul className="plan-tech import-tech">
            {analysis.techStack.map((tech) => (
              <li key={`${tech.role}-${tech.name}`}>
                <div>
                  <strong>{tech.name}</strong>
                  <span>{tech.role}</span>
                </div>
                <p>{tech.reason}</p>
              </li>
            ))}
          </ul>
        )}
        <div className="import-detail-row">
          <span className="mono-label">LANGUAGES</span>
          <div className="plan-chips">
            {analysis.languages.length === 0 ? (
              <span>none detected</span>
            ) : (
              analysis.languages.slice(0, 12).map((language) => (
                <span key={language.name}>
                  {language.name} · {language.percent != null ? `${language.percent}%` : `${language.files} files`}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="import-detail-row">
          <span className="mono-label">CONFIG FILES</span>
          <div className="plan-chips">
            {analysis.configFiles.length === 0 ? (
              <span>none detected</span>
            ) : (
              analysis.configFiles.slice(0, 12).map((config) => <span key={config}>{config}</span>)
            )}
          </div>
        </div>
        <div className="import-detail-row">
          <span className="mono-label">API STRUCTURE</span>
          <div className="plan-chips">
            {analysis.apiStyles.length === 0 ? (
              <span>not detected</span>
            ) : (
              analysis.apiStyles.map((style) => <span key={style}>{style}</span>)
            )}
          </div>
        </div>
        <div className="import-detail-row">
          <span className="mono-label">DATABASES</span>
          <div className="plan-chips">
            {analysis.databases.length === 0 ? (
              <span>not detected</span>
            ) : (
              analysis.databases.map((database) => <span key={database}>{database}</span>)
            )}
          </div>
        </div>
      </section>

      <section className="plan-block">
        <div className="plan-block-head">
          <h3>Components to add to the graph</h3>
          <span className="mono-label">{included.size} SELECTED</span>
        </div>
        <p className="plan-hint">
          Confirmed items come from source files. Inferred relationships are AI estimates and are not verified facts.
          Remove anything that does not belong in this project.
        </p>
        <ul className="import-components">
          {analysis.components.map((component) => {
            const checked = included.has(component.id);
            return (
              <li key={component.id} className={cx("import-component", checked && "is-checked")}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(component.id)}
                  />
                  <span className="import-component-main">
                    <strong>{component.name}</strong>
                    <small>{component.description}</small>
                    {component.evidence.length > 0 && (
                      <small className="import-evidence">{component.evidence.join(" · ")}</small>
                    )}
                  </span>
                  <EvidenceTag level={component.level} />
                </label>
              </li>
            );
          })}
          {analysis.components.length === 0 && (
            <li className="import-empty-line">No component was detected. You can add components in the graph after import.</li>
          )}
        </ul>
        {analysis.edges.length > 0 && (
          <>
            <h4>Detected relationships</h4>
            <ul className="plan-connections">
              {analysis.edges.map((edge) => (
                <li key={`${edge.from}-${edge.to}`}>
                  {analysis.components.find((component) => component.id === edge.from)?.name ?? edge.from} →{" "}
                  {analysis.components.find((component) => component.id === edge.to)?.name ?? edge.to}
                  {edge.label ? ` · ${edge.label}` : ""} · {edge.level === "confirmed" ? "confirmed" : "inferred"}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {(analysis.concerns.length > 0 || analysis.uncertain.length > 0) && (
        <section className="plan-block">
          <div className="plan-block-head">
            <h3>Review notes</h3>
            <span className="mono-label">NOT VERIFIED FACTS</span>
          </div>
          {analysis.concerns.length > 0 && (
            <>
              <h4>Potential concerns</h4>
              <ul className="plan-deps">
                {analysis.concerns.map((concern, index) => (
                  <li key={`concern-${index}`}>{concern}</li>
                ))}
              </ul>
            </>
          )}
          {analysis.uncertain.length > 0 && (
            <>
              <h4>Items that need your confirmation</h4>
              <ul className="plan-deps">
                {analysis.uncertain.map((item, index) => (
                  <li key={`uncertain-${index}`}>{item}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {error && (
        <p className="plan-alert" role="alert">
          <Icon name="alert" size={14} />
          {error}
        </p>
      )}

      <div className="import-actions">
        <button type="button" className="button button-ghost btn-sm" onClick={onBack} disabled={creating}>
          Back
        </button>
        <button
          type="button"
          className="button button-light btn-sm"
          onClick={onApprove}
          disabled={creating || !editing || name.trim().length < 2}
        >
          {creating ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Creating project…
            </>
          ) : (
            <>
              Approve and open graph
              <Icon name="arrow-right" size={14} />
            </>
          )}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Local code import                                                   */
/* ------------------------------------------------------------------ */

export function LocalCodeImport({
  userId,
  onCreated,
}: {
  userId: string;
  onCreated: (project: Project) => void;
}) {
  const [step, setStep] = useState<"select" | "analyzing" | "review">("select");
  const [stages, setStages] = useState<Stage[]>(initStages(LOCAL_STAGE_DEFS));
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [name, setName] = useState("");
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [fileCount, setFileCount] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const zipRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const aliveRef = useRef(true);

  useEffect(
    () => () => {
      aliveRef.current = false;
    },
    [],
  );

  const setStage = (id: string, status: Stage["status"], detail = "") =>
    setStages((previous) =>
      previous.map((stage) => (stage.id === id ? { ...stage, status, detail } : stage)),
    );

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError("");
    setStep("analyzing");
    setStages(initStages(LOCAL_STAGE_DEFS));
    try {
      setStage("read", "active");
      const entries = await readLocalFiles(fileList);
      if (!aliveRef.current) return;
      if (entries.length === 0) {
        throw new Error("No files were found in this selection. Select a project folder or ZIP archive.");
      }
      setFileCount(entries.length);
      setTotalBytes(entries.reduce((sum, entry) => sum + entry.size, 0));
      const detectedName = guessProjectNameFromFiles(entries) || "Imported project";
      setName(detectedName);
      setStage("read", "done", `${entries.length.toLocaleString()} files read`);
      await wait(180);

      setStage("languages", "active");
      await wait(160);
      const result = analyzeLocalCodebase(detectedName, entries);
      if (!aliveRef.current) return;
      setStage(
        "languages",
        "done",
        `${result.languages.length} language${result.languages.length === 1 ? "" : "s"}${
          result.frameworks.length ? ` · ${result.frameworks.slice(0, 3).join(", ")}` : ""
        }`,
      );
      await wait(160);

      setStage("sides", "active");
      await wait(140);
      setStage(
        "sides",
        "done",
        result.frontendDirs.length || result.backendDirs.length
          ? `Frontend: ${result.frontendDirs.join(", ") || "not detected"} · Backend: ${result.backendDirs.join(", ") || "not detected"}`
          : "No clear frontend or backend folder was detected",
      );
      await wait(140);

      setStage("components", "active");
      await wait(150);
      setStage("components", "done", `${result.components.length} component${result.components.length === 1 ? "" : "s"} detected`);
      await wait(140);

      setStage("data", "active");
      await wait(140);
      setStage(
        "data",
        "done",
        `${result.apiStyles.length ? result.apiStyles[0] : "No API style"} · ${
          result.databases.join(", ") || "no database detected"
        }`,
      );
      await wait(140);

      setStage("dependencies", "active");
      await wait(140);
      setStage("dependencies", "done", `${result.configFiles.length} configuration file${result.configFiles.length === 1 ? "" : "s"} found`);
      await wait(140);

      setStage("security", "active");
      await wait(140);
      const auth = result.components.find((component) => component.type === "auth");
      setStage("security", "done", auth ? "Authentication structure inferred" : "No authentication structure detected");
      await wait(140);

      setStage("relationships", "active");
      await wait(150);
      setStage("relationships", "done", `${result.edges.length} relationship${result.edges.length === 1 ? "" : "s"} inferred`);
      await wait(150);

      setStage("graph", "active");
      await wait(180);
      setStage("graph", "done", "Initial graph draft is ready for review");
      if (!aliveRef.current) return;
      setAnalysis(result);
      setIncluded(
        new Set(
          result.components
            .filter((component) => component.level !== "uncertain")
            .map((component) => component.id),
        ),
      );
      setStep("review");
    } catch (cause) {
      if (!aliveRef.current) return;
      setError(cause instanceof Error ? cause.message : "Mind could not read these files. Try again.");
      setStep("select");
    }
  };

  const approve = async () => {
    if (!analysis || creating) return;
    if (name.trim().length < 2) {
      setError("Give the project a name of at least 2 characters.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const filtered: ImportAnalysis = {
        ...analysis,
        name: name.trim(),
        components: analysis.components.filter((component) => included.has(component.id)),
        edges: analysis.edges.filter((edge) => included.has(edge.from) && included.has(edge.to)),
      };
      const project = await createProjectFromImport(userId, filtered, { name: name.trim() });
      if (aliveRef.current) onCreated(project);
    } catch (cause) {
      if (aliveRef.current) {
        setError(cause instanceof Error ? cause.message : "The project could not be created. Try again.");
      }
    } finally {
      if (aliveRef.current) setCreating(false);
    }
  };

  if (step === "analyzing") {
    return (
      <div className="import-flow">
        <div className="import-flow-head">
          <span className="mono-label">ANALYSING CODEBASE</span>
          <h3>Reading your project structure</h3>
          <p>Mind reads file names and small configuration files. It does not run your code.</p>
        </div>
        <StageList stages={stages} />
        <p className="plan-progress-note">Nothing is saved until you review and approve the detected architecture.</p>
      </div>
    );
  }

  if (step === "review" && analysis) {
    return (
      <AnalysisReview
        analysis={analysis}
        name={name}
        onNameChange={setName}
        included={included}
        onToggle={(id) =>
          setIncluded((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        editing
        error={error}
        creating={creating}
        onBack={() => {
          setStep("select");
          setError("");
        }}
        onApprove={() => void approve()}
      />
    );
  }

  return (
    <div className="import-flow">
      <div className="import-flow-head">
        <span className="mono-label">IMPORT MY CODE</span>
        <h3>Bring your existing codebase</h3>
        <p>Select a ZIP archive, a project folder, or a set of files. Mind detects the structure before anything is saved.</p>
      </div>

      <input
        ref={zipRef}
        className="sr-only"
        type="file"
        accept=".zip,application/zip"
        aria-label="Upload ZIP archive"
        onChange={(event) => void handleFiles(event.target.files)}
      />
      <input
        ref={folderRef}
        className="sr-only"
        type="file"
        multiple
        aria-label="Select project folder"
        // webkitdirectory is supported by Chromium and Firefox.
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        onChange={(event) => void handleFiles(event.target.files)}
      />

      <div
        className={cx("import-drop", dragOver && "is-over")}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          void handleFiles(event.dataTransfer.files);
        }}
      >
        <span className="import-drop-ico" aria-hidden="true">
          <Icon name="folder" size={22} />
        </span>
        <strong>Drop a ZIP archive or project folder here</strong>
        <span>or choose one of the options below</span>
        <div className="import-drop-actions">
          <button type="button" className="button button-light btn-sm" onClick={() => zipRef.current?.click()}>
            <Icon name="download" size={14} />
            Upload ZIP archive
          </button>
          <button type="button" className="button button-ghost btn-sm" onClick={() => folderRef.current?.click()}>
            <Icon name="folder" size={14} />
            Select project folder
          </button>
        </div>
      </div>

      <div className="import-note-row">
        <span className="mono-label">SUPPORTED</span>
        <p>
          ZIP archives, local folders (where the browser allows folder selection), and loose files. File names and small
          manifests are read in this browser. Imported code is treated as untrusted data and is never executed.
        </p>
      </div>

      {fileCount > 0 && (
        <p className="plan-hint">
          Last selection: {fileCount.toLocaleString()} files · {formatBytes(totalBytes)}
        </p>
      )}
      {error && (
        <p className="plan-alert" role="alert">
          <Icon name="alert" size={14} />
          {error}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Open-source repository import                                       */
/* ------------------------------------------------------------------ */

function parseGitHubUrl(value: string): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, message: "Enter a GitHub repository URL." };
  let candidate = trimmed;
  if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(trimmed)) candidate = `https://github.com/${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, message: "This is not a valid URL. Use https://github.com/owner/repository." };
  }
  if (!/(^|\.)github\.com$/i.test(parsed.hostname)) {
    return { ok: false, message: "Only GitHub repository URLs are supported right now." };
  }
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 2) {
    return { ok: false, message: "Include the owner and repository name: https://github.com/owner/repository." };
  }
  return { ok: true, url: `https://github.com/${parts[0]}/${parts[1].replace(/\.git$/i, "")}` };
}

export function RepositoryImport({
  userId,
  onCreated,
}: {
  userId: string;
  onCreated: (project: Project) => void;
}) {
  const [step, setStep] = useState<"url" | "analyzing" | "review" | "error">("url");
  const [stages, setStages] = useState<Stage[]>(initStages(REPO_STAGE_DEFS));
  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [urlError, setUrlError] = useState("");
  const [errorKind, setErrorKind] = useState<"access" | "failed" | "">("");
  const [error, setError] = useState("");
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [name, setName] = useState("");
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const aliveRef = useRef(true);
  const lastRequestRef = useRef<{ url: string; branch: string }>({ url: "", branch: "" });

  useEffect(
    () => () => {
      aliveRef.current = false;
    },
    [],
  );

  const setStage = (id: string, status: Stage["status"], detail = "") =>
    setStages((previous) =>
      previous.map((stage) => (stage.id === id ? { ...stage, status, detail } : stage)),
    );

  const runAnalysis = async (targetUrl: string, targetBranch: string) => {
    lastRequestRef.current = { url: targetUrl, branch: targetBranch };
    setStep("analyzing");
    setStages(initStages(REPO_STAGE_DEFS));
    setError("");
    setErrorKind("");
    try {
      setStage("validate", "active");
      await wait(120);
      setStage("validate", "done", targetUrl.replace(/^https?:\/\//, ""));
      setStage("fetch", "active", "Reading the public repository snapshot from GitHub");
      const raw = await openSourceService.analyze(targetUrl, targetBranch.trim() || undefined);
      if (!aliveRef.current) return;
      setStage("fetch", "done", `${raw.repository.defaultBranch ? `Default branch ${raw.repository.defaultBranch} · ` : ""}commit ${raw.commitSha.slice(0, 7)}`);
      await wait(140);
      setStage("languages", "active");
      await wait(140);
      setStage("languages", "done", raw.languages.slice(0, 3).map((entry) => `${entry.name} ${entry.percent}%`).join(" · ") || "No language detected");
      await wait(140);
      setStage("components", "active");
      await wait(150);
      setStage("components", "done", `${raw.clusters.length} folders · ${raw.stats.filesAnalyzed.toLocaleString()} files analyzed`);
      await wait(140);
      setStage("review", "active");
      await wait(140);
      setStage(
        "review",
        "done",
        `${raw.license.name}${raw.security.length ? ` · ${raw.security.length} security finding${raw.security.length === 1 ? "" : "s"}` : ""}`,
      );
      await wait(140);
      setStage("graph", "active");
      await wait(160);
      const result = proposalFromRepoAnalysis(raw);
      setStage("graph", "done", `${result.components.length} components drafted`);
      if (!aliveRef.current) return;
      setAnalysis(result);
      setName(raw.repository.name);
      setIncluded(new Set(result.components.map((component) => component.id)));
      setStep("review");
    } catch (cause) {
      if (!aliveRef.current) return;
      const message =
        cause instanceof Error ? cause.message : "The repository could not be analyzed. Try again.";
      const access = /private|not found|404|403|permission|auth/i.test(message);
      setErrorKind(access ? "access" : "failed");
      setError(message);
      setStages((previous) =>
        previous.map((stage) =>
          stage.status === "active" ? { ...stage, status: "failed" } : stage,
        ),
      );
      setStep("error");
    }
  };

  const submitUrl = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseGitHubUrl(url);
    if (!parsed.ok) {
      setUrlError(parsed.message);
      return;
    }
    setUrlError("");
    setUrl(parsed.url);
    void runAnalysis(parsed.url, branch);
  };

  const approve = async () => {
    if (!analysis || creating) return;
    if (name.trim().length < 2) {
      setCreateError("Give the project a name of at least 2 characters.");
      return;
    }
    setCreating(true);
    setCreateError("");
    try {
      const filtered: ImportAnalysis = {
        ...analysis,
        name: name.trim(),
        components: analysis.components.filter((component) => included.has(component.id)),
        edges: analysis.edges.filter((edge) => included.has(edge.from) && included.has(edge.to)),
      };
      const project = await createProjectFromImport(userId, filtered, { name: name.trim() });
      if (aliveRef.current) onCreated(project);
    } catch (cause) {
      if (aliveRef.current) {
        setCreateError(cause instanceof Error ? cause.message : "The project could not be created. Try again.");
      }
    } finally {
      if (aliveRef.current) setCreating(false);
    }
  };

  const selectedIncluded = useMemo(() => included, [included]);

  if (step === "analyzing") {
    return (
      <div className="import-flow">
        <div className="import-flow-head">
          <span className="mono-label">ANALYSING REPOSITORY</span>
          <h3>{lastRequestRef.current.url.replace(/^https?:\/\/github\.com\//, "")}</h3>
          <p>Mind reads the public repository snapshot from GitHub at a pinned commit. No repository code is executed.</p>
        </div>
        <StageList stages={stages} />
        <p className="plan-progress-note">Nothing is saved until you review and approve the detected architecture.</p>
      </div>
    );
  }

  if (step === "error") {
    return (
      <div className="import-flow">
        <div className="import-flow-head">
          <span className="mono-label">{errorKind === "access" ? "NO REPOSITORY ACCESS" : "ANALYSIS FAILED"}</span>
          <h3>{errorKind === "access" ? "Mind cannot read this repository" : "The repository analysis did not finish"}</h3>
          <p>
            {errorKind === "access"
              ? "This repository may be private, removed, or rate-limited. Private repository access needs a connected GitHub account, which is not available in this build."
              : "The analysis service returned an error. Check the URL and your connection, then try again."}
          </p>
        </div>
        <p className="plan-alert" role="alert">
          <Icon name="alert" size={14} />
          {error}
        </p>
        <div className="import-actions">
          <button type="button" className="button button-ghost btn-sm" onClick={() => setStep("url")}>
            Change repository
          </button>
          <button
            type="button"
            className="button button-light btn-sm"
            onClick={() => void runAnalysis(lastRequestRef.current.url, lastRequestRef.current.branch)}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (step === "review" && analysis) {
    return (
      <AnalysisReview
        analysis={analysis}
        name={name}
        onNameChange={setName}
        included={selectedIncluded}
        onToggle={(id) =>
          setIncluded((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        editing
        error={createError}
        creating={creating}
        onBack={() => {
          setStep("url");
          setCreateError("");
        }}
        onApprove={() => void approve()}
      />
    );
  }

  return (
    <div className="import-flow">
      <div className="import-flow-head">
        <span className="mono-label">IMPORT OPEN-SOURCE REPOSITORY</span>
        <h3>Bring a public GitHub repository</h3>
        <p>Enter a repository URL. Mind identifies the project, detects its stack, and lets you choose what to import.</p>
      </div>

      <form className="import-repo-form" onSubmit={submitUrl} noValidate>
        <div className="form-field">
          <label className="form-label" htmlFor="import-repo-url">
            GitHub repository URL
          </label>
          <input
            id="import-repo-url"
            className={cx("form-input", urlError && "has-error")}
            type="url"
            value={url}
            placeholder="https://github.com/owner/repository"
            disabled={false}
            aria-invalid={urlError ? true : undefined}
            onChange={(event) => {
              setUrl(event.target.value);
              if (urlError) setUrlError("");
            }}
          />
          {urlError && (
            <p className="field-error" role="alert">
              {urlError}
            </p>
          )}
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="import-repo-branch">
            Branch or commit <span className="form-optional">Optional</span>
          </label>
          <input
            id="import-repo-branch"
            className="form-input"
            type="text"
            value={branch}
            placeholder="Default branch is used when left empty"
            maxLength={120}
            onChange={(event) => setBranch(event.target.value)}
          />
        </div>
        <button type="submit" className="button button-light btn-sm import-repo-submit">
          <Icon name="search" size={14} />
          Analyze repository
        </button>
      </form>

      <div className="import-private-state">
        <span className="mono-label">PRIVATE REPOSITORIES</span>
        <p>
          Public repositories work without sign-in. Private repository access needs a connected GitHub account and is not
          available in this build. Mind will show an access state instead of guessing.
        </p>
      </div>

      <div className="import-note-row">
        <span className="mono-label">REUSE</span>
        <p>
          Mind checks the license and reports obligations before import. Repository content is treated as untrusted data.
          Mind never runs imported code.
        </p>
      </div>
    </div>
  );
}
