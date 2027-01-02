"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api-client";
import {
  documentationService,
  type DocumentProposalItem,
  type ProjectDocumentItem,
} from "@/lib/documentation-service";
import type { Project, WorkspaceView } from "@/lib/types";

const CATEGORIES = [
  { id: "requirements", label: "Requirements" },
  { id: "components", label: "Components" },
  { id: "tables", label: "Database entities" },
  { id: "endpoints", label: "API contracts" },
  { id: "security", label: "Security controls" },
  { id: "infrastructure", label: "Infrastructure" },
] as const;

type CategoryId = (typeof CATEGORIES)[number]["id"];
type ExtractionGroup = { id: CategoryId; label: string; items: Array<{ label: string; detail: string; evidence: string }> };

const ACCEPTED = ".pdf,.docx,.md,.markdown,.txt";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string | null): string {
  if (!value) return "Not yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

type DocState = "queued" | "processing" | "awaiting-review" | "completed" | "failed";

function docState(doc: ProjectDocumentItem, proposals: DocumentProposalItem[]): DocState {
  if (doc.ingestion_status === "failed") return "failed";
  const latest = proposals.find((p) => p.document_id === doc.id);
  if (doc.ingestion_status === "pending" || doc.ingestion_status === "processing") return "queued";
  if (latest?.status === "pending") return "awaiting-review";
  return "completed";
}

const STATE_LABEL: Record<DocState, string> = {
  queued: "Queued",
  processing: "Processing",
  "awaiting-review": "Awaiting review",
  completed: "Completed",
  failed: "Failed",
};

function extractionGroups(proposal: DocumentProposalItem | null): ExtractionGroup[] {
  if (!proposal) return [];
  const data = proposal.extracted_data ?? {};
  const groups: ExtractionGroup[] = [
    {
      id: "requirements",
      label: "Requirements",
      items: (data.requirements ?? []).map((item) => ({
        label: item.title || item.kind || "Requirement",
        detail: item.detail || "",
        evidence: (item.evidence || "").trim(),
      })),
    },
    {
      id: "components",
      label: "Components",
      items: (data.components ?? []).map((item) => ({
        label: `${item.name ?? "Component"} · ${item.type ?? "backend"}`,
        detail: item.description || "",
        evidence: (item.evidence || "").trim(),
      })),
    },
    {
      id: "tables",
      label: "Database entities",
      items: (data.tables ?? []).map((item) => ({
        label: item.name ?? "table",
        detail: [...(item.columns ?? []), item.detail ?? ""].filter(Boolean).join(" · "),
        evidence: (item.evidence || "").trim(),
      })),
    },
    {
      id: "endpoints",
      label: "API contracts",
      items: (data.endpoints ?? []).map((item) => ({
        label: `${item.method ?? "GET"} ${item.path ?? "/"}`,
        detail: item.summary || "",
        evidence: (item.evidence || "").trim(),
      })),
    },
    {
      id: "security",
      label: "Security controls",
      items: (data.security ?? []).map((item) => ({
        label: item.control || "Security control",
        detail: item.detail || "",
        evidence: (item.evidence || "").trim(),
      })),
    },
    {
      id: "infrastructure",
      label: "Infrastructure",
      items: (data.infrastructure ?? []).map((item) => ({
        label: item.service || "Service",
        detail: item.detail || "",
        evidence: (item.evidence || "").trim(),
      })),
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

export function DocumentationWorkspace({
  project,
  onOpenView,
  onProjectReload,
  onToast,
}: {
  project: Project;
  onOpenView: (view: WorkspaceView) => void;
  onProjectReload: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aliveRef = useRef(true);

  const [documents, setDocuments] = useState<ProjectDocumentItem[]>([]);
  const [proposals, setProposals] = useState<DocumentProposalItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"extraction" | "preview">("extraction");
  const [selectedCategories, setSelectedCategories] = useState<CategoryId[]>(CATEGORIES.map((c) => c.id));
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await documentationService.list(userId, project.id);
      if (!aliveRef.current) return;
      setDocuments(data.documents);
      setProposals(data.proposals);
      setSelectedDocId((current) => {
        if (current && data.documents.some((doc) => doc.id === current)) return current;
        return data.documents[0]?.id ?? null;
      });
    } catch (err) {
      if (!aliveRef.current) return;
      setError(err instanceof ApiError ? err.message : "Could not load project documents.");
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [project.id, userId]);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    return () => {
      aliveRef.current = false;
    };
  }, [load]);

  useEffect(() => {
    setSelectedCategories(CATEGORIES.map((c) => c.id));
    setExpandedItems(new Set());
    setTab("extraction");
  }, [selectedDocId]);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0 || !userId) return;
    const file = files[0];
    if (!/\.(pdf|docx|md|markdown|txt)$/i.test(file.name)) {
      setError("Unsupported file type. Use PDF, DOCX, Markdown, or TXT.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await documentationService.upload(userId, project.id, file);
      setDocuments((prev) => [res.document, ...prev.filter((doc) => doc.id !== res.document.id)]);
      if (res.proposal) {
        setProposals((prev) => [res.proposal!, ...prev.filter((entry) => entry.id !== res.proposal!.id)]);
      }
      setSelectedDocId(res.document.id);
      onToast(
        res.document.ingestion_status === "processed"
          ? `Ingested ${res.document.filename}. Review the extracted context proposal.`
          : `Stored ${res.document.filename}. Ingestion needs attention.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Document upload failed.");
    } finally {
      if (aliveRef.current) setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleReprocess(docId: string) {
    if (!userId) return;
    setBusyId(docId);
    setError(null);
    try {
      const res = await documentationService.reprocess(userId, project.id, docId);
      setDocuments((prev) => prev.map((doc) => (doc.id === docId ? res.document : doc)));
      if (res.proposal) {
        setProposals((prev) => [res.proposal!, ...prev.filter((entry) => entry.id !== res.proposal!.id)]);
      }
      onToast(`Reprocessed ${res.document.filename} (v${res.document.version}).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reprocess the document.");
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  }

  async function handleDelete(docId: string) {
    if (!userId) return;
    setBusyId(docId);
    setError(null);
    try {
      await documentationService.remove(userId, project.id, docId);
      setDocuments((prev) => prev.filter((doc) => doc.id !== docId));
      setProposals((prev) => prev.filter((p) => p.document_id !== docId));
      if (selectedDocId === docId) setSelectedDocId(null);
      setConfirmDeleteId(null);
      onToast("Document removed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete the document.");
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  }

  async function handleApprove(proposalId: string) {
    if (!userId) return;
    setBusyId(proposalId);
    setError(null);
    try {
      const res = await documentationService.approveProposal(userId, project.id, proposalId, selectedCategories);
      setProposals((prev) => prev.map((p) => (p.id === proposalId ? res.proposal : p)));
      await onProjectReload();
      onToast("Approved changes applied to the central Project Context Graph.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to approve the proposal.");
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  }

  async function handleReject(proposalId: string) {
    if (!userId) return;
    setBusyId(proposalId);
    setError(null);
    try {
      const res = await documentationService.rejectProposal(userId, project.id, proposalId);
      setProposals((prev) => prev.map((p) => (p.id === proposalId ? res.proposal : p)));
      onToast("Proposal discarded. The approved graph is unchanged.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reject the proposal.");
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  }

  const dropHandlers = {
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragOver(true);
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragOver(false);
      void handleFiles(event.dataTransfer.files);
    },
  };

  const activeDoc = documents.find((doc) => doc.id === selectedDocId) ?? documents[0] ?? null;
  const activeProposals = activeDoc ? proposals.filter((p) => p.document_id === activeDoc.id) : [];
  const latestProposal = activeProposals[0] ?? null;
  const pendingProposal = activeProposals.find((p) => p.status === "pending") ?? null;
  const groups = extractionGroups(pendingProposal ?? latestProposal);
  const activeState = activeDoc ? docState(activeDoc, proposals) : null;
  const totalDocuments = documents.length;
  const awaiting = documents.filter((doc) => docState(doc, proposals) === "awaiting-review").length;

  const toggleItem = (key: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="mind-ws want-root" data-want="knowledge">
      <header className="mind-ws-head">
        <div className="mind-ws-head-main">
          <span className="mind-kicker">PROJECT KNOWLEDGE</span>
          <h1>Project Knowledge</h1>
          <p>Upload project documentation and turn it into structured architectural context. Extracted changes appear as proposals for your review before they reach the Project Context Graph.</p>
        </div>
        <div className="mind-ws-head-side">
          <div className="mind-meta-row">
            <span className="mind-kicker">PROJECT</span>
            <strong>{project.name}</strong>
            <code>{project.id}</code>
          </div>
          <div className="mind-status-row">
            <span className={cx("mind-pill", awaiting > 0 ? "is-propose" : "is-muted")}>
              <span className="mind-dot" aria-hidden="true" />
              {awaiting > 0 ? `${awaiting} awaiting review` : "No pending proposals"}
            </span>
            <span className="mind-status-note">{totalDocuments} document{totalDocuments === 1 ? "" : "s"} · PDF, DOCX, Markdown, TXT</span>
          </div>
        </div>
      </header>

      {error && (
        <div className="mind-state is-error wish-banner" role="alert">
          <Icon name="alert" size={14} />
          <span>{error}</span>
          <button type="button" className="mind-btn" onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      <div className="wnk-layout">
        <aside className="wnk-library" aria-label="Document library">
          <section
            className={cx("wnk-upload", dragOver && "is-over", uploading && "is-busy")}
            {...dropHandlers}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED}
              className="wnk-file-input"
              onChange={(event) => void handleFiles(event.target.files)}
              aria-label="Upload documentation file"
            />
            <div className="wnk-upload-ico" aria-hidden="true">
              {uploading ? <span className="spinner" /> : <Icon name="folder" size={18} />}
            </div>
            <strong>{uploading ? "Ingesting document…" : "Drop documentation here"}</strong>
            <span>PDF, DOCX, Markdown, or TXT · one file at a time</span>
            <button
              type="button"
              className="mind-btn is-primary"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="folder" size={13} />
              {uploading ? "Working…" : "Choose file"}
            </button>
          </section>

          <div className="wnk-library-head">
            <span className="mind-kicker">DOCUMENT LIBRARY</span>
            <span className="mind-kicker">{totalDocuments}</span>
          </div>

          <div className="wnk-library-list">
            {loading ? (
              <div className="mind-state" role="status"><span className="spinner" aria-hidden="true" /> Loading documents…</div>
            ) : documents.length === 0 ? (
              <div className="wnk-library-empty">
                <Icon name="book" size={16} />
                <span>No documents yet. Upload a specification, design note, or README to extract context.</span>
              </div>
            ) : (
              documents.map((doc) => {
                const state = docState(doc, proposals);
                const isActive = activeDoc?.id === doc.id;
                const latest = proposals.find((p) => p.document_id === doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    className={cx("wnk-doc", isActive && "is-active")}
                    onClick={() => setSelectedDocId(doc.id)}
                    aria-pressed={isActive}
                  >
                    <span className="wnk-doc-ico" aria-hidden="true">
                      <Icon name="book" size={14} />
                    </span>
                    <span className="wnk-doc-copy">
                      <strong>{doc.filename}</strong>
                      <small>
                        {doc.file_ext.toUpperCase()} · {formatBytes(doc.file_size_bytes)} · v{doc.version}
                      </small>
                      <small>{formatDate(doc.created_at)}</small>
                    </span>
                    <span className="wnk-doc-side">
                      <span className={cx("mind-pill", state === "failed" && "is-error", state === "awaiting-review" && "is-propose", (state === "queued" || state === "processing") && "is-muted")}>
                        {STATE_LABEL[state]}
                      </span>
                      {latest && <small>{latest.status.replace("_", " ")}</small>}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {activeDoc && (
            <div className="wnk-doc-actions">
              <button
                type="button"
                className="mind-btn"
                disabled={busyId === activeDoc.id}
                onClick={() => void handleReprocess(activeDoc.id)}
              >
                <Icon name="rotate-ccw" size={13} />
                {activeDoc.ingestion_status === "failed" ? "Retry ingestion" : "Reprocess"}
              </button>
              {confirmDeleteId === activeDoc.id ? (
                <>
                  <button type="button" className="mind-btn is-danger" disabled={busyId === activeDoc.id} onClick={() => void handleDelete(activeDoc.id)}>
                    Confirm remove
                  </button>
                  <button type="button" className="mind-btn" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                </>
              ) : (
                <button type="button" className="mind-btn is-danger" onClick={() => setConfirmDeleteId(activeDoc.id)}>
                  <Icon name="trash" size={13} /> Remove
                </button>
              )}
            </div>
          )}
        </aside>

        <main className="wnk-detail">
          {!activeDoc ? (
            <div className="wnk-empty">
              <div className="wnk-empty-mark" aria-hidden="true"><Icon name="book" size={26} /></div>
              <span className="mind-kicker">WAITING FOR SOURCE DOCUMENT</span>
              <h2>Upload a document to extract structured context.</h2>
              <p>Mind reads specifications, READMEs, and design notes. It extracts requirements, components, database entities, API contracts, security controls, and infrastructure details, then shows each item with its source excerpt so you can confirm it.</p>
              <ol className="wnk-empty-steps">
                <li><strong>Upload</strong><span>Add a PDF, DOCX, Markdown, or TXT file from the library panel.</span></li>
                <li><strong>Review</strong><span>Compare source-confirmed items with AI-inferred items.</span></li>
                <li><strong>Approve</strong><span>Selected categories are applied to the Project Context Graph.</span></li>
              </ol>
              <button type="button" className="mind-btn is-primary" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                <Icon name="folder" size={13} /> Upload documentation
              </button>
            </div>
          ) : (
            <>
              <div className="wnk-detail-head">
                <div>
                  <span className="mind-kicker">SOURCE DOCUMENT · VERSION {activeDoc.version}</span>
                  <h2>{activeDoc.filename}</h2>
                  <div className="wnk-facts">
                    <span><strong>Type</strong> {activeDoc.file_ext.toUpperCase()}</span>
                    <span><strong>Size</strong> {formatBytes(activeDoc.file_size_bytes)}</span>
                    <span><strong>Uploaded</strong> {formatDate(activeDoc.created_at)}</span>
                    <span><strong>Processed</strong> {formatDate(activeDoc.last_processed_at)}</span>
                  </div>
                </div>
                <div className="wnk-detail-state">
                  <span className={cx("mind-pill", activeState === "failed" && "is-error", activeState === "awaiting-review" && "is-propose")}>
                    <span className="mind-dot" aria-hidden="true" />
                    {activeState ? STATE_LABEL[activeState] : "Unknown"}
                  </span>
                  <span className="mind-status-note">Extraction: {latestProposal ? latestProposal.status.replace("_", " ") : "not available"}</span>
                </div>
              </div>

              {activeDoc.error_message && (
                <div className="wnk-error-box" role="alert">
                  <Icon name="alert" size={14} />
                  <div>
                    <strong>Ingestion reported a problem</strong>
                    <p>{activeDoc.error_message}</p>
                  </div>
                </div>
              )}

              <div className="wnk-tabs" role="tablist" aria-label="Document detail view">
                <button type="button" role="tab" aria-selected={tab === "extraction"} className={cx(tab === "extraction" && "is-active")} onClick={() => setTab("extraction")}>
                  Extraction &amp; review
                </button>
                <button type="button" role="tab" aria-selected={tab === "preview"} className={cx(tab === "preview" && "is-active")} onClick={() => setTab("preview")}>
                  Document preview
                </button>
              </div>

              {tab === "extraction" ? (
                <div className="wnk-extraction">
                  {!latestProposal ? (
                    <div className="mind-empty">
                      <Icon name="spark" size={18} />
                      <strong>No extraction result for this document.</strong>
                      <span>{activeDoc.ingestion_status === "failed" ? "Retry ingestion to generate a proposal." : "Use Reprocess to run extraction again."}</span>
                      <button type="button" className="mind-btn" onClick={() => void handleReprocess(activeDoc.id)} disabled={busyId === activeDoc.id}>
                        <Icon name="rotate-ccw" size={13} /> Reprocess document
                      </button>
                    </div>
                  ) : (
                    <>
                      <section className="mind-panel wnk-summary">
                        <div className="mind-panel-head">
                          <div>
                            <span className="mind-kicker">IMPACT ANALYSIS</span>
                            <h2>{latestProposal.summary || "Extracted context proposal"}</h2>
                          </div>
                          <span className={cx("mind-pill", latestProposal.status === "pending" && "is-propose", latestProposal.status === "rejected" && "is-error")}>
                            {latestProposal.status.replace("_", " ")}
                          </span>
                        </div>
                        <div className="wnk-impact-row">
                          <div>
                            <span className="mind-kicker">AFFECTED WORKSPACES</span>
                            <div className="wnk-tags">
                              {(latestProposal.impact_analysis.affected_workspaces ?? []).length === 0 ? (
                                <span className="wish-muted">None listed</span>
                              ) : (
                                latestProposal.impact_analysis.affected_workspaces!.map((ws) => (
                                  <button key={ws} type="button" className="mind-pill is-muted" onClick={() => onOpenView(ws as WorkspaceView)}>
                                    {ws} ↗
                                  </button>
                                ))
                              )}
                            </div>
                          </div>
                          {(latestProposal.impact_analysis.new_components ?? []).length > 0 && (
                            <div>
                              <span className="mind-kicker">NEW COMPONENTS</span>
                              <div className="wnk-tags">
                                {latestProposal.impact_analysis.new_components!.map((name) => <span key={name} className="mind-pill is-muted">{name}</span>)}
                              </div>
                            </div>
                          )}
                        </div>
                        {((latestProposal.impact_analysis.conflicts ?? []).length > 0 || (latestProposal.extracted_data.conflicts ?? []).length > 0) && (
                          <div className="wnk-conflict">
                            <Icon name="alert" size={13} />
                            <div>
                              <strong>Possible conflict with approved context</strong>
                              <ul>
                                {[...(latestProposal.impact_analysis.conflicts ?? []), ...(latestProposal.extracted_data.conflicts ?? [])].map((conflict, index) => (
                                  <li key={index}>{conflict.reason || `${conflict.existing ?? "Existing"} vs ${conflict.incoming ?? "incoming"}`}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        )}
                      </section>

                      {latestProposal.status === "pending" && (
                        <section className="mind-panel wnk-review">
                          <div className="mind-panel-head">
                            <div>
                              <span className="mind-kicker">REVIEW BEFORE APPROVAL</span>
                              <h2>Approve selected categories into the Project Context Graph</h2>
                            </div>
                          </div>
                          <div className="wnk-category-checks">
                            {CATEGORIES.map((category) => {
                              const count = groups.find((group) => group.id === category.id)?.items.length ?? 0;
                              const checked = selectedCategories.includes(category.id);
                              return (
                                <label key={category.id} className={cx("wnk-check", checked && "is-checked", count === 0 && "is-empty")}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={count === 0}
                                    onChange={() => setSelectedCategories((prev) => checked ? prev.filter((id) => id !== category.id) : [...prev, category.id])}
                                  />
                                  <span>{category.label}</span>
                                  <small>{count}</small>
                                </label>
                              );
                            })}
                          </div>
                          <div className="wnk-review-actions">
                            <button
                              type="button"
                              className="mind-btn is-primary"
                              disabled={busyId === latestProposal.id || selectedCategories.length === 0}
                              onClick={() => void handleApprove(latestProposal.id)}
                            >
                              <Icon name="check" size={13} />
                              {busyId === latestProposal.id ? "Applying…" : "Approve & update context"}
                            </button>
                            <button
                              type="button"
                              className="mind-btn"
                              disabled={busyId === latestProposal.id}
                              onClick={() => void handleReject(latestProposal.id)}
                            >
                              <Icon name="close" size={13} /> Reject proposal
                            </button>
                            <span className="wish-muted">Rejecting discards this proposal and leaves the approved graph unchanged.</span>
                          </div>
                        </section>
                      )}

                      {groups.length === 0 ? (
                        <div className="mind-empty">
                          <Icon name="book" size={18} />
                          <strong>No structured items were extracted.</strong>
                          <span>Reprocess the document or check the preview for its extracted text.</span>
                        </div>
                      ) : (
                        <div className="wnk-groups">
                          {groups.map((group) => {
                            const confirmed = group.items.filter((item) => item.evidence).length;
                            const inferred = group.items.length - confirmed;
                            const category = CATEGORIES.find((c) => c.id === group.id);
                            const selected = !pendingProposal || selectedCategories.includes(group.id);
                            return (
                              <section key={group.id} className={cx("mind-panel wnk-group", !selected && "is-muted")}>
                                <div className="mind-panel-head">
                                  <div>
                                    <span className="mind-kicker">{group.label.toUpperCase()}</span>
                                    <h2>{group.items.length} item{group.items.length === 1 ? "" : "s"}</h2>
                                  </div>
                                  <div className="wnk-legend">
                                    {confirmed > 0 && <span className="mind-pill is-confirmed">{confirmed} source-confirmed</span>}
                                    {inferred > 0 && <span className="mind-pill is-inferred">{inferred} AI-inferred</span>}
                                  </div>
                                </div>
                                <ul className="wnk-items">
                                  {group.items.map((item, index) => {
                                    const key = `${group.id}-${index}`;
                                    const open = expandedItems.has(key);
                                    const hasEvidence = Boolean(item.evidence);
                                    return (
                                      <li key={key} className="wnk-item">
                                        <button type="button" className="wnk-item-head" onClick={() => toggleItem(key)} aria-expanded={open}>
                                          <Icon name={open ? "minus" : "plus"} size={12} />
                                          <span className="wnk-item-copy">
                                            <strong>{item.label}</strong>
                                            {item.detail && <small>{item.detail}</small>}
                                          </span>
                                          <span className={cx("mind-pill", hasEvidence ? "is-confirmed" : "is-inferred")}>
                                            {hasEvidence ? "Source-confirmed" : "AI-inferred"}
                                          </span>
                                        </button>
                                        {open && (
                                          <div className="wnk-item-body">
                                            {item.detail && <p className="wnk-item-detail">{item.detail}</p>}
                                            {hasEvidence ? (
                                              <blockquote className="wnk-excerpt">
                                                <span className="mind-kicker">SOURCE EXCERPT</span>
                                                <p>{item.evidence}</p>
                                              </blockquote>
                                            ) : (
                                              <p className="wnk-inferred-note">
                                                <Icon name="spark" size={12} />
                                                Inferred by Mind extraction. No direct source excerpt was matched. Confirm this item before relying on it.
                                              </p>
                                            )}
                                            {category && (
                                              <button type="button" className="mind-btn" onClick={() => setTab("preview")}>
                                                <Icon name="book" size={13} /> Open document preview
                                              </button>
                                            )}
                                          </div>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              </section>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <section className="mind-panel wnk-preview">
                  <div className="mind-panel-head">
                    <div>
                      <span className="mind-kicker">EXTRACTED DOCUMENT TEXT · FIRST 800 CHARACTERS</span>
                      <h2>{activeDoc.filename}</h2>
                    </div>
                  </div>
                  {activeDoc.extracted_preview ? (
                    <pre tabIndex={0}><code>{activeDoc.extracted_preview}</code></pre>
                  ) : (
                    <div className="mind-empty">
                      <Icon name="book" size={18} />
                      <strong>No extracted text preview is available.</strong>
                      <span>Reprocess the document to extract its text.</span>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
