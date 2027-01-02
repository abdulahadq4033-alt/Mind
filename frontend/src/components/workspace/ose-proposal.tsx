"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import {
  openSourceService,
} from "@/lib/opensource-service";
import type {
  CompatibilityStatus,
  IntegrationProposal,
  LicenseState,
  RepoFileContent,
} from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Shared labels                                                       */
/* ------------------------------------------------------------------ */

export const LICENSE_STATE_META: Record<
  LicenseState,
  { label: string; tone: "ok" | "warn" | "danger"; short: string }
> = {
  identified: {
    label: "License identified",
    tone: "ok",
    short: "Permissive reuse with minimal conditions.",
  },
  "attribution-required": {
    label: "License requires attribution",
    tone: "ok",
    short: "Reuse is allowed. Keep the license text and copyright notice.",
  },
  "additional-obligations": {
    label: "License has additional obligations",
    tone: "warn",
    short: "Extra conditions apply. Review them before reuse.",
  },
  "review-required": {
    label: "License compatibility requires review",
    tone: "warn",
    short: "The license needs a manual review before reuse.",
  },
  "none-detected": {
    label: "No license detected",
    tone: "danger",
    short: "Not freely reusable. Ask the owner for permission before use.",
  },
};

export const COMPAT_META: Record<
  CompatibilityStatus,
  { label: string; tone: "ok" | "warn" | "danger" | "muted" }
> = {
  compatible: { label: "Compatible", tone: "ok" },
  adaptation: { label: "Needs adaptation", tone: "warn" },
  conflict: { label: "Conflict", tone: "danger" },
  unknown: { label: "Needs confirmation", tone: "muted" },
};

function errorText(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message;
  return fallback;
}

function friendlyDate(iso: string): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toISOString().slice(0, 10);
}

function ghFileUrl(
  url: string,
  sha: string,
  path: string,
  lineStart?: number,
  lineEnd?: number,
): string {
  const encoded = path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const anchor =
    lineStart && lineStart > 0
      ? `#L${lineStart}${lineEnd && lineEnd > lineStart ? `-L${lineEnd}` : ""}`
      : "";
  return `${url}/blob/${sha}/${encoded}${anchor}`;
}

/* ------------------------------------------------------------------ */
/* Source preview                                                      */
/* ------------------------------------------------------------------ */

type PreviewState = {
  loading: boolean;
  error: string;
  file: RepoFileContent | null;
};

export function SourcePreview({
  analysisId,
  repositoryUrl,
  commitSha,
  filePath,
  lineStart,
  lineEnd,
}: {
  analysisId: string;
  repositoryUrl: string;
  commitSha: string;
  filePath: string;
  lineStart?: number;
  lineEnd?: number;
}) {
  const [state, setState] = useState<PreviewState>({
    loading: true,
    error: "",
    file: null,
  });
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ loading: true, error: "", file: null });
    setExpanded(false);
    openSourceService
      .getFile(analysisId, filePath)
      .then((file) => {
        if (active) setState({ loading: false, error: "", file });
      })
      .catch((cause) => {
        if (!active) return;
        setState({
          loading: false,
          error: errorText(cause, "Could not load the file preview."),
          file: null,
        });
      });
    return () => {
      active = false;
    };
  }, [analysisId, filePath, attempt]);

  const github = ghFileUrl(repositoryUrl, commitSha, filePath, lineStart, lineEnd);

  if (state.loading) {
    return (
      <div className="ose-preview">
        <span className="mono-label">SOURCE PREVIEW</span>
        <p className="ose-loading-line">Loading source from the pinned snapshot…</p>
      </div>
    );
  }
  if (state.error || !state.file) {
    return (
      <div className="ose-preview">
        <span className="mono-label">SOURCE PREVIEW</span>
        <div className="ose-inline-error" role="alert">
          <span>{state.error || "The file preview is empty."}</span>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const lines = state.file.content.split("\n");
  const focusStart = lineStart && lineStart > 0 ? lineStart : 1;
  const windowStart = expanded ? 1 : Math.max(1, focusStart - 4);
  const windowSize = expanded ? Math.min(lines.length, 420) : lineStart ? 46 : 28;
  const shown = lines.slice(windowStart - 1, windowStart - 1 + windowSize);
  const hasMore = lines.length > windowStart - 1 + windowSize;

  return (
    <div className="ose-preview">
      <div className="ose-preview-head">
        <span className="mono-label">SOURCE PREVIEW</span>
        <span className="ose-preview-meta">
          {state.file.language} · {state.file.lines.toLocaleString()} lines
          {state.file.truncated ? " · preview truncated" : ""}
        </span>
      </div>
      <pre className="ose-code" tabIndex={0} aria-label={`Source preview of ${filePath}`}>
        {shown.map((line, index) => {
          const number = windowStart + index;
          const emphasis = Boolean(
            lineStart && number >= lineStart && number <= (lineEnd ?? lineStart),
          );
          return (
            <span
              key={number}
              className={cx("ose-code-line", emphasis && "is-emphasis")}
            >
              <span className="ose-ln">{number}</span>
              <code>{line.replace(/\t/g, "  ").slice(0, 220)}</code>
            </span>
          );
        })}
        {shown.length === 0 && <span className="ose-code-line"><span className="ose-ln">1</span><code>(empty file)</code></span>}
      </pre>
      {hasMore && !expanded && (
        <p className="ose-preview-note">
          Showing {shown.length} of {lines.length.toLocaleString()} lines. Large
          files are not shown in full here.
        </p>
      )}
      <div className="ose-preview-actions">
        <button
          type="button"
          className="ose-link-btn"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show concise preview" : "Expand preview"}
        </button>
        <a
          className="ose-gh-link"
          href={github}
          target="_blank"
          rel="noreferrer"
        >
          <Icon name="external" size={12} />
          Open on GitHub at {commitSha.slice(0, 7)}
          {lineStart && lineStart > 0
            ? ` · lines ${lineStart}${lineEnd && lineEnd > lineStart ? `–${lineEnd}` : ""}`
            : ""}
        </a>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Integration proposal sheet                                          */
/* ------------------------------------------------------------------ */

export type AppliedState = { ok: boolean; note: string } | null;

export function ProposalSheet({
  proposal,
  approving,
  applied,
  applyError,
  onApprove,
  onClose,
  onDownloadPatch,
  onOpenContextGraph,
}: {
  proposal: IntegrationProposal;
  approving: boolean;
  applied: AppliedState;
  applyError: string;
  onApprove: () => void;
  onClose: () => void;
  onDownloadPatch: () => void;
  onOpenContextGraph: () => void;
}) {
  const [ack, setAck] = useState(false);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const licenseMeta = LICENSE_STATE_META[proposal.license.state];
  const compat = proposal.compatibility;
  const needsAck =
    proposal.license.state === "none-detected" ||
    proposal.license.state === "review-required" ||
    proposal.license.state === "additional-obligations" ||
    compat.counts.conflict > 0;
  const success = Boolean(applied?.ok);

  useEffect(() => {
    setAck(false);
    setOpenFile(null);
  }, [proposal.id]);

  return (
    <div className="ose-modal-backdrop" role="presentation">
      <section
        className="ose-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Integration proposal"
        data-ose-proposal="1"
        data-ose-applied={success ? "true" : "false"}
      >
        <header className="ose-modal-head">
          <div>
            <span className="mono-label">
              {success ? "INTEGRATION COMPLETE" : "INTEGRATION PROPOSAL · NOT SAVED"}
            </span>
            <h2>{proposal.source.fullName}</h2>
          </div>
          <button
            type="button"
            className="ose-icon-btn"
            onClick={onClose}
            aria-label="Close proposal"
            disabled={approving}
          >
            <Icon name="close" size={15} />
          </button>
        </header>

        <div className="ose-modal-body">
          {success && applied ? (
            <div className="ose-applied" role="status">
              <span className="ose-applied-mark" aria-hidden="true">
                <Icon name="check" size={16} />
              </span>
              <div>
                <h3>Integration applied to {proposal.source.fullName}</h3>
                <p>{applied.note}</p>
                <p className="ose-hint">
                  Files are stored in the project record under{" "}
                  <code>
                    {proposal.modifications.addFiles[0]?.split("/").slice(0, 3).join("/")}/
                  </code>
                  . The Project Context Graph now shows each imported component with
                  open-source provenance, commit, license, and source path. No existing
                  project file or component was overwritten. Mind did not run
                  repository code or tests.
                </p>
                <div className="ose-applied-actions">
                  <button
                    type="button"
                    className="ose-primary"
                    onClick={onOpenContextGraph}
                  >
                    <Icon name="relation" size={14} />
                    View in Context Graph
                  </button>
                  <button type="button" className="ose-secondary" onClick={onClose}>
                    Done
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <section className="ose-sheet-section">
                <h3>Source</h3>
                <dl className="ose-sheet-grid">
                  <div><dt>Repository</dt><dd>{proposal.source.fullName}</dd></div>
                  <div><dt>Owner</dt><dd>{proposal.source.owner}</dd></div>
                  <div><dt>URL</dt><dd><a href={proposal.source.url} target="_blank" rel="noreferrer">{proposal.source.url}</a></dd></div>
                  <div><dt>Branch</dt><dd>{proposal.source.branch}</dd></div>
                  <div><dt>Commit SHA</dt><dd><code>{proposal.source.commitSha.slice(0, 12)}</code></dd></div>
                  <div><dt>Analyzed at</dt><dd>{friendlyDate(proposal.source.analysisTimestamp)}</dd></div>
                  <div>
                    <dt>License</dt>
                    <dd>
                      <span className={cx("ose-badge", `ose-badge--${licenseMeta.tone}`)}>
                        {licenseMeta.label}
                      </span>{" "}
                      {proposal.license.spdx ?? proposal.license.name}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="ose-sheet-section">
                <h3>Selected components ({proposal.selected.length})</h3>
                <div className="ose-pill-row">
                  {proposal.selected.map((entry) => (
                    <span key={entry.nodeId} className="ose-pill">
                      <strong>{entry.name}</strong>
                      <small>{entry.path ?? entry.type}</small>
                    </span>
                  ))}
                </div>
                <h4>Required files ({proposal.requiredFiles.length})</h4>
                <ul className="ose-file-list">
                  {proposal.requiredFiles.map((file) => (
                    <li key={file.path}>
                      <code>{file.path}</code>
                      <small>{file.reason}</small>
                    </li>
                  ))}
                </ul>
                {proposal.optionalFiles.length > 0 && (
                  <>
                    <h4>
                      Optional files ({proposal.optionalFiles.length})
                      {proposal.modifications.addFiles.some((path) =>
                        proposal.optionalFiles.some((file) => path.endsWith(file.path)),
                      )
                        ? " · included"
                        : " · not included"}
                    </h4>
                    <ul className="ose-file-list is-muted">
                      {proposal.optionalFiles.map((file) => (
                        <li key={file.path}>
                          <code>{file.path}</code>
                          <small>{file.reason}</small>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section className="ose-sheet-section">
                <h3>Integration requirements</h3>
                <h4>External packages ({proposal.externalPackages.length})</h4>
                {proposal.externalPackages.length === 0 ? (
                  <p className="ose-hint">No external packages are needed by the scoped files.</p>
                ) : (
                  <ul className="ose-req-list">
                    {proposal.externalPackages.map((pkg) => (
                      <li key={`${pkg.ecosystem}:${pkg.name}`}>
                        <code>{pkg.install}</code>
                        <small>
                          {pkg.dependencyType}
                          {pkg.alreadyPresent ? " · already in project stack" : " · to add"}
                        </small>
                      </li>
                    ))}
                  </ul>
                )}
                <h4>Environment variables ({proposal.envVars.length})</h4>
                {proposal.envVars.length === 0 ? (
                  <p className="ose-hint">No environment variables are read by the scoped files.</p>
                ) : (
                  <ul className="ose-req-list">
                    {proposal.envVars.map((entry) => (
                      <li key={entry.name}>
                        <code>{entry.name}</code>
                        <small>{entry.files.join(", ")}</small>
                      </li>
                    ))}
                  </ul>
                )}
                <h4>Configuration and frameworks</h4>
                <p className="ose-sheet-text">
                  {proposal.config.length > 0
                    ? `Config files in scope: ${proposal.config.join(", ")}. `
                    : ""}
                  {proposal.frameworkRequirements.length > 0
                    ? `Framework and runtime requirements: ${proposal.frameworkRequirements.join(", ")}.`
                    : "No framework requirement was detected."}
                </p>
              </section>

              <section className="ose-sheet-section">
                <h3>License review</h3>
                <div className={cx("ose-license-block", `ose-license-block--${licenseMeta.tone}`)}>
                  <div className="ose-license-head">
                    <span className={cx("ose-badge", `ose-badge--${licenseMeta.tone}`)}>
                      {licenseMeta.label}
                    </span>
                    <strong>
                      {proposal.license.name}
                      {proposal.license.spdx ? ` · ${proposal.license.spdx}` : ""}
                    </strong>
                  </div>
                  <p>{proposal.license.reuse}</p>
                  {proposal.license.obligations.length > 0 && (
                    <ul>
                      {proposal.license.obligations.map((entry) => (
                        <li key={entry}>{entry}</li>
                      ))}
                    </ul>
                  )}
                  <dl className="ose-sheet-grid">
                    <div><dt>License file</dt><dd>{proposal.license.file ?? "none found"}</dd></div>
                    <div><dt>Attribution</dt><dd>{proposal.license.attributionRequired ? "required" : "not required"}</dd></div>
                  </dl>
                  {proposal.license.copyrightNotices.length > 0 && (
                    <ul className="ose-notice-list">
                      {proposal.license.copyrightNotices.map((notice) => (
                        <li key={notice}>{notice}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              <section className="ose-sheet-section">
                <h3>Compatibility with your project</h3>
                <div className="ose-compat-summary">
                  {(["compatible", "adaptation", "conflict", "unknown"] as CompatibilityStatus[]).map(
                    (status) => (
                      <span key={status} className={cx("ose-badge", `ose-badge--${COMPAT_META[status].tone}`)}>
                        {compat.counts[status]} {COMPAT_META[status].label.toLowerCase()}
                      </span>
                    ),
                  )}
                </div>
                <p className="ose-sheet-text">
                  {compat.projectStack.length > 0
                    ? `Project stack: ${compat.projectStack.join(", ")}.`
                    : "The project does not record a technology stack."}{" "}
                  {compat.repoStack.length > 0
                    ? `Selected code stack: ${compat.repoStack.join(", ")}.`
                    : ""}
                </p>
                <ul className="ose-findings">
                  {compat.findings.map((finding) => (
                    <li key={finding.id} className={cx("ose-finding", `ose-finding--${COMPAT_META[finding.status].tone}`)}>
                      <div className="ose-finding-head">
                        <span className="ose-finding-area">{finding.area}</span>
                        <span className={cx("ose-badge", `ose-badge--${COMPAT_META[finding.status].tone}`)}>
                          {COMPAT_META[finding.status].label}
                        </span>
                      </div>
                      <strong>{finding.title}</strong>
                      <p>{finding.detail}</p>
                      {finding.evidence.length > 0 && (
                        <ul className="ose-finding-evidence">
                          {finding.evidence.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="ose-sheet-section">
                <h3>Security review</h3>
                {proposal.security.length === 0 ? (
                  <p className="ose-hint">
                    No static security findings were recorded in the scoped files. This is not a
                    guarantee that the code is safe. Mind never runs repository code.
                  </p>
                ) : (
                  <ul className="ose-findings">
                    {proposal.security.map((finding) => (
                      <li key={finding.id} className="ose-finding ose-finding--warn">
                        <div className="ose-finding-head">
                          <span className="ose-finding-area">{finding.category.replace("-", " ")}</span>
                          <span className={cx("ose-badge", finding.severity === "high" ? "ose-badge--danger" : "ose-badge--warn")}>
                            {finding.severity}
                          </span>
                        </div>
                        <strong>{finding.title}</strong>
                        <p>
                          {finding.detail}
                          {finding.path ? ` (${finding.path}${finding.line ? `:${finding.line}` : ""})` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="ose-hint">
                  Security notes are review prompts from static checks. Open-source code is not
                  automatically safe.
                </p>
              </section>

              <section className="ose-sheet-section">
                <h3>Proposed modifications</h3>
                <ul className="ose-mod-list">
                  <li>
                    <span>Files to add</span>
                    <strong>{proposal.modifications.addFiles.length}</strong>
                  </li>
                  <li>
                    <span>Existing files to modify</span>
                    <strong>{proposal.modifications.modifyFiles.length}</strong>
                  </li>
                  <li>
                    <span>Files that may conflict</span>
                    <strong>{proposal.modifications.conflictFiles.length}</strong>
                  </li>
                  <li>
                    <span>Project components to add to the Context Graph</span>
                    <strong>{proposal.modifications.contextGraph.nodes.length}</strong>
                  </li>
                </ul>
                <p className="ose-sheet-text">
                  Imported files go to a new directory under{" "}
                  <code>{proposal.modifications.addFiles[0]?.split("/").slice(0, 2).join("/") ?? "integrations"}/</code>{" "}
                  with their original layout, so relative imports stay valid and no existing
                  project file is overwritten. Context Graph nodes:{" "}
                  {proposal.modifications.contextGraph.nodes.join(", ") || "none"}.
                </p>
                {proposal.modifications.install.length > 0 && (
                  <>
                    <h4>Install commands</h4>
                    <ul className="ose-req-list">
                      {proposal.modifications.install.map((command) => (
                        <li key={command}><code>{command}</code></li>
                      ))}
                    </ul>
                  </>
                )}
                <div className="ose-patch-head">
                  <h4>Files and diff preview</h4>
                  <button type="button" className="ose-secondary" onClick={onDownloadPatch}>
                    <Icon name="download" size={13} />
                    Download patch (.patch)
                  </button>
                </div>
                <ul className="ose-diff-list">
                  {proposal.files.map((file) => {
                    const open = openFile === file.sourcePath;
                    return (
                      <li key={file.sourcePath} className="ose-diff-item">
                        <button
                          type="button"
                          className="ose-diff-toggle"
                          onClick={() => setOpenFile(open ? null : file.sourcePath)}
                          aria-expanded={open}
                        >
                          <span className="ose-diff-tag">ADD</span>
                          <code>{file.targetPath}</code>
                          <small>
                            {file.lines} lines · {file.reason}
                            {file.truncated ? " · truncated" : ""}
                          </small>
                        </button>
                        {open && (
                          <pre className="ose-diff-code" tabIndex={0}>
                            {file.content
                              .split("\n")
                              .slice(0, 160)
                              .map((line, index) => (
                                <span key={index} className="ose-diff-line">+{line}</span>
                              ))}
                            {file.content.split("\n").length > 160 && (
                              <span className="ose-diff-line ose-diff-more">
                                … preview stops at 160 lines. Download the patch for the full file.
                              </span>
                            )}
                          </pre>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="ose-sheet-section">
                <h3>How this fits your project</h3>
                <p className="ose-explanation">{proposal.explanation}</p>
                <p className="ose-hint">
                  Integration planner: {proposal.engine.label} · {proposal.engine.note}
                </p>
              </section>

              {needsAck && (
                <label className="ose-ack">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(event) => setAck(event.target.checked)}
                  />
                  <span>
                    {proposal.license.state === "none-detected"
                      ? "I understand that no license was detected and that this code is not freely reusable."
                      : compat.counts.conflict > 0 && !["attribution-required", "identified"].includes(proposal.license.state)
                        ? "I reviewed the license conditions and the compatibility conflicts. I want to proceed with this proposal."
                        : compat.counts.conflict > 0
                          ? "I reviewed the compatibility conflicts and want to proceed with this proposal."
                          : "I reviewed the license conditions and want to proceed with this proposal."}
                  </span>
                </label>
              )}
              {applyError && (
                <div className="ose-inline-error ose-apply-error" role="alert">
                  <span>{applyError}</span>
                  <button type="button" onClick={onApprove} disabled={approving}>
                    Try again
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {!success && (
          <footer className="ose-modal-foot">
            <p className="ose-modal-note">
              Workflow: analysis → selection → dependencies → compatibility → license → proposal
              → approval → integration. Nothing changes until you approve.
            </p>
            <div className="ose-modal-actions">
              <button
                type="button"
                className="ose-secondary ose-reject"
                onClick={onClose}
                disabled={approving}
              >
                Reject
              </button>
              <button
                type="button"
                className="ose-primary ose-approve"
                onClick={onApprove}
                disabled={approving || (needsAck && !ack)}
              >
                {approving ? "Integrating…" : "Approve & Integrate"}
              </button>
            </div>
          </footer>
        )}
      </section>
    </div>
  );
}
