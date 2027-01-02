"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Icon } from "@/components/icon";
import { PixelMark, cx } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { designService, assetUrlFor, DesignServiceError } from "@/lib/design-service";
import { buildDesignProjectProfile } from "@/lib/design/integrate";
import type {
  DesignAskResponse,
  DesignCompatReport,
  DesignFindingStatus,
  DesignImportKind,
  DesignProjectProfile,
  DesignProposal,
  DesignRecord,
  DesignSelection,
  DesignSummary,
} from "@/lib/design/types";
import type { Project } from "@/lib/types";
import type { UiFlowGraph } from "@/lib/design/flows";
import { DesignProposalModal } from "@/components/workspace/design-proposal";
import { FlowGraphWorkspace } from "@/components/workspace/flow-graph";

type Props = {
  project: Project;
  onApplyDesignIntegration: (proposal: DesignProposal, record: DesignRecord) => Promise<{ ok: boolean; note: string }>;
  onRevertDesignIntegration: (integrationId: string) => Promise<{ ok: boolean; note: string }>;
  onSaveFlows: (graphs: UiFlowGraph[], note: string) => Promise<{ ok: boolean; note: string }>;
  onOpenView: (view: string) => void;
  onToast: (message: string) => void;
};

type SourceTab = {
  kind: DesignImportKind;
  label: string;
  short: string;
  hint: string;
  formats: string;
};

const SOURCES: SourceTab[] = [
  { kind: "image", label: "Upload visual design", short: "Image", hint: "Screenshots, wireframes and mockups.", formats: "PNG, JPG, JPEG, WebP · up to 8 MB" },
  { kind: "markdown", label: "Upload DESIGN.md or Markdown", short: "DESIGN.md", hint: "Design rules, tokens and component specs.", formats: "DESIGN.md, design.md, .md, .markdown, .txt · up to 512 KB" },
  { kind: "template", label: "Import frontend ZIP", short: "Frontend ZIP", hint: "React, Next.js, Vite, HTML/CSS/JS/TS.", formats: "ZIP archive · up to 40 MB · no scripts are run" },
  { kind: "github", label: "Import GitHub repository", short: "GitHub", hint: "Public repository URL. Private repos use the server GitHub connection.", formats: "https://github.com/owner/repo" },
  { kind: "website", label: "Analyse website URL", short: "Website", hint: "Static HTML structure, colors and typography.", formats: "Public http(s) URL · access restrictions respected" },
  { kind: "idea", label: "Describe a design idea", short: "Idea", hint: "Turn a text description into a structured proposal.", formats: "Short text · up to 8,000 characters" },
];

const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_ZIP = 40 * 1024 * 1024;
const MAX_DOC = 512 * 1024;

const EVIDENCE_LABEL: Record<string, string> = { observed: "Observed", inferred: "Inferred", proposed: "Proposed" };
const STATUS_LABEL: Record<DesignFindingStatus, string> = { compatible: "Compatible", adaptation: "Needs adaptation", conflict: "Conflict", reuse: "Reusable" };

const ASK_SUGGESTIONS = [
  "Explain how this page is structured.",
  "Which components can be reused in my existing frontend?",
  "Convert this design into reusable React components.",
  "Make this component responsive.",
  "Compare this design with my current application.",
  "What dependencies are required?",
  "Integrate only the navigation and sidebar.",
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  try {
    return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return value.slice(0, 10);
  }
}

function emptySelection(): DesignSelection {
  return { pages: [], components: [], tokens: [], assets: [] };
}

export function DesignImporter({ project, onApplyDesignIntegration, onRevertDesignIntegration, onSaveFlows, onOpenView, onToast }: Props) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const profile = useMemo(() => buildDesignProjectProfile(project), [project]);

  const [tab, setTab] = useState<"designs" | "flows">("designs");
  const [designs, setDesigns] = useState<DesignSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const [active, setActive] = useState<DesignRecord | null>(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [inspectTab, setInspectTab] = useState<"preview" | "explore" | "tokens" | "compat" | "integrate" | "ask" | "compare" | "info">("preview");
  const [exploreMode, setExploreMode] = useState<"components" | "pages" | "files">("components");
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const backendDesignIdsRef = useRef<Map<string, string>>(new Map());
  const proposalBackendIdRef = useRef<string | null>(null);

  const [sourceKind, setSourceKind] = useState<DesignImportKind>("image");
  const [textValue, setTextValue] = useState("");
  const [urlValue, setUrlValue] = useState("");
  const [nameValue, setNameValue] = useState("");
  const [pendingFile, setPendingFile] = useState<{ file: File; base64?: string; text?: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busyImport, setBusyImport] = useState(false);
  const [importError, setImportError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [compat, setCompat] = useState<DesignCompatReport | null>(null);
  const [compatLoading, setCompatLoading] = useState(false);
  const [compatError, setCompatError] = useState("");
  const [selection, setSelection] = useState<DesignSelection>(emptySelection);
  const [proposal, setProposal] = useState<DesignProposal | null>(null);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState("");
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");

  const [askInput, setAskInput] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askMessages, setAskMessages] = useState<Array<{ question: string; answer: DesignAskResponse }>>([]);
  const [askError, setAskError] = useState("");

  const [compareId, setCompareId] = useState("");
  const [compareRecord, setCompareRecord] = useState<DesignRecord | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState("");

  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const projectDesignImports = useMemo(
    () => (project.designImports ?? []).filter((entry) => entry.projectId === project.id),
    [project.designImports, project.id],
  );

  const refreshList = useCallback(async () => {
    if (!userId) return;
    setListLoading(true);
    setListError("");
    try {
      const list = await designService.list(project.id, userId);
      setDesigns(list);
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : "Designs could not be loaded.");
    } finally {
      setListLoading(false);
    }
  }, [project.id, userId]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    /* Project isolation: clear any record from a different project. */
    setActive(null);
    setDesigns([]);
    setListError("");
    setImportError("");
    setPendingFile(null);
    setTextValue("");
    setUrlValue("");
    setProposal(null);
    setProposalOpen(false);
    setCompat(null);
    setSelection(emptySelection());
    setAskMessages([]);
    setCompareRecord(null);
    setInspectTab("preview");
    setTab("designs");
    setShowArchived(false);
  }, [project.id]);

  const loadCompat = useCallback(async (record: DesignRecord) => {
    setCompatLoading(true);
    setCompatError("");
    try {
      const report = await designService.compatibility(record, profile);
      if (record.projectId === project.id) setCompat(report);
    } catch (cause) {
      setCompatError(cause instanceof Error ? cause.message : "Compatibility analysis failed.");
    } finally {
      setCompatLoading(false);
    }
  }, [profile, project.id]);

  const openDesign = useCallback(async (id: string) => {
    if (!userId) return;
    setRecordLoading(true);
    setApplyError("");
    setProposalError("");
    setPreviewError(false);
    try {
      const record = await designService.get(id, project.id, userId);
      if (record.projectId !== project.id) return;
      setActive(record);
      setInspectTab("preview");
      setSelectedComponentId(record.spec.components[0]?.id ?? null);
      setSelectedPageId(record.spec.pages[0]?.id ?? null);
      setSelectedFilePath(record.sourceFiles?.[0]?.path ?? null);
      setSelection({
        pages: record.spec.pages.map((entry) => entry.id),
        components: record.spec.components.map((entry) => entry.id),
        tokens: record.spec.tokens.map((entry) => entry.id),
        assets: record.spec.assets.map((entry) => entry.id),
      });
      setCompat(null);
      setAskMessages([]);
      setCompareId("");
      setCompareRecord(null);
      void loadCompat(record);
    } catch (cause) {
      setListError(cause instanceof Error ? cause.message : "The design could not be opened.");
    } finally {
      setRecordLoading(false);
    }
  }, [loadCompat, project.id, userId]);

  const resetImportInput = () => {
    setPendingFile(null);
    setTextValue("");
    setUrlValue("");
    setNameValue("");
    setImportError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const chooseSource = (kind: DesignImportKind) => {
    setSourceKind(kind);
    resetImportInput();
  };

  const acceptFile = async (file: File) => {
    setImportError("");
    const name = file.name;
    if (sourceKind === "image") {
      if (!/\.(png|jpe?g|webp)$/i.test(name)) { setImportError("Choose a PNG, JPG, JPEG or WebP image."); return; }
      if (file.size > MAX_IMAGE) { setImportError("This image is larger than the 8 MB limit."); return; }
      try {
        const base64 = await fileToBase64(file);
        setPendingFile({ file, base64 });
      } catch { setImportError("The image could not be read."); }
    } else if (sourceKind === "template") {
      if (!/\.zip$/i.test(name)) { setImportError("Frontend templates must be a .zip archive."); return; }
      if (file.size > MAX_ZIP) { setImportError("This ZIP archive is larger than the 40 MB limit."); return; }
      try {
        const base64 = await fileToBase64(file);
        setPendingFile({ file, base64 });
      } catch { setImportError("The ZIP archive could not be read."); }
    } else if (sourceKind === "markdown") {
      if (!/\.(md|markdown|txt)$/i.test(name)) { setImportError("Choose a Markdown or plain text file (.md, .markdown, .txt)."); return; }
      if (file.size > MAX_DOC) { setImportError("This document is larger than the 512 KB limit."); return; }
      try {
        const text = await file.text();
        setPendingFile({ file, text });
      } catch { setImportError("The document could not be read."); }
    } else {
      setImportError("Use the URL or text field for this import type.");
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void acceptFile(file);
  };

  const runImport = async () => {
    if (!userId || busyImport) return;
    setImportError("");
    if (sourceKind === "image" || sourceKind === "template") {
      if (!pendingFile?.base64) { setImportError(sourceKind === "image" ? "Choose an image to import." : "Choose a frontend ZIP archive."); return; }
    } else if (sourceKind === "markdown") {
      if (!pendingFile?.text && textValue.trim().length < 8) { setImportError("Upload a design document or paste its text."); return; }
    } else if (sourceKind === "idea") {
      if (textValue.trim().length < 12) { setImportError("Describe the design idea in at least a few words."); return; }
    } else if (sourceKind === "github" || sourceKind === "website") {
      if (!urlValue.trim()) { setImportError(sourceKind === "github" ? "Enter a GitHub repository URL." : "Enter a website URL."); return; }
    }
    setBusyImport(true);
    try {
      const record = await designService.importDesign({
        projectId: project.id,
        userId,
        kind: sourceKind,
        name: nameValue.trim() || undefined,
        fileName: pendingFile?.file.name,
        mime: pendingFile?.file.type || undefined,
        dataBase64: pendingFile?.base64,
        text: sourceKind === "markdown" && pendingFile?.text ? pendingFile.text : textValue,
        url: urlValue.trim() || undefined,
      });
      if (record.projectId !== project.id) { setImportError("The imported design does not belong to this project."); return; }
      const persisted = await designService.persistToBackend(userId, project.id, record);
      backendDesignIdsRef.current.set(record.id, persisted.id);
      resetImportInput();
      await refreshList();
      await openDesign(record.id);
      onToast(`Imported and persisted design "${record.name}" (rev ${persisted.current_revision}).`);
    } catch (cause) {
      setImportError(cause instanceof DesignServiceError ? cause.message : cause instanceof Error ? cause.message : "The design could not be imported.");
    } finally {
      setBusyImport(false);
    }
  };

  const renameDesign = async () => {
    if (!active || !userId) return;
    const name = renameValue.trim();
    if (!name) return;
    try {
      const updated = await designService.update(active.id, { projectId: project.id, userId, name });
      setActive({ ...updated, integrationStatus: active.integrationStatus });
      setRenaming(false);
      await refreshList();
      onToast("Design renamed.");
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "The design could not be renamed.");
    }
  };

  const archiveDesign = async (summary: DesignSummary) => {
    if (!userId) return;
    try {
      await designService.update(summary.id, { projectId: project.id, userId, archived: !summary.archived });
      if (active?.id === summary.id) setActive({ ...active, archived: !summary.archived });
      await refreshList();
      onToast(summary.archived ? "Design restored." : "Design archived.");
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "The design could not be updated.");
    }
  };

  const deleteDesign = async (summary: DesignSummary) => {
    if (!userId) return;
    try {
      await designService.remove(summary.id, project.id, userId);
      if (active?.id === summary.id) setActive(null);
      await refreshList();
      onToast("Design deleted from this project.");
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "The design could not be deleted.");
    }
  };

  const toggleSelection = (group: keyof DesignSelection, id: string) => {
    setSelection((current) => ({
      ...current,
      [group]: current[group].includes(id) ? current[group].filter((entry) => entry !== id) : [...current[group], id],
    }));
  };
  const selectAll = (group: keyof DesignSelection, ids: string[]) => {
    setSelection((current) => ({ ...current, [group]: current[group].length === ids.length ? [] : ids }));
  };

  const buildProposal = async () => {
    if (!active) return;
    const total = selection.pages.length + selection.components.length + selection.tokens.length + selection.assets.length;
    if (total === 0) { setApplyError("Select at least one page, component, token or asset."); return; }
    setApplyError("");
    setProposalError("");
    setProposalBusy(true);
    try {
      const existingPaths = [
        ...(project.openSourceIntegrations ?? []).flatMap((entry) => entry.files.map((file) => file.targetPath)),
        ...projectDesignImports.flatMap((entry) => entry.files.map((file) => file.targetPath)),
      ];
      const built = await designService.proposal({ record: active, selection, profile, existingPaths });
      const persistedProp = await designService.persistProposal(
        userId,
        project.id,
        `${active.spec.source.kind}:${active.name}`,
        built,
      );
      proposalBackendIdRef.current = persistedProp.id;
      setProposal(built);
      setApplyError("");
      setProposalOpen(true);
    } catch (cause) {
      setApplyError(cause instanceof Error ? cause.message : "The proposal could not be generated.");
    } finally {
      setProposalBusy(false);
    }
  };

  const approveProposal = async () => {
    if (!proposal || !active) return;
    setApplying(true);
    setProposalError("");
    try {
      const result = await onApplyDesignIntegration(proposal, active);
      if (!result.ok) { setProposalError(result.note || "The integration could not be applied."); return; }
      if (proposalBackendIdRef.current) {
        await designService.decideProposal(userId, project.id, proposalBackendIdRef.current, "approve");
        proposalBackendIdRef.current = null;
      }
      const backendId = backendDesignIdsRef.current.get(active.id);
      if (backendId) {
        await designService.approveInBackend(userId, project.id, backendId);
      }
      setActive({ ...active, integrationStatus: "applied", appliedIntegrationId: proposal.id });
      setProposalOpen(false);
      setProposal(null);
      await refreshList();
      onToast(result.note || "Design applied to the project.");
    } catch (cause) {
      setProposalError(cause instanceof Error ? cause.message : "The integration could not be applied.");
    } finally {
      setApplying(false);
    }
  };

  const rollback = async (integrationId: string) => {
    setApplyError("");
    const result = await onRevertDesignIntegration(integrationId);
    if (!result.ok) { setApplyError(result.note || "The rollback failed."); return; }
    if (active) setActive({ ...active, integrationStatus: "none", appliedIntegrationId: undefined });
    await refreshList();
    onToast(result.note || "Design integration rolled back.");
  };

  const ask = async (question: string) => {
    if (!active || !question.trim() || askBusy) return;
    setAskBusy(true);
    setAskError("");
    try {
      const result = await designService.ask(active, question.trim(), profile);
      setAskMessages((current) => [...current, { question: question.trim(), answer: result }]);
      setAskInput("");
    } catch (cause) {
      setAskError(cause instanceof Error ? cause.message : "The assistant could not answer.");
    } finally {
      setAskBusy(false);
    }
  };

  const loadCompare = async (id: string) => {
    setCompareId(id);
    setCompareError("");
    if (!id || !userId) { setCompareRecord(null); return; }
    setCompareLoading(true);
    try {
      const record = await designService.get(id, project.id, userId);
      if (record.projectId === project.id) setCompareRecord(record);
    } catch (cause) {
      setCompareError(cause instanceof Error ? cause.message : "The design could not be loaded for comparison.");
    } finally {
      setCompareLoading(false);
    }
  };

  const activeSummary = active ? designs.find((entry) => entry.id === active.id) : undefined;
  const activeIntegrations = active ? projectDesignImports.filter((entry) => entry.designId === active.id) : [];
  const visibleDesigns = designs.filter((entry) => showArchived || !entry.archived);
  const archivedCount = designs.filter((entry) => entry.archived).length;
  const selectedComponent = active?.spec.components.find((entry) => entry.id === selectedComponentId) ?? null;
  const selectedPage = active?.spec.pages.find((entry) => entry.id === selectedPageId) ?? null;
  const selectedFile = active?.sourceFiles?.find((entry) => entry.path === selectedFilePath) ?? null;
  const childrenOf = (parentId: string | undefined) => active?.spec.components.filter((entry) => entry.parentId === parentId) ?? [];
  const sourceTab = SOURCES.find((entry) => entry.kind === sourceKind) ?? SOURCES[0];
  const evidenceCounts = active ? active.spec.confidence : null;
  const selectionCount = selection.pages.length + selection.components.length + selection.tokens.length + selection.assets.length;
  const allSelectionCount = active ? active.spec.pages.length + active.spec.components.length + active.spec.tokens.length + active.spec.assets.length : 0;

  return (
    <div className="ds-root" data-designs-root="true" data-designs-project={project.id}>
      <header className="ds-top">
        <div className="ds-top-title">
          <span className="mono-label">DESIGN IMPORTER</span>
          <div className="ds-top-line">
            <strong>{project.name}</strong>
            <span className="ds-dot-sep" aria-hidden="true">·</span>
            <span>{tab === "designs" ? "Import designs, inspect the DesignSpec and integrate what you need." : "Map pages, UI states and transitions. Separate from the Project Context Graph."}</span>
          </div>
        </div>
        <div className="ds-top-tabs" role="tablist" aria-label="Design Importer sections">
          <button type="button" role="tab" aria-selected={tab === "designs"} className={cx("ds-tab", tab === "designs" && "is-active")} onClick={() => setTab("designs")} data-ds-tab="designs">
            <Icon name="design" size={15} /> Design Importer
          </button>
          <button type="button" role="tab" aria-selected={tab === "flows"} className={cx("ds-tab", tab === "flows" && "is-active")} onClick={() => setTab("flows")} data-ds-tab="flows">
            <Icon name="relation" size={15} /> User Flows
          </button>
        </div>
      </header>

      {tab === "flows" ? (
        <FlowGraphWorkspace
          project={project}
          designs={designs}
          onSaveFlows={onSaveFlows}
          onRevertDesignIntegration={onRevertDesignIntegration}
          onOpenView={onOpenView}
          onToast={onToast}
        />
      ) : active ? (
        <div className="ds-workspace">
          <div className="ds-crumb">
            <button type="button" className="ds-btn" onClick={() => { setActive(null); setProposal(null); setApplyError(""); }}>
              <Icon name="arrow-left" size={14} /> Imported designs library
            </button>
            <span className="ds-crumb-sep" aria-hidden="true">/</span>
            {renaming ? (
              <form className="ds-rename" onSubmit={(event) => { event.preventDefault(); void renameDesign(); }}>
                <input className="ds-input" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={80} aria-label="Design name" autoFocus />
                <button type="submit" className="ds-btn is-primary">Save</button>
                <button type="button" className="ds-btn" onClick={() => setRenaming(false)}>Cancel</button>
              </form>
            ) : (
              <div className="ds-crumb-title">
                <strong>{active.name}</strong>
                <span className="ds-pill">{active.source.kind}</span>
                {active.archived && <span className="ds-pill">Archived</span>}
                <button type="button" className="ds-icon-btn" aria-label="Rename design" title="Rename" onClick={() => { setRenameValue(active.name); setRenaming(true); }}>
                  <Icon name="pencil" size={14} />
                </button>
              </div>
            )}
            <div className="ds-crumb-actions">
              {activeSummary && (
                <>
                  <button type="button" className="ds-btn" onClick={() => void archiveDesign(activeSummary)}>{active.archived ? "Restore" : "Archive"}</button>
                  <button type="button" className="ds-btn is-danger" onClick={() => void deleteDesign(activeSummary)}>Delete</button>
                </>
              )}
            </div>
          </div>

          <div className="ds-crumb-meta">
            <span><strong>Source:</strong> {active.source.label}</span>
            {active.source.commitSha && <span className="ds-mono">commit {active.source.commitSha.slice(0, 7)}</span>}
            <span><strong>Imported:</strong> {formatDate(active.createdAt)}</span>
            <span><strong>Framework:</strong> {active.spec.requirements.framework ?? "Not identified"}</span>
            <span><strong>License:</strong> {active.source.license.name}</span>
            {evidenceCounts && (
              <span className="ds-evidence">
                <span className="ds-pill is-observed">{evidenceCounts.observed} observed</span>
                <span className="ds-pill is-inferred">{evidenceCounts.inferred} inferred</span>
                {evidenceCounts.proposed > 0 && <span className="ds-pill is-proposed">{evidenceCounts.proposed} proposed</span>}
              </span>
            )}
            <span className={cx("ds-pill", active.integrationStatus === "applied" ? "is-ok" : "")}>{active.integrationStatus === "applied" || activeIntegrations.length > 0 ? "Integrated" : "Not integrated"}</span>
          </div>

          <nav className="ds-inspect-tabs" aria-label="Design inspection sections">
            {([
              ["preview", "Preview"],
              ["explore", "Pages & components"],
              ["tokens", "Tokens"],
              ["compat", "Compatibility"],
              ["integrate", "Selective integration"],
              ["ask", "Ask Mind"],
              ["compare", "Compare"],
              ["info", "Import & analysis"],
            ] as const).map(([key, label]) => (
              <button key={key} type="button" className={cx("ds-tab", inspectTab === key && "is-active")} onClick={() => setInspectTab(key)} data-ds-inspect={key}>
                {label}
                {key === "compat" && compat && <span className="ds-tab-count">{compat.counts.conflict + compat.counts.adaptation}</span>}
                {key === "integrate" && selectionCount > 0 && <span className="ds-tab-count">{selectionCount}</span>}
              </button>
            ))}
          </nav>

          <div className="ds-body">
            {inspectTab === "preview" && (
              <div className="ds-preview-layout">
                <aside className="ds-side" aria-label="Design navigation">
                  <section className="ds-side-block">
                    <span className="mono-label">PAGES · {active.spec.pages.length}</span>
                    <ul className="ds-nav-list">
                      {active.spec.pages.map((page) => (
                        <li key={page.id}>
                          <button type="button" className={cx("ds-nav-item", selectedPageId === page.id && "is-active")} onClick={() => { setSelectedPageId(page.id); setInspectTab("explore"); setExploreMode("pages"); }}>
                            <span className="ds-nav-name">{page.name}</span>
                            <span className="ds-nav-meta">{page.route ?? "no route"} · {page.evidence}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                  <section className="ds-side-block">
                    <span className="mono-label">COMPONENTS · {active.spec.components.length}</span>
                    <ul className="ds-nav-list">
                      {active.spec.components.slice(0, 14).map((component) => (
                        <li key={component.id}>
                          <button type="button" className={cx("ds-nav-item", selectedComponentId === component.id && "is-active")} onClick={() => { setSelectedComponentId(component.id); setInspectTab("explore"); setExploreMode("components"); }}>
                            <span className="ds-nav-name">{component.name}</span>
                            <span className="ds-nav-meta">{component.kind} · {component.evidence}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {active.spec.components.length > 14 && <p className="ds-hint">+{active.spec.components.length - 14} more in Pages &amp; components.</p>}
                  </section>
                </aside>
                <main className="ds-preview-main">
                  <div className="ds-preview-frame">
                    {active.preview.kind === "image" ? (
                      previewError ? (
                        <div className="ds-empty-state">
                          <Icon name="alert" size={20} />
                          <strong>The stored image file is not available</strong>
                          <p>The design spec and tokens are still available. The image file was not stored on this server, so a preview cannot be shown.</p>
                        </div>
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={assetUrlFor(active) ?? ""} alt={`Design preview for ${active.name}`} onError={() => setPreviewError(true)} data-ds-preview="image" />
                      )
                    ) : active.preview.kind === "html" ? (
                      <iframe
                        title={`Static preview of ${active.name}`}
                        sandbox=""
                        srcDoc={active.preview.html}
                        referrerPolicy="no-referrer"
                        data-ds-preview="html"
                      />
                    ) : (
                      <div className="ds-text-preview" data-ds-preview={active.preview.kind}>
                        <span className="mono-label">{active.preview.kind === "tokens" ? "TOKEN SUMMARY" : "IMPORTED TEXT"}</span>
                        <pre>{active.preview.text}</pre>
                      </div>
                    )}
                  </div>
                  <p className="ds-preview-note">
                    {active.preview.kind === "html"
                      ? "Static preview generated from the extracted DesignSpec. It runs in a sandboxed frame with scripts disabled. Imported code is not executed."
                      : active.preview.kind === "image"
                        ? "Original imported image. Palette colors are sampled from pixels; structure and typography are inferred unless confirmed."
                        : "Text summary of the imported source. The full spec is in the other tabs."}
                  </p>
                  <div className="ds-preview-spec">
                    <div><span className="mono-label">SUMMARY</span><p className="ds-copy">{active.spec.summary || "No summary."}</p></div>
                    <div><span className="mono-label">UNRESOLVED ASSUMPTIONS</span>
                      {active.spec.assumptions.length ? <ul className="ds-list">{active.spec.assumptions.slice(0, 5).map((entry, index) => <li key={index}>{entry.text} <span className="ds-kind">{entry.evidence}</span></li>)}</ul> : <p className="ds-copy">None recorded.</p>}
                    </div>
                  </div>
                </main>
              </div>
            )}

            {inspectTab === "explore" && (
              <div className="ds-explore-layout">
                <aside className="ds-side">
                  <div className="ds-seg" role="tablist" aria-label="Explorer mode">
                    {(["components", "pages", "files"] as const).map((mode) => (
                      <button key={mode} type="button" role="tab" aria-selected={exploreMode === mode} className={cx("ds-seg-btn", exploreMode === mode && "is-active")} onClick={() => setExploreMode(mode)} disabled={mode === "files" && !(active.sourceFiles?.length)}>
                        {mode === "components" ? "Components" : mode === "pages" ? "Pages" : `Files (${active.sourceFiles?.length ?? 0})`}
                      </button>
                    ))}
                  </div>
                  {exploreMode === "components" && (
                    <div className="ds-tree">
                      {active.spec.components.filter((component) => !component.parentId || !active.spec.components.some((entry) => entry.id === component.parentId)).map((root) => (
                        <div key={root.id} className="ds-tree-group">
                          <button type="button" className={cx("ds-tree-item", selectedComponentId === root.id && "is-active")} onClick={() => setSelectedComponentId(root.id)}>
                            <span>{root.name}</span><span className="ds-kind">{root.kind} · {root.evidence}</span>
                          </button>
                          {childrenOf(root.id).map((child) => (
                            <button key={child.id} type="button" className={cx("ds-tree-item is-child", selectedComponentId === child.id && "is-active")} onClick={() => setSelectedComponentId(child.id)}>
                              <span>{child.name}</span><span className="ds-kind">{child.kind} · {child.evidence}</span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                  {exploreMode === "pages" && (
                    <ul className="ds-nav-list">
                      {active.spec.pages.map((page) => (
                        <li key={page.id}>
                          <button type="button" className={cx("ds-nav-item", selectedPageId === page.id && "is-active")} onClick={() => setSelectedPageId(page.id)}>
                            <span className="ds-nav-name">{page.name}</span>
                            <span className="ds-nav-meta">{page.route ?? "no route"} · {page.evidence}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {exploreMode === "files" && (
                    <ul className="ds-nav-list ds-file-nav">
                      {(active.sourceFiles ?? []).map((file) => (
                        <li key={file.path}>
                          <button type="button" className={cx("ds-nav-item", selectedFilePath === file.path && "is-active")} onClick={() => setSelectedFilePath(file.path)}>
                            <span className="ds-nav-name ds-mono">{file.path}</span>
                            <span className="ds-nav-meta">{file.kind} · {formatBytes(file.bytes)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </aside>

                <main className="ds-explore-main">
                  {exploreMode === "components" && (
                    selectedComponent ? (
                      <>
                        <header className="ds-detail-head">
                          <div>
                            <span className="mono-label">COMPONENT · {selectedComponent.evidence.toUpperCase()}</span>
                            <h3>{selectedComponent.name}</h3>
                            <p className="ds-copy">{selectedComponent.description || "No description in the source."}</p>
                          </div>
                          <div className="ds-pill-row">
                            <span className={cx("ds-pill", `is-${selectedComponent.evidence}`)}>{EVIDENCE_LABEL[selectedComponent.evidence]}</span>
                            <span className="ds-pill">{selectedComponent.kind}</span>
                            <span className="ds-pill">{selectedComponent.confidence} confidence</span>
                          </div>
                        </header>
                        <div className="ds-detail-grid">
                          <div><span className="mono-label">ROLE</span><p className="ds-copy">{selectedComponent.role}</p></div>
                          <div><span className="mono-label">SOURCE</span><p className="ds-copy ds-mono">{selectedComponent.sourcePath ?? "DesignSpec only (no source file)"}{selectedComponent.lineStart ? ` · line ${selectedComponent.lineStart}` : ""}</p></div>
                          <div><span className="mono-label">PAGE</span><p className="ds-copy">{active.spec.pages.find((page) => page.id === selectedComponent.pageId)?.name ?? "Not assigned to a page"}</p></div>
                          <div><span className="mono-label">PARENT</span><p className="ds-copy">{active.spec.components.find((entry) => entry.id === selectedComponent.parentId)?.name ?? "None"}</p></div>
                          <div><span className="mono-label">PROPS</span>
                            {selectedComponent.props.length ? (
                              <ul className="ds-list ds-prop-list">{selectedComponent.props.map((prop) => <li key={prop.name}><code>{prop.name}</code> <span className="ds-kind">{prop.type}{prop.required === false ? " · optional" : ""}</span></li>)}</ul>
                            ) : <p className="ds-copy">No typed props detected.</p>}
                          </div>
                          <div><span className="mono-label">VARIANTS &amp; STATES</span>
                            {selectedComponent.variants.length ? <ul className="ds-list">{selectedComponent.variants.map((entry) => <li key={entry}>{entry}</li>)}</ul> : <p className="ds-copy">None detected.</p>}
                          </div>
                          <div><span className="mono-label">DESIGN TOKENS USED</span>
                            {selectedComponent.tokenIds.length ? <p className="ds-copy ds-mono">{selectedComponent.tokenIds.map((id) => active.spec.tokens.find((token) => token.id === id)?.name ?? id).join(", ")}</p> : <p className="ds-copy">No direct token references detected.</p>}
                          </div>
                          <div><span className="mono-label">CHILD COMPONENTS</span>
                            <p className="ds-copy">{childrenOf(selectedComponent.id).map((entry) => entry.name).join(", ") || "None recorded."}</p>
                          </div>
                        </div>
                        {selectedComponent.excerpt && (
                          <section><span className="mono-label">SOURCE EXCERPT</span><pre className="ds-code">{selectedComponent.excerpt}</pre></section>
                        )}
                        {selectedComponent.evidence !== "observed" && (
                          <div className="ds-alert is-info"><Icon name="alert" size={15} /><p>This component is {selectedComponent.evidence}, not observed in source code. Confirm its structure before integration.</p></div>
                        )}
                      </>
                    ) : <p className="ds-empty">Select a component from the tree.</p>
                  )}
                  {exploreMode === "pages" && (
                    selectedPage ? (
                      <>
                        <header className="ds-detail-head">
                          <div>
                            <span className="mono-label">PAGE · {selectedPage.evidence.toUpperCase()}</span>
                            <h3>{selectedPage.name}</h3>
                            <p className="ds-copy">{selectedPage.description}</p>
                          </div>
                          <span className={cx("ds-pill", `is-${selectedPage.evidence}`)}>{EVIDENCE_LABEL[selectedPage.evidence]}</span>
                        </header>
                        <div className="ds-detail-grid">
                          <div><span className="mono-label">ROUTE</span><p className="ds-copy ds-mono">{selectedPage.route ?? "Not specified"}</p></div>
                          <div><span className="mono-label">LAYOUT</span><p className="ds-copy">{selectedPage.layout}</p></div>
                          <div><span className="mono-label">SOURCE FILE</span><p className="ds-copy ds-mono">{selectedPage.sourcePath ?? "No source file"}</p></div>
                          <div><span className="mono-label">NAVIGATION TARGETS</span><p className="ds-copy">{active.spec.navigation.filter((entry) => entry.target === selectedPage.route).map((entry) => entry.label).join(", ") || "None"}</p></div>
                        </div>
                        <section>
                          <span className="mono-label">COMPONENTS ON THIS PAGE</span>
                          {active.spec.components.filter((component) => component.pageId === selectedPage.id).length ? (
                            <ul className="ds-list">{active.spec.components.filter((component) => component.pageId === selectedPage.id).map((component) => <li key={component.id}><button type="button" className="ds-link-btn" onClick={() => { setSelectedComponentId(component.id); setExploreMode("components"); }}>{component.name}</button> — {component.kind} ({component.evidence})</li>)}</ul>
                          ) : <p className="ds-copy">No components are assigned to this page in the spec.</p>}
                        </section>
                      </>
                    ) : <p className="ds-empty">Select a page.</p>
                  )}
                  {exploreMode === "files" && (
                    selectedFile ? (
                      <>
                        <header className="ds-detail-head">
                          <div><span className="mono-label">SOURCE FILE · READ ONLY</span><h3 className="ds-mono">{selectedFile.path}</h3><p className="ds-copy">{selectedFile.kind} · {formatBytes(selectedFile.bytes)}. Imported code is shown as text and never run.</p></div>
                        </header>
                        <pre className="ds-code ds-code-tall">{selectedFile.content}</pre>
                      </>
                    ) : <p className="ds-empty">Select a file from the explorer.</p>
                  )}
                </main>
              </div>
            )}

            {inspectTab === "tokens" && (
              <div className="ds-panel">
                <div className="ds-panel-head">
                  <div><span className="mono-label">DESIGN TOKENS · {active.spec.tokens.length}</span><h3>Tokens extracted from the DesignSpec</h3><p className="ds-copy">Every token records its evidence. Observed values come from the source; inferred and proposed values need confirmation.</p></div>
                </div>
                {active.spec.tokens.length === 0 ? <p className="ds-empty">No tokens were extracted. The source did not contain readable colors, fonts, spacing or radii.</p> : (
                  <div className="ds-table-wrap">
                    <table className="ds-table">
                      <thead><tr><th>Kind</th><th>Name</th><th>Value</th><th>Evidence</th><th>Source</th></tr></thead>
                      <tbody>
                        {active.spec.tokens.map((token) => (
                          <tr key={token.id}>
                            <td><span className="ds-kind">{token.kind}</span></td>
                            <td className="ds-mono">{token.name}</td>
                            <td>
                              <span className="ds-token-value">
                                {token.kind === "color" && /^#[0-9a-f]{3,8}$/i.test(token.value) && <span className="ds-swatch" style={{ background: token.value }} aria-hidden="true" />}
                                <span className="ds-mono">{token.value}</span>
                              </span>
                            </td>
                            <td><span className={cx("ds-pill", `is-${token.evidence}`)}>{EVIDENCE_LABEL[token.evidence]}</span> <span className="ds-kind">{token.confidence}</span></td>
                            <td className="ds-mono ds-dim">{token.source ?? "DesignSpec"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="ds-detail-grid ds-detail-grid-4">
                  <div><span className="mono-label">BREAKPOINTS · {active.spec.breakpoints.length}</span>{active.spec.breakpoints.length ? <ul className="ds-list">{active.spec.breakpoints.map((bp) => <li key={bp.name}><strong>{bp.name}</strong> ({bp.width}) — {bp.behavior} <span className="ds-kind">{bp.evidence}</span></li>)}</ul> : <p className="ds-copy">None recorded.</p>}</div>
                  <div><span className="mono-label">NAVIGATION · {active.spec.navigation.length}</span>{active.spec.navigation.length ? <ul className="ds-list">{active.spec.navigation.map((entry, index) => <li key={index}><strong>{entry.label}</strong> → <span className="ds-mono">{entry.target}</span> <span className="ds-kind">{entry.evidence}</span></li>)}</ul> : <p className="ds-copy">None recorded.</p>}</div>
                  <div><span className="mono-label">INTERACTIONS · {active.spec.interactions.length}</span>{active.spec.interactions.length ? <ul className="ds-list">{active.spec.interactions.map((entry, index) => <li key={index}><strong>{entry.name}</strong> ({entry.trigger}) — {entry.behavior} <span className="ds-kind">{entry.evidence}</span></li>)}</ul> : <p className="ds-copy">None recorded.</p>}</div>
                  <div><span className="mono-label">ACCESSIBILITY</span>{active.spec.accessibility.length ? <ul className="ds-list">{active.spec.accessibility.map((entry, index) => <li key={index}>{entry}</li>)}</ul> : <p className="ds-copy">None recorded.</p>}</div>
                </div>
                {active.spec.assets.length > 0 && (
                  <section><span className="mono-label">ASSETS &amp; ORIGINAL PATHS · {active.spec.assets.length}</span>
                    <ul className="ds-list">{active.spec.assets.map((asset) => <li key={asset.id}><strong>{asset.name}</strong> <span className="ds-kind">{asset.kind} · {formatBytes(asset.bytes)}</span> — <span className="ds-mono">{asset.sourcePath}</span></li>)}</ul>
                  </section>
                )}
              </div>
            )}

            {inspectTab === "compat" && (
              <div className="ds-panel">
                <div className="ds-panel-head">
                  <div><span className="mono-label">COMPATIBILITY WITH {profile.name.toUpperCase()}</span><h3>How this design fits the existing project frontend</h3><p className="ds-copy">Compared against the current project record: {profile.frameworks.join(", ") || "no framework recorded"} · {profile.styling.join(", ") || "no styling recorded"} · {profile.components.length} components · {profile.packages.length} dependencies. Mind never changes the project framework.</p></div>
                  <button type="button" className="ds-btn" onClick={() => void loadCompat(active)} disabled={compatLoading}><Icon name="rotate-ccw" size={14} /> {compatLoading ? "Analysing…" : "Re-run analysis"}</button>
                </div>
                {compatError && <div className="ds-alert is-high" role="alert"><Icon name="alert" size={15} /><p>{compatError}</p></div>}
                {compatLoading && !compat && <div className="ds-loading"><span className="spinner" aria-hidden="true" /> Comparing with the project frontend…</div>}
                {compat && (
                  <>
                    <div className="ds-stat-row">
                      {(["compatible", "reuse", "adaptation", "conflict"] as DesignFindingStatus[]).map((status) => (
                        <div key={status} className={cx("ds-stat", `is-${status}`)}><span>{STATUS_LABEL[status]}</span><strong>{compat.counts[status]}</strong></div>
                      ))}
                    </div>
                    <div className="ds-split">
                      <div><span className="mono-label">EXISTING PROJECT</span><ul className="ds-list"><li><strong>Framework:</strong> {compat.project.frameworks.join(", ") || "not recorded"}</li><li><strong>Styling:</strong> {compat.project.styling.join(", ") || "not recorded"}</li><li><strong>Components:</strong> {compat.project.components.length} recorded</li><li><strong>Routes / endpoints:</strong> {compat.project.routes.length} recorded</li><li><strong>Dependencies:</strong> {compat.project.packages.length} recorded</li></ul></div>
                      <div><span className="mono-label">IMPORTED DESIGN</span><ul className="ds-list"><li><strong>Framework:</strong> {compat.design.framework ?? "not declared"}</li><li><strong>Styling:</strong> {compat.design.styling.join(", ") || "not declared"}</li><li><strong>Components:</strong> {compat.design.components.length}</li><li><strong>Routes:</strong> {compat.design.routes.join(", ") || "none"}</li><li><strong>Packages:</strong> {compat.design.packages.join(", ") || "none"}</li><li><strong>Fonts:</strong> {compat.design.fonts.join(", ") || "none"}</li></ul></div>
                    </div>
                    <div className="ds-findings">
                      {compat.findings.map((finding) => (
                        <article key={finding.id} className={cx("ds-finding", `is-${finding.status}`)}>
                          <header>
                            <span className={cx("ds-pill", `is-${finding.status}`)}>{STATUS_LABEL[finding.status]}</span>
                            <span className="ds-kind">{finding.category}</span>
                            <h4>{finding.title}</h4>
                          </header>
                          <p className="ds-copy">{finding.detail}</p>
                          {finding.evidence.length > 0 && <ul className="ds-list ds-evidence-list">{finding.evidence.map((entry, index) => <li key={index} className="ds-mono">{entry}</li>)}</ul>}
                          {finding.source && <p className="ds-kind ds-mono">Source: {finding.source}</p>}
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {inspectTab === "integrate" && (
              <div className="ds-panel">
                <div className="ds-panel-head">
                  <div><span className="mono-label">SELECTIVE INTEGRATION</span><h3>Choose exactly what to integrate</h3><p className="ds-copy">Only selected items go into the proposal. Pages and components with source files are copied when the license allows it; otherwise Mind proposes generated React/TSX starters from the DesignSpec. Nothing is applied without explicit approval.</p></div>
                  <div className="ds-head-actions">
                    <button type="button" className="ds-btn" onClick={() => setSelection({ pages: active.spec.pages.map((e) => e.id), components: active.spec.components.map((e) => e.id), tokens: active.spec.tokens.map((e) => e.id), assets: active.spec.assets.map((e) => e.id) })}>Select all</button>
                    <button type="button" className="ds-btn" onClick={() => setSelection(emptySelection())}>Clear</button>
                  </div>
                </div>
                {(active.source.license.state === "none-detected" && (active.source.kind === "template" || active.source.kind === "github")) && (
                  <div className="ds-alert is-high"><Icon name="alert" size={15} /><div><strong>No license detected. Code reuse is blocked by default.</strong><p>You can still select tokens for export. Source component and page files will not be copied into the proposal without a license.</p></div></div>
                )}
                <div className="ds-select-grid">
                  <section>
                    <div className="ds-select-head"><span className="mono-label">PAGES</span><button type="button" className="ds-link-btn" onClick={() => selectAll("pages", active.spec.pages.map((e) => e.id))}>{selection.pages.length === active.spec.pages.length ? "None" : "All"}</button></div>
                    {active.spec.pages.length === 0 && <p className="ds-copy">No pages.</p>}
                    {active.spec.pages.map((page) => (
                      <label key={page.id} className="ds-check">
                        <input type="checkbox" checked={selection.pages.includes(page.id)} onChange={() => toggleSelection("pages", page.id)} />
                        <span><strong>{page.name}</strong><small>{page.route ?? "no route"} · {page.sourcePath ?? `${page.evidence} page`}</small></span>
                      </label>
                    ))}
                  </section>
                  <section>
                    <div className="ds-select-head"><span className="mono-label">COMPONENTS</span><button type="button" className="ds-link-btn" onClick={() => selectAll("components", active.spec.components.map((e) => e.id))}>{selection.components.length === active.spec.components.length ? "None" : "All"}</button></div>
                    {active.spec.components.map((component) => {
                      const duplicate = profile.components.some((name) => name.toLowerCase() === component.name.toLowerCase());
                      return (
                        <label key={component.id} className="ds-check">
                          <input type="checkbox" checked={selection.components.includes(component.id)} onChange={() => toggleSelection("components", component.id)} />
                          <span><strong>{component.name}</strong><small>{component.kind} · {component.sourcePath ?? `${component.evidence} (starter will be generated)`}{duplicate ? " · name exists in project" : ""}</small></span>
                        </label>
                      );
                    })}
                  </section>
                  <section>
                    <div className="ds-select-head"><span className="mono-label">DESIGN TOKENS</span><button type="button" className="ds-link-btn" onClick={() => selectAll("tokens", active.spec.tokens.map((e) => e.id))}>{selection.tokens.length === active.spec.tokens.length ? "None" : "All"}</button></div>
                    {active.spec.tokens.length === 0 && <p className="ds-copy">No tokens.</p>}
                    <div className="ds-chip-wrap">
                      {active.spec.tokens.map((token) => (
                        <label key={token.id} className={cx("ds-chip", selection.tokens.includes(token.id) && "is-on")}>
                          <input type="checkbox" checked={selection.tokens.includes(token.id)} onChange={() => toggleSelection("tokens", token.id)} />
                          {token.kind === "color" && <span className="ds-swatch" style={{ background: token.value }} aria-hidden="true" />}
                          <span>{token.name}</span>
                        </label>
                      ))}
                    </div>
                  </section>
                  <section>
                    <div className="ds-select-head"><span className="mono-label">ASSETS</span><button type="button" className="ds-link-btn" onClick={() => selectAll("assets", active.spec.assets.map((e) => e.id))}>{selection.assets.length === active.spec.assets.length ? "None" : "All"}</button></div>
                    {active.spec.assets.length === 0 ? <p className="ds-copy">No assets were extracted. {active.preview.kind === "image" ? "The imported image is stored as the design preview, not as a production asset." : ""}</p> : active.spec.assets.map((asset) => (
                      <label key={asset.id} className="ds-check">
                        <input type="checkbox" checked={selection.assets.includes(asset.id)} onChange={() => toggleSelection("assets", asset.id)} />
                        <span><strong>{asset.name}</strong><small>{asset.kind} · {asset.sourcePath}</small></span>
                      </label>
                    ))}
                  </section>
                </div>
                <div className="ds-apply-bar">
                  <div>
                    <strong>{selectionCount} of {allSelectionCount} items selected</strong>
                    <p className="ds-copy">The next step builds a file-level proposal. It does not change the project.</p>
                  </div>
                  <button type="button" className="ds-btn is-primary" onClick={() => void buildProposal()} disabled={proposalBusy || selectionCount === 0}>
                    {proposalBusy ? <><span className="spinner" aria-hidden="true" /> Building proposal…</> : <><Icon name="layers" size={14} /> Review integration proposal</>}
                  </button>
                </div>
                {applyError && <div className="ds-alert is-high" role="alert"><Icon name="alert" size={15} /><p>{applyError}</p></div>}
                {activeIntegrations.length > 0 && (
                  <section className="ds-applied">
                    <span className="mono-label">APPLIED INTEGRATIONS · {activeIntegrations.length}</span>
                    {activeIntegrations.map((entry) => (
                      <div key={entry.id} className="ds-applied-item">
                        <div>
                          <strong>{entry.files.length} file{entry.files.length === 1 ? "" : "s"} applied {formatDate(entry.appliedAt)}</strong>
                          <p className="ds-copy ds-mono">{entry.files.map((file) => file.targetPath).join(" · ")}</p>
                        </div>
                        <button type="button" className="ds-btn is-danger" onClick={() => void rollback(entry.id)}><Icon name="rotate-ccw" size={14} /> Roll back</button>
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}

            {inspectTab === "ask" && (
              <div className="ds-ask-layout">
                <div className="ds-ask-main">
                  <div className="ds-panel-head">
                    <div><span className="mono-label">ASK MIND · GROUNDED IN THIS DESIGN SPEC</span><h3>Questions about {active.name}</h3><p className="ds-copy">Answers use only the imported DesignSpec and this project profile. Analysis, recommendations and approved changes are labelled separately. The assistant cannot change project files; changes go through the proposal workflow.</p></div>
                  </div>
                  <div className="ds-ask-suggestions">
                    {ASK_SUGGESTIONS.map((question) => (
                      <button key={question} type="button" className="ds-suggestion" onClick={() => void ask(question)} disabled={askBusy}>{question}</button>
                    ))}
                  </div>
                  <div className="ds-ask-log" aria-live="polite">
                    {askMessages.length === 0 && <p className="ds-empty">No questions yet. Choose a suggestion or ask your own question below.</p>}
                    {askMessages.map((entry, index) => (
                      <article key={index} className="ds-msg">
                        <div className="ds-msg-q"><Icon name="user" size={14} /><span>{entry.question}</span></div>
                        <div className="ds-msg-a">
                          <div className="ds-msg-meta">
                            <span className={cx("ds-pill", entry.answer.kind === "recommendation" ? "is-inferred" : "is-observed")}>{entry.answer.kind}</span>
                            <span className="ds-kind">{entry.answer.engine.label} · not an applied change</span>
                          </div>
                          {entry.answer.answer.split("\n").map((line, lineIndex) => <p key={lineIndex} className="ds-copy">{line}</p>)}
                          {entry.answer.citations.length > 0 && (
                            <div className="ds-citations">
                              <span className="mono-label">SOURCES</span>
                              {entry.answer.citations.map((citation, citationIndex) => <span key={citationIndex} className="ds-citation">{citation.label}{citation.detail ? ` — ${citation.detail}` : ""}</span>)}
                            </div>
                          )}
                          <p className="ds-kind">{entry.answer.engine.note}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                  {askError && <div className="ds-alert is-high" role="alert"><Icon name="alert" size={15} /><p>{askError}</p></div>}
                  <form className="ds-ask-form" onSubmit={(event) => { event.preventDefault(); void ask(askInput); }}>
                    <input className="ds-input" value={askInput} onChange={(event) => setAskInput(event.target.value)} placeholder="Ask about structure, reuse, responsiveness, dependencies…" aria-label="Ask about this design" maxLength={1000} />
                    <button type="submit" className="ds-btn is-primary" disabled={askBusy || !askInput.trim()}>{askBusy ? <span className="spinner" aria-hidden="true" /> : <Icon name="send" size={14} />} Ask</button>
                  </form>
                </div>
              </div>
            )}

            {inspectTab === "compare" && (
              <div className="ds-panel">
                <div className="ds-panel-head">
                  <div><span className="mono-label">COMPARE DESIGNS</span><h3>Compare {active.name} with another imported design</h3><p className="ds-copy">Compares token values, pages, components and frameworks from two DesignSpecs in this project.</p></div>
                  <select className="ds-input ds-select" value={compareId} onChange={(event) => void loadCompare(event.target.value)} aria-label="Design to compare">
                    <option value="">Choose a design…</option>
                    {designs.filter((entry) => entry.id !== active.id && !entry.archived).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                  </select>
                </div>
                {compareError && <div className="ds-alert is-high" role="alert"><Icon name="alert" size={15} /><p>{compareError}</p></div>}
                {compareLoading && <div className="ds-loading"><span className="spinner" aria-hidden="true" /> Loading design…</div>}
                {compareRecord ? (() => {
                  const colorValues = (record: DesignRecord) => new Set(record.spec.tokens.filter((token) => token.kind === "color").map((token) => token.value.toLowerCase()));
                  const a = colorValues(active);
                  const b = colorValues(compareRecord);
                  const shared = [...a].filter((value) => b.has(value));
                  const onlyA = [...a].filter((value) => !b.has(value));
                  const onlyB = [...b].filter((value) => !a.has(value));
                  const namesA = new Set(active.spec.components.map((entry) => entry.name));
                  const sharedComponents = compareRecord.spec.components.filter((entry) => namesA.has(entry.name));
                  return (
                    <div className="ds-compare">
                      <div className="ds-compare-cols">
                        {[active, compareRecord].map((record) => (
                          <div key={record.id} className="ds-compare-card">
                            <span className="mono-label">{record.id === active.id ? "CURRENT DESIGN" : "COMPARED DESIGN"}</span>
                            <h4>{record.name}</h4>
                            <ul className="ds-list">
                              <li><strong>Source:</strong> {record.source.label} ({record.source.kind})</li>
                              <li><strong>Framework:</strong> {record.spec.requirements.framework ?? "not declared"}</li>
                              <li><strong>Pages:</strong> {record.spec.pages.length} · <strong>Components:</strong> {record.spec.components.length} · <strong>Tokens:</strong> {record.spec.tokens.length}</li>
                              <li><strong>Confidence:</strong> {record.spec.confidence.overall}</li>
                            </ul>
                          </div>
                        ))}
                      </div>
                      <div><span className="mono-label">COLOR TOKENS · {shared.length} shared</span>
                        <div className="ds-swatch-row">
                          {shared.map((value) => <span key={value} className="ds-swatch-chip"><span className="ds-swatch" style={{ background: value }} aria-hidden="true" /><code>{value}</code></span>)}
                          {onlyA.map((value) => <span key={value} className="ds-swatch-chip"><span className="ds-swatch" style={{ background: value }} aria-hidden="true" /><code>{value}</code><small>only {active.name}</small></span>)}
                          {onlyB.map((value) => <span key={value} className="ds-swatch-chip"><span className="ds-swatch" style={{ background: value }} aria-hidden="true" /><code>{value}</code><small>only {compareRecord.name}</small></span>)}
                          {shared.length + onlyA.length + onlyB.length === 0 && <p className="ds-copy">Neither design has color tokens.</p>}
                        </div>
                      </div>
                      <div><span className="mono-label">SHARED COMPONENT NAMES · {sharedComponents.length}</span>
                        <p className="ds-copy">{sharedComponents.map((entry) => entry.name).join(", ") || "No component names are shared."}</p>
                      </div>
                    </div>
                  );
                })() : !compareLoading && <p className="ds-empty">Choose another design to compare.</p>}
              </div>
            )}

            {inspectTab === "info" && (
              <div className="ds-panel">
                <div className="ds-panel-head">
                  <div><span className="mono-label">IMPORT &amp; ANALYSIS INFORMATION</span><h3>Where this design came from and how it was analysed</h3><p className="ds-copy">Mind uses deterministic extraction. AI-style inference only appears as marked inferred or proposed items. No imported script or binary was run.</p></div>
                </div>
                <div className="ds-detail-grid">
                  <div><span className="mono-label">IMPORT SOURCE</span><ul className="ds-list"><li><strong>Kind:</strong> {active.source.kind}</li><li><strong>Label:</strong> {active.source.label}</li>{active.source.url && <li><strong>URL:</strong> <span className="ds-mono">{active.source.url}</span></li>}{active.source.commitSha && <li><strong>Commit:</strong> <span className="ds-mono">{active.source.commitSha}</span></li>}{active.source.branch && <li><strong>Branch:</strong> {active.source.branch}</li>}<li><strong>Imported:</strong> {new Date(active.source.importedAt).toLocaleString()}</li>{active.source.filesInspected !== undefined && <li><strong>Files inspected:</strong> {active.source.filesInspected}{active.source.truncated ? " (archive truncated by limits)" : ""}</li>}</ul></div>
                  <div><span className="mono-label">ANALYSIS CONFIDENCE</span><ul className="ds-list"><li><strong>Overall:</strong> {active.spec.confidence.overall}</li><li><strong>Observed:</strong> {active.spec.confidence.observed}</li><li><strong>Inferred:</strong> {active.spec.confidence.inferred}</li><li><strong>Proposed:</strong> {active.spec.confidence.proposed}</li><li><strong>Engine:</strong> deterministic extraction (no AI model for this import)</li></ul></div>
                  <div><span className="mono-label">LICENSE &amp; REUSE</span><ul className="ds-list"><li><strong>{active.source.license.name}</strong>{active.source.license.spdx ? ` (${active.source.license.spdx})` : ""}</li><li>State: {active.source.license.state}</li><li>File: <span className="ds-mono">{active.source.license.file ?? "none detected"}</span></li><li>{active.source.license.reuse}</li>{active.source.license.copyrightNotices.map((entry) => <li key={entry} className="ds-mono">{entry}</li>)}</ul></div>
                  <div><span className="mono-label">FRAMEWORK &amp; DEPENDENCIES</span><ul className="ds-list"><li><strong>Framework:</strong> {active.spec.requirements.framework ?? "none declared"}</li><li><strong>Styling:</strong> {active.spec.requirements.styling.join(", ") || "none declared"}</li><li><strong>Runtime:</strong> {active.spec.requirements.runtime ?? "none required"}</li><li><strong>Packages:</strong> {active.spec.requirements.packages.map((pkg) => `${pkg.name}${pkg.version ? `@${pkg.version}` : ""}`).join(", ") || "none"}</li><li><strong>Fonts:</strong> {active.spec.requirements.fonts.join(", ") || "none"}</li></ul></div>
                </div>
                <section>
                  <span className="mono-label">ANALYSIS NOTES</span>
                  <ul className="ds-list">{active.spec.analysisNotes.map((note, index) => <li key={index}>{note}</li>)}</ul>
                </section>
                <section>
                  <span className="mono-label">SECURITY CHECKS · {active.security.length} FINDING{active.security.length === 1 ? "" : "S"}</span>
                  {active.security.length === 0 ? <p className="ds-copy">No secret patterns, unsafe archive entries or install scripts were found in the inspected files.</p> : (
                    <ul className="ds-list">{active.security.map((finding, index) => <li key={index}><span className={cx("ds-pill", finding.level === "high" ? "is-conflict" : finding.level === "warning" ? "is-adaptation" : "")}>{finding.level}</span> <strong>{finding.title}</strong>{finding.file ? <span className="ds-mono"> — {finding.file}</span> : null}<br /><span className="ds-copy">{finding.detail}</span></li>)}</ul>
                  )}
                </section>
                <section>
                  <span className="mono-label">ASSUMPTIONS</span>
                  {active.spec.assumptions.length ? <ul className="ds-list">{active.spec.assumptions.map((entry, index) => <li key={index}>{entry.text} <span className="ds-kind">{entry.evidence}</span></li>)}</ul> : <p className="ds-copy">None recorded.</p>}
                </section>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="ds-home">
          <section className="ds-import-card" aria-label="Import a design">
            <div className="ds-import-head">
              <div>
                <span className="mono-label">IMPORT A DESIGN</span>
                <h2>Bring your own interface into {project.name}</h2>
                <p className="ds-copy">Import a screenshot, a DESIGN.md, a frontend ZIP, a public GitHub repository, a website reference or a written idea. Every source produces one normalized DesignSpec with observed, inferred and proposed parts marked separately.</p>
              </div>
            </div>
            <div className="ds-source-grid" role="tablist" aria-label="Import source type">
              {SOURCES.map((source) => (
                <button key={source.kind} type="button" role="tab" aria-selected={sourceKind === source.kind} className={cx("ds-source", sourceKind === source.kind && "is-active")} onClick={() => chooseSource(source.kind)} data-ds-source={source.kind}>
                  <Icon name={source.kind === "image" ? "design" : source.kind === "markdown" ? "book" : source.kind === "template" ? "layers" : source.kind === "github" ? "source" : source.kind === "website" ? "globe" : "spark"} size={17} />
                  <span><strong>{source.short}</strong><small>{source.hint}</small></span>
                </button>
              ))}
            </div>

            <div className="ds-import-body">
              {(sourceKind === "image" || sourceKind === "markdown" || sourceKind === "template") && (
                <div
                  className={cx("ds-drop", dragOver && "is-over", pendingFile && "has-file")}
                  onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="ds-file-input"
                    id="ds-file-input"
                    accept={sourceKind === "image" ? "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" : sourceKind === "markdown" ? ".md,.markdown,.txt,text/markdown,text/plain" : ".zip,application/zip"}
                    onChange={(event) => { const file = event.target.files?.[0]; if (file) void acceptFile(file); }}
                  />
                  <label htmlFor="ds-file-input" className="ds-drop-label">
                    <Icon name="download" size={20} />
                    <strong>{pendingFile ? pendingFile.file.name : sourceTab.label}</strong>
                    <span>{pendingFile ? `${formatBytes(pendingFile.file.size)} ready to import — choose another file to replace it` : "Drop a file here or click to choose a file"}</span>
                    <small>{sourceTab.formats}</small>
                  </label>
                  {pendingFile && <button type="button" className="ds-btn" onClick={resetImportInput}>Remove file</button>}
                </div>
              )}
              {sourceKind === "markdown" && (
                <textarea className="ds-textarea" rows={4} placeholder="…or paste DESIGN.md / design instructions here." value={textValue} onChange={(event) => setTextValue(event.target.value)} aria-label="Design specification text" maxLength={MAX_DOC} />
              )}
              {sourceKind === "idea" && (
                <textarea className="ds-textarea" rows={5} placeholder='Example: "Create a dark engineering dashboard with a collapsible navigation panel, interactive graph visualization, right-side component inspector and minimal typography."' value={textValue} onChange={(event) => setTextValue(event.target.value)} aria-label="Design idea" maxLength={8000} />
              )}
              {(sourceKind === "github" || sourceKind === "website") && (
                <input className="ds-input" type="url" placeholder={sourceKind === "github" ? "https://github.com/owner/repo" : "https://example.com"} value={urlValue} onChange={(event) => setUrlValue(event.target.value)} aria-label={sourceKind === "github" ? "GitHub repository URL" : "Website URL"} maxLength={300} />
              )}
              <div className="ds-import-row">
                <input className="ds-input" placeholder="Design name (optional)" value={nameValue} onChange={(event) => setNameValue(event.target.value)} maxLength={80} aria-label="Design name (optional)" />
                <button type="button" className="ds-btn is-primary" onClick={() => void runImport()} disabled={busyImport} data-ds-import-submit="true">
                  {busyImport ? <><span className="spinner" aria-hidden="true" /> Analysing…</> : <><Icon name="spark" size={15} /> Import and analyse</>}
                </button>
              </div>
              <p className="ds-hint">{sourceTab.formats}. Imported content is treated as untrusted data. Mind reads it as text only and never runs scripts from it. {sourceKind === "github" ? "Private repositories need the server GitHub connection (GITHUB_TOKEN); tokens are never requested in chat." : sourceKind === "website" ? "Mind does not bypass sign-in, paywalls or access controls." : "Files are validated before analysis."}</p>
              {importError && <div className="ds-alert is-high" role="alert"><Icon name="alert" size={15} /><p>{importError}</p></div>}
            </div>
          </section>

          <section className="ds-library" aria-label="Imported designs library">
            <div className="ds-library-head">
              <div>
                <span className="mono-label">IMPORTED DESIGNS · {project.name.toUpperCase()}</span>
                <h3>Designs saved for this project</h3>
                <p className="ds-copy">Designs are stored by Mind&apos;s design service and scoped to this project and your account. Other projects cannot see them.</p>
              </div>
              <div className="ds-head-actions">
                {archivedCount > 0 && <button type="button" className="ds-btn" onClick={() => setShowArchived((value) => !value)}>{showArchived ? "Hide archived" : `Show archived (${archivedCount})`}</button>}
                <button type="button" className="ds-btn" onClick={() => void refreshList()} disabled={listLoading}><Icon name="rotate-ccw" size={14} /> Refresh</button>
              </div>
            </div>
            {listError && <div className="ds-alert is-high" role="alert"><Icon name="alert" size={15} /><p>{listError}</p></div>}
            {listLoading && designs.length === 0 && <div className="ds-loading"><span className="spinner" aria-hidden="true" /> Loading designs…</div>}
            {!listLoading && visibleDesigns.length === 0 && (
              <div className="ds-empty-state">
                <PixelMark />
                <strong>No designs in this project yet</strong>
                <p>Import an image, DESIGN.md, frontend ZIP, GitHub repository, website or idea above. The imported design opens in the inspection workspace.</p>
              </div>
            )}
            <div className="ds-card-grid">
              {visibleDesigns.map((entry) => {
                const applied = entry.integrationStatus === "applied" || projectDesignImports.some((integration) => integration.designId === entry.id);
                return (
                  <article key={entry.id} className={cx("ds-card", entry.archived && "is-archived")} data-ds-design={entry.id}>
                    <button type="button" className="ds-card-main" onClick={() => void openDesign(entry.id)} disabled={recordLoading}>
                      <div className="ds-thumb">
                        {entry.assetUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={entry.assetUrl} alt="" loading="lazy" />
                        ) : (
                          <span className="ds-thumb-glyph" aria-hidden="true">{entry.previewKind === "html" ? "▭" : entry.previewKind === "tokens" ? "#" : "≡"}</span>
                        )}
                      </div>
                      <div className="ds-card-copy">
                        <strong>{entry.name}</strong>
                        <span className="ds-card-meta">{entry.sourceLabel} · {formatDate(entry.createdAt)}</span>
                        <div className="ds-card-pills">
                          <span className="ds-pill">{entry.kind}</span>
                          <span className="ds-pill">{entry.framework ?? "framework unknown"}</span>
                          <span className={cx("ds-pill", applied ? "is-ok" : "")}>{applied ? "Integrated" : "Not integrated"}</span>
                          <span className="ds-kind">{entry.pageCount} pages · {entry.componentCount} components · {entry.overallConfidence} confidence</span>
                        </div>
                        {entry.license.state === "none-detected" && (entry.kind === "template" || entry.kind === "github") && <span className="ds-pill is-conflict">No license — code reuse blocked</span>}
                      </div>
                    </button>
                    <div className="ds-card-actions">
                      <button type="button" className="ds-btn" onClick={() => { setActive(null); void openDesign(entry.id).then(() => { setRenaming(false); }); }}>Inspect</button>
                      <button type="button" className="ds-btn" onClick={() => void archiveDesign(entry)}>{entry.archived ? "Restore" : "Archive"}</button>
                      <button type="button" className="ds-btn is-danger" onClick={() => void deleteDesign(entry)} aria-label={`Delete ${entry.name}`}>Delete</button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {active && activeIntegrations.length > 0 && tab === "designs" && !proposalOpen && inspectTab !== "integrate" && (
        <div className="ds-applied-strip">
          <span><Icon name="check" size={14} /> Applied to this project: {activeIntegrations.flatMap((entry) => entry.files.map((file) => file.targetPath)).slice(0, 3).join(", ")}{activeIntegrations.flatMap((entry) => entry.files).length > 3 ? " …" : ""}</span>
          <button type="button" className="ds-link-btn" onClick={() => setInspectTab("integrate")}>Manage / roll back</button>
        </div>
      )}

      {proposal && active && proposalOpen && (
        <DesignProposalModal
          proposal={proposal}
          record={active}
          busy={applying}
          error={proposalError}
          onClose={() => { if (!applying) { setProposalOpen(false); setProposal(null); setProposalError(""); } }}
          onApprove={() => void approveProposal()}
        />
      )}
    </div>
  );
}
