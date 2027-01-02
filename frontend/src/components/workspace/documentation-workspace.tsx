"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { useAuth } from "@/lib/auth-context";
import { ApiError } from "@/lib/api-client";
import {
  documentationService,
  type DocumentProposalItem,
  type ProjectDocumentItem,
} from "@/lib/documentation-service";
import type { Project, WorkspaceView } from "@/lib/types";

const ALL_CATEGORIES = [
  { id: "requirements", label: "Requirements" },
  { id: "components", label: "Components" },
  { id: "tables", label: "Database" },
  { id: "endpoints", label: "APIs" },
  { id: "security", label: "Security" },
  { id: "infrastructure", label: "Infrastructure" },
] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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

  const [documents, setDocuments] = useState<ProjectDocumentItem[]>([]);
  const [proposals, setProposals] = useState<DocumentProposalItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    ALL_CATEGORIES.map((c) => c.id),
  );

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await documentationService.list(userId, project.id);
      setDocuments(data.documents);
      setProposals(data.proposals);
      if (data.documents.length > 0 && !selectedDocId) {
        setSelectedDocId(data.documents[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load project documents.");
    } finally {
      setLoading(false);
    }
  }, [userId, project.id, selectedDocId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0 || !userId) return;
    const file = files[0];
    setUploading(true);
    setError(null);
    try {
      const res = await documentationService.upload(userId, project.id, file);
      setDocuments((prev) => [res.document, ...prev]);
      if (res.proposal) {
        setProposals((prev) => [res.proposal!, ...prev]);
      }
      setSelectedDocId(res.document.id);
      setSelectedCategories(ALL_CATEGORIES.map((c) => c.id));
      onToast(
        res.document.ingestion_status === "processed"
          ? `Ingested ${res.document.filename} — review context proposal.`
          : `Uploaded ${res.document.filename} with extraction warnings.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Document upload failed.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleReprocess(docId: string) {
    if (!userId) return;
    setBusyId(docId);
    setError(null);
    try {
      const res = await documentationService.reprocess(userId, project.id, docId);
      setDocuments((prev) => prev.map((d) => (d.id === docId ? res.document : d)));
      if (res.proposal) {
        setProposals((prev) => [res.proposal!, ...prev]);
      }
      onToast(`Reprocessed ${res.document.filename} (v${res.document.version}).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reprocess document.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(docId: string) {
    if (!userId) return;
    setBusyId(docId);
    setError(null);
    try {
      await documentationService.remove(userId, project.id, docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      setProposals((prev) => prev.filter((p) => p.document_id !== docId));
      if (selectedDocId === docId) setSelectedDocId(null);
      setConfirmDeleteId(null);
      onToast("Document removed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete document.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleApprove(proposalId: string) {
    if (!userId) return;
    setBusyId(proposalId);
    setError(null);
    try {
      const res = await documentationService.approveProposal(
        userId,
        project.id,
        proposalId,
        selectedCategories,
      );
      setProposals((prev) => prev.map((p) => (p.id === proposalId ? res.proposal : p)));
      await onProjectReload();
      onToast("Approved changes applied to central project context.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to approve proposal.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(proposalId: string) {
    if (!userId) return;
    setBusyId(proposalId);
    setError(null);
    try {
      const res = await documentationService.rejectProposal(userId, project.id, proposalId);
      setProposals((prev) => prev.map((p) => (p.id === proposalId ? res.proposal : p)));
      onToast("Proposal rejected. Project context unchanged.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reject proposal.");
    } finally {
      setBusyId(null);
    }
  }

  const activeDoc = documents.find((d) => d.id === selectedDocId) ?? documents[0] ?? null;
  const activeProposals = activeDoc
    ? proposals.filter((p) => p.document_id === activeDoc.id)
    : [];
  const latestProposal = activeProposals[0] ?? null;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "340px 1fr",
        height: "100%",
        background: "var(--bg)",
        color: "var(--paper)",
      }}
    >
      {/* Left column: Upload & Document List */}
      <aside
        style={{
          borderRight: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "16px 18px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
              DOCUMENTATION INGESTION
            </div>
            <h2 style={{ fontSize: 15, fontWeight: 500, marginTop: 2 }}>
              Project Knowledge
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: "6px 12px", fontSize: 12 }}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? "Ingesting..." : "Upload doc"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.md,.markdown,.txt"
            style={{ display: "none" }}
            onChange={(e) => void handleFiles(e.target.files)}
          />
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleFiles(e.dataTransfer.files);
          }}
          style={{
            margin: "14px 16px 10px",
            padding: "14px",
            border: "1px dashed rgba(246, 244, 238, 0.2)",
            borderRadius: 4,
            background: "rgba(255, 255, 255, 0.02)",
            fontSize: 12,
            color: "var(--muted)",
          }}
        >
          Drop PDF, DOCX, Markdown, or TXT specifications here to extract requirements,
          components, schemas, and API contracts into central project context.
        </div>

        {error && (
          <div
            role="alert"
            style={{
              margin: "0 16px 10px",
              padding: "8px 10px",
              border: "1px solid rgba(239, 68, 68, 0.4)",
              background: "rgba(239, 68, 68, 0.08)",
              borderRadius: 4,
              fontSize: 12,
              color: "#fca5a5",
            }}
          >
            {error}
          </div>
        )}

        <div style={{ flex: 1, overflowY: "auto", padding: "6px 12px 16px" }}>
          {loading ? (
            <p style={{ padding: 12, fontSize: 12, color: "var(--dim)" }}>
              Loading documents...
            </p>
          ) : documents.length === 0 ? (
            <div style={{ padding: "24px 12px", textAlign: "center", color: "var(--dim)", fontSize: 12 }}>
              No documents ingested yet for {project.name}.
            </div>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              {documents.map((doc) => {
                const isSelected = activeDoc?.id === doc.id;
                const docProp = proposals.find((p) => p.document_id === doc.id);
                return (
                  <li
                    key={doc.id}
                    style={{
                      border: `1px solid ${isSelected ? "rgba(246, 244, 238, 0.4)" : "var(--border)"}`,
                      borderRadius: 4,
                      background: isSelected ? "rgba(246, 244, 238, 0.05)" : "#0d0d0d",
                      padding: "10px 12px",
                      cursor: "pointer",
                    }}
                    onClick={() => setSelectedDocId(doc.id)}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {doc.filename}
                      </span>
                      <span className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
                        v{doc.version}
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 11, color: "var(--muted)" }}>
                      <span>{doc.file_ext.toUpperCase()} · {formatBytes(doc.file_size_bytes)}</span>
                      <span>·</span>
                      <span style={{ color: doc.ingestion_status === "failed" ? "#fca5a5" : "var(--paper)" }}>
                        {doc.ingestion_status}
                      </span>
                      {docProp && (
                        <>
                          <span>·</span>
                          <span className="mono-label" style={{ fontSize: 10 }}>
                            {docProp.status}
                          </span>
                        </>
                      )}
                    </div>
                    {doc.error_message && (
                      <div style={{ marginTop: 6, fontSize: 11, color: "#fca5a5" }}>
                        {doc.error_message}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ padding: "3px 8px", fontSize: 11 }}
                        disabled={busyId === doc.id}
                        onClick={() => void handleReprocess(doc.id)}
                      >
                        Reprocess
                      </button>
                      {confirmDeleteId === doc.id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ padding: "3px 8px", fontSize: 11, color: "#fca5a5" }}
                            disabled={busyId === doc.id}
                            onClick={() => void handleDelete(doc.id)}
                          >
                            Confirm remove
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ padding: "3px 8px", fontSize: 11 }}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          onClick={() => setConfirmDeleteId(doc.id)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Right column: Impact Analysis & Context Proposal Review */}
      <main style={{ overflowY: "auto", padding: "22px 28px 90px" }}>
        {!activeDoc ? (
          <div style={{ maxWidth: 560, marginTop: 40, color: "var(--muted)" }}>
            <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
              CENTRAL PROJECT CONTEXT
            </div>
            <h3 style={{ fontSize: 18, fontWeight: 500, color: "var(--paper)", marginTop: 6 }}>
              Upload a project specification to analyze impact
            </h3>
            <p style={{ fontSize: 13, lineHeight: 1.6, marginTop: 8 }}>
              Mind extracts requirements, architecture components, database entities, API
              endpoints, security controls, and infrastructure changes, then lets you review
              and approve updates before applying them across all workspaces and MCP agents.
            </p>
          </div>
        ) : (
          <div style={{ maxWidth: 880, display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, borderBottom: "1px solid var(--border)", paddingBottom: 14 }}>
              <div>
                <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
                  SOURCE DOCUMENT · VERSION {activeDoc.version}
                </div>
                <h2 style={{ fontSize: 18, fontWeight: 500, marginTop: 4 }}>{activeDoc.filename}</h2>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                  Last processed:{" "}
                  {activeDoc.last_processed_at
                    ? new Date(activeDoc.last_processed_at).toLocaleString()
                    : "Not yet processed"}
                </p>
              </div>
              {latestProposal && (
                <span
                  className="mono-label"
                  style={{
                    padding: "4px 10px",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    fontSize: 11,
                    textTransform: "uppercase",
                  }}
                >
                  {latestProposal.status.replace("_", " ")}
                </span>
              )}
            </div>

            {latestProposal && (
              <>
                <section
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    background: "#0d0d0d",
                    padding: "14px 16px",
                  }}
                >
                  <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
                    IMPACT ANALYSIS
                  </div>
                  <p style={{ fontSize: 13, marginTop: 6, lineHeight: 1.5 }}>
                    {latestProposal.summary}
                  </p>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    {(latestProposal.impact_analysis.affected_workspaces ?? []).map((ws) => (
                      <button
                        key={ws}
                        type="button"
                        onClick={() => onOpenView(ws as WorkspaceView)}
                        style={{
                          padding: "3px 9px",
                          borderRadius: 3,
                          border: "1px solid rgba(246, 244, 238, 0.22)",
                          background: "rgba(246, 244, 238, 0.04)",
                          color: "var(--paper)",
                          fontSize: 11,
                          cursor: "pointer",
                        }}
                      >
                        Affects: {ws} ↗
                      </button>
                    ))}
                  </div>

                  {(latestProposal.impact_analysis.new_components ?? []).length > 0 && (
                    <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>
                      New components:{" "}
                      <strong style={{ color: "var(--paper)" }}>
                        {latestProposal.impact_analysis.new_components!.join(", ")}
                      </strong>
                    </p>
                  )}

                  {(latestProposal.impact_analysis.conflicts ?? []).length > 0 && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: "8px 10px",
                        border: "1px solid rgba(245, 158, 11, 0.4)",
                        borderRadius: 4,
                        fontSize: 12,
                        color: "#fcd34d",
                      }}
                    >
                      Potential conflicts detected:{" "}
                      {latestProposal.impact_analysis.conflicts!
                        .map((c) => c.reason || `${c.existing} vs ${c.incoming}`)
                        .join("; ")}
                    </div>
                  )}
                </section>

                {/* Category selection & review actions */}
                {latestProposal.status === "pending" && (
                  <section
                    style={{
                      border: "1px solid rgba(246, 244, 238, 0.22)",
                      borderRadius: 4,
                      background: "#111110",
                      padding: "14px 16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                    }}
                  >
                    <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
                      SELECT CONTEXT SECTIONS TO APPLY
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                      {ALL_CATEGORIES.map((cat) => {
                        const checked = selectedCategories.includes(cat.id);
                        return (
                          <label
                            key={cat.id}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              fontSize: 12,
                              cursor: "pointer",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedCategories((prev) =>
                                  checked ? prev.filter((x) => x !== cat.id) : [...prev, cat.id],
                                )
                              }
                            />
                            {cat.label}
                          </label>
                        );
                      })}
                    </div>
                    <div style={{ display: "flex", gap: 10 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === latestProposal.id || selectedCategories.length === 0}
                        onClick={() => void handleApprove(latestProposal.id)}
                      >
                        {busyId === latestProposal.id ? "Applying..." : "Approve & update context"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busyId === latestProposal.id}
                        onClick={() => void handleReject(latestProposal.id)}
                      >
                        Reject
                      </button>
                    </div>
                  </section>
                )}

                {/* Extracted details preview */}
                <section
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: 12,
                  }}
                >
                  {[
                    {
                      title: "Requirements",
                      items: (latestProposal.extracted_data.requirements ?? []).map(
                        (r) => r.detail || r.title || "",
                      ),
                    },
                    {
                      title: "Components",
                      items: (latestProposal.extracted_data.components ?? []).map(
                        (c) => `${c.name ?? "Component"} (${c.type ?? "backend"})`,
                      ),
                    },
                    {
                      title: "Database Entities",
                      items: (latestProposal.extracted_data.tables ?? []).map(
                        (t) => `${t.name ?? "table"}: ${(t.columns ?? []).join(", ")}`,
                      ),
                    },
                    {
                      title: "API Endpoints",
                      items: (latestProposal.extracted_data.endpoints ?? []).map(
                        (e) => `${e.method ?? "GET"} ${e.path ?? "/"}`,
                      ),
                    },
                    {
                      title: "Security Controls",
                      items: (latestProposal.extracted_data.security ?? []).map(
                        (s) => s.control || s.detail || "",
                      ),
                    },
                    {
                      title: "Infrastructure",
                      items: (latestProposal.extracted_data.infrastructure ?? []).map(
                        (i) => i.service || i.detail || "",
                      ),
                    },
                  ]
                    .filter((group) => group.items.length > 0)
                    .map((group) => (
                      <div
                        key={group.title}
                        style={{
                          border: "1px solid var(--border)",
                          borderRadius: 4,
                          background: "#0d0d0d",
                          padding: "12px 14px",
                        }}
                      >
                        <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)" }}>
                          {group.title.toUpperCase()} ({group.items.length})
                        </div>
                        <ul style={{ margin: "8px 0 0", paddingLeft: 16, fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>
                          {group.items.map((txt, idx) => (
                            <li key={idx}>{txt}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </section>
              </>
            )}

            {/* Extracted Markdown preview */}
            {activeDoc.extracted_preview && (
              <section
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  background: "#0a0a0a",
                  padding: "12px 14px",
                }}
              >
                <div className="mono-label" style={{ fontSize: 10, color: "var(--dim)", display: "flex", alignItems: "center", gap: 6 }}>
                  <Icon name="book" size={12} />
                  EXTRACTED DOCUMENT PREVIEW
                </div>
                <pre
                  style={{
                    marginTop: 8,
                    whiteSpace: "pre-wrap",
                    fontSize: 11.5,
                    lineHeight: 1.55,
                    color: "var(--muted)",
                    fontFamily: "var(--font-mono)",
                  }}
                >
                  {activeDoc.extracted_preview}
                </pre>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
