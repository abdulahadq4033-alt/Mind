"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import type { DesignProposal, DesignRecord } from "@/lib/design/types";

/* Proposal review: file-level changes, scope, agent tasks and explicit approval. */
export function DesignProposalModal({
  proposal,
  record,
  busy,
  error,
  onClose,
  onApprove,
}: {
  proposal: DesignProposal;
  record: DesignRecord;
  busy: boolean;
  error: string;
  onClose: () => void;
  onApprove: () => void;
}) {
  const [tab, setTab] = useState<"plan" | "files" | "tasks">("plan");
  const [openFile, setOpenFile] = useState<string | null>(proposal.files[0]?.targetPath ?? null);
  const [copied, setCopied] = useState("");
  const blockedLicense = record.source.license.state === "none-detected" && (record.source.kind === "template" || record.source.kind === "github");
  const codeFiles = useMemo(() => proposal.files.filter((file) => !/\.(css)$/.test(file.targetPath) || file.targetPath.endsWith("tokens.css")), [proposal.files]);
  const totalBytes = proposal.files.reduce((sum, file) => sum + file.bytes, 0);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((value) => (value === key ? "" : value)), 1800);
    } catch {
      setCopied("");
    }
  };
  const download = (text: string, name: string) => {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="ds-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className="ds-modal" role="dialog" aria-modal="true" aria-label={`Integration proposal for ${proposal.designName}`}>
        <header className="ds-modal-head">
          <div>
            <span className="mono-label">INTEGRATION PROPOSAL · APPROVAL REQUIRED</span>
            <h2>{proposal.designName}</h2>
            <p className="ds-modal-sub">
              {proposal.source.label} · {proposal.files.length} file{proposal.files.length === 1 ? "" : "s"} · {Math.max(1, Math.round(totalBytes / 1024))} KB · no existing files overwritten
            </p>
          </div>
          <button type="button" className="ds-icon-btn" onClick={onClose} disabled={busy} aria-label="Close proposal">
            <Icon name="close" size={16} />
          </button>
        </header>

        <nav className="ds-modal-tabs" aria-label="Proposal sections">
          {(["plan", "files", "tasks"] as const).map((entry) => (
            <button key={entry} type="button" className={cx("ds-tab", tab === entry && "is-active")} onClick={() => setTab(entry)}>
              {entry === "plan" ? "Change plan" : entry === "files" ? `Files (${proposal.files.length})` : `Agent tasks (${proposal.agentTasks.length})`}
            </button>
          ))}
        </nav>

        <div className="ds-modal-body">
          {blockedLicense && (
            <div className="ds-alert is-high" role="alert">
              <Icon name="alert" size={15} />
              <div>
                <strong>No license detected — code reuse is not allowed by default.</strong>
                <p>The source code files are blocked. Only design tokens and generated starters can be proposed. Ask the author for permission before reusing the original code.</p>
              </div>
            </div>
          )}
          {error && (
            <div className="ds-alert is-high" role="alert">
              <Icon name="alert" size={15} />
              <p>{error}</p>
            </div>
          )}

          {tab === "plan" && (
            <div className="ds-plan">
              <section>
                <span className="mono-label">SUMMARY</span>
                <pre className="ds-pre">{proposal.explanation}</pre>
              </section>
              <section className="ds-plan-grid">
                <div className="ds-stat"><span>Create files</span><strong>{proposal.modifications.createFiles.length}</strong></div>
                <div className="ds-stat"><span>Modify existing files</span><strong>{proposal.modifications.modifyFiles.length}</strong></div>
                <div className="ds-stat"><span>Potential conflicts</span><strong>{proposal.compatibility.counts.conflict}</strong></div>
                <div className="ds-stat"><span>Context Graph nodes</span><strong>+{proposal.modifications.contextGraph.nodes}</strong></div>
              </section>
              <section>
                <span className="mono-label">SCOPE · {proposal.scope.length} SELECTED ITEM{proposal.scope.length === 1 ? "" : "S"}</span>
                <div className="ds-table-wrap">
                  <table className="ds-table">
                    <thead>
                      <tr><th>Item</th><th>Original source</th><th>Proposed destination</th><th>Dependencies</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {proposal.scope.map((item) => (
                        <tr key={item.id}>
                          <td><strong>{item.name}</strong><span className="ds-kind">{item.kind}</span></td>
                          <td className="ds-mono">{item.source}</td>
                          <td className="ds-mono">{item.destination}</td>
                          <td>{item.dependencies.length ? item.dependencies.join(", ") : "—"}</td>
                          <td>
                            {item.conflict ? <span className="ds-pill is-conflict">Conflict / blocked</span> : <span className="ds-pill is-ok">Add as new file</span>}
                            {item.adaptation && <p className="ds-adapt">{item.adaptation}</p>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              {proposal.modifications.packages.length > 0 && (
                <section>
                  <span className="mono-label">MISSING DEPENDENCIES · INSTALL ONLY AFTER APPROVAL</span>
                  <ul className="ds-list">
                    {proposal.modifications.packages.map((pkg) => (
                      <li key={pkg.name}><code>{pkg.name}{pkg.version ? `@${pkg.version}` : ""}</code> — {pkg.reason}</li>
                    ))}
                  </ul>
                </section>
              )}
              {proposal.adaptations.length > 0 && (
                <section>
                  <span className="mono-label">ADAPTATIONS &amp; CONFLICTS</span>
                  <ul className="ds-list">
                    {proposal.adaptations.map((entry, index) => <li key={index}>{entry}</li>)}
                  </ul>
                </section>
              )}
              <section>
                <span className="mono-label">LICENSE</span>
                <p className="ds-copy"><strong>{proposal.license.name}</strong>{proposal.license.spdx ? ` (${proposal.license.spdx})` : ""} — {proposal.license.reuse}</p>
                {proposal.license.obligations.length > 0 && (
                  <ul className="ds-list">{proposal.license.obligations.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
                )}
                {proposal.license.copyrightNotices.length > 0 && (
                  <p className="ds-copy ds-mono">Copyright notices preserved in ATTRIBUTION.md: {proposal.license.copyrightNotices.join(" · ")}</p>
                )}
              </section>
              {proposal.assumptions.length > 0 && (
                <section>
                  <span className="mono-label">UNRESOLVED ASSUMPTIONS</span>
                  <ul className="ds-list">{proposal.assumptions.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
                </section>
              )}
              <section>
                <button type="button" className="ds-btn" onClick={() => download(proposal.patch, `${proposal.id}.patch`)}>
                  <Icon name="download" size={14} /> Download patch ({Math.max(1, Math.round(proposal.patch.length / 1024))} KB)
                </button>
                <button type="button" className="ds-btn" onClick={() => void copy(proposal.patch, "patch")}>
                  <Icon name="copy" size={14} /> {copied === "patch" ? "Copied" : "Copy patch"}
                </button>
              </section>
            </div>
          )}

          {tab === "files" && (
            <div className="ds-files">
              <ul className="ds-file-list">
                {proposal.files.map((file) => (
                  <li key={file.targetPath}>
                    <button type="button" className={cx("ds-file-row", openFile === file.targetPath && "is-active")} onClick={() => setOpenFile(file.targetPath)}>
                      <span className="ds-pill is-ok">{file.action}</span>
                      <span className="ds-mono ds-file-path">{file.targetPath}</span>
                      <span className="ds-file-meta">{file.lines} lines · {file.reason}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {openFile && (() => {
                const file = proposal.files.find((entry) => entry.targetPath === openFile);
                if (!file) return null;
                return (
                  <div className="ds-file-view">
                    <div className="ds-file-head">
                      <div>
                        <span className="mono-label">PROPOSED FILE · {file.action.toUpperCase()}</span>
                        <strong className="ds-mono">{file.targetPath}</strong>
                        <p className="ds-copy">From {file.sourcePath}. {file.reason}</p>
                      </div>
                      <button type="button" className="ds-btn" onClick={() => void copy(file.content, file.targetPath)}>
                        <Icon name="copy" size={14} /> {copied === file.targetPath ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="ds-code">{file.content}</pre>
                  </div>
                );
              })()}
              {codeFiles.length === 0 && <p className="ds-empty">No files are included. Select tokens or components to generate files.</p>}
            </div>
          )}

          {tab === "tasks" && (
            <div className="ds-tasks">
              <div className="ds-alert is-info">
                <Icon name="spark" size={15} />
                <div>
                  <strong>Tasks for a coding agent</strong>
                  <p>Each task is small and self-contained: it carries only the relevant DesignSpec sections, target files and acceptance checks. No coding-agent connection is configured in this workspace, so Mind prepares the task and you hand it to your agent (OpenCode, Antigravity, Claude Code and others) by copy or download. No task edits project files by itself.</p>
                </div>
              </div>
              {proposal.agentTasks.map((task) => (
                <article key={task.id} className="ds-task">
                  <header>
                    <div>
                      <span className="mono-label">{task.id.toUpperCase()}</span>
                      <h3>{task.title}</h3>
                      <p className="ds-copy">{task.goal}</p>
                    </div>
                    <div className="ds-task-actions">
                      <button type="button" className="ds-btn" onClick={() => void copy(task.taskMarkdown, task.id)}>
                        <Icon name="copy" size={14} /> {copied === task.id ? "Copied" : "Copy task"}
                      </button>
                      <button type="button" className="ds-btn" onClick={() => download(task.taskMarkdown, `${task.id}.md`)}>
                        <Icon name="download" size={14} /> Download
                      </button>
                    </div>
                  </header>
                  <div className="ds-task-grid">
                    <div><span className="mono-label">TARGET FILES</span><ul className="ds-list">{task.targetFiles.map((entry) => <li key={entry} className="ds-mono">{entry}</li>)}</ul></div>
                    <div><span className="mono-label">REQUIRED CHANGES</span><ul className="ds-list">{task.changes.map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>
                    <div><span className="mono-label">CONSTRAINTS</span><ul className="ds-list">{task.constraints.map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>
                    <div><span className="mono-label">ACCEPTANCE &amp; VALIDATION</span><ul className="ds-list">{[...task.acceptanceCriteria, ...task.validation].map((entry, index) => <li key={index}>{entry}</li>)}</ul></div>
                  </div>
                </article>
              ))}
              {proposal.agentTasks.length === 0 && <p className="ds-empty">No agent tasks were generated.</p>}
            </div>
          )}
        </div>

        <footer className="ds-modal-foot">
          <p>Nothing changes until you approve. Approval stores the files in the project record and adds design provenance to the Project Context Graph. You can roll back later.</p>
          <div className="ds-modal-actions">
            <button type="button" className="ds-btn" onClick={onClose} disabled={busy}>Reject proposal</button>
            <button type="button" className="ds-btn is-primary" onClick={onApprove} disabled={busy || proposal.files.length === 0}>
              {busy ? <><span className="spinner" aria-hidden="true" /> Applying…</> : <><Icon name="check" size={14} /> Approve and apply {proposal.files.length} file{proposal.files.length === 1 ? "" : "s"}</>}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
