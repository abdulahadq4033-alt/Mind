"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import { AuthGate } from "@/components/auth-gate";
import { Icon } from "@/components/icon";
import { DeleteProjectDialog } from "@/components/project-dialogs";
import { ProfileMenu } from "@/components/profile-menu";
import { PixelMark, cx, EASE_OUT } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { PlanningServiceError, planningService } from "@/lib/planning-service";
import { openSourceService } from "@/lib/opensource-service";
import { graphService } from "@/lib/graph-service";
import { harnessService } from "@/lib/harness-service";
import { intelligenceService } from "@/lib/intelligence-service";
import { designService } from "@/lib/design-service";
import { infrastructureService } from "@/lib/infrastructure-service";
import { projectService } from "@/lib/project-service";
import { SelectionProvider } from "@/lib/selection-context";
import { deriveSchema } from "@/lib/schema";
import { makeId } from "@/lib/seed";
import type {
  ActivityKind,
  CanvasComment,
  CanvasEdge,
  CanvasGroup,
  CanvasItem,
  CanvasNode,
  CanvasNote,
  CanvasText,
  CanvasTool,
  CanvasViewport,
  DatabaseSchema,
  NodeType,
  Project,
  ProjectStatus,
  WorkspaceView,
} from "@/lib/types";
import { GraphErrorBoundary } from "@/components/workspace/pcg-boundary";
import { WorkspaceCanvas } from "@/components/workspace/workspace-canvas";
import {
  applyGraphProposalToProject,
  buildProjectContextGraph,
  type GraphChangeProposal,
} from "@/lib/context-graph";
import {
  applyIntegrationToProject,
  revertIntegrationFromProject,
} from "@/lib/opensource/apply";
import { projectProfileFromProject } from "@/lib/opensource/compatibility";
import type {
  IntegrationProposal,
  RepoAnalysis,
  RepoGraphNode,
} from "@/lib/opensource/types";
import {
  applyDesignIntegrationToProject,
  revertDesignIntegrationFromProject,
} from "@/lib/design/integrate";
import type { DesignProposal, DesignRecord } from "@/lib/design/types";
import type { UiFlowGraph } from "@/lib/design/flows";
import { DatabaseEditor } from "@/components/workspace/database-editor";
import {
  DatabaseInspector,
  type DbSelection,
} from "@/components/workspace/database-inspector";
import { WorkspaceInspector } from "@/components/workspace/workspace-inspector";
import { WorkspaceLens } from "@/components/workspace/workspace-lens";
import { SchemaWorkspaceLens } from "@/components/workspace/workspace-schema-lens";
import {
  WORKSPACE_TYPE_META,
  applyRefinedProposal,
  proposalFromProject,
} from "@/lib/workspaces";
import {
  ShareDialog,
  WorkspaceSettingsDialog,
} from "@/components/workspace/workspace-dialogs";
import {
  MIN_ZOOM,
  NODE_DEFAULTS,
  NODE_HEIGHT,
  NODE_META,
  NODE_TYPES,
  NODE_WIDTH,
  TOOLBAR_ITEMS,
  VIEW_ITEMS,
  VIEW_LABELS,
  connectionActivity,
  getBounds,
  toolHint,
} from "@/components/workspace/workspace-meta";

const PLANNER_SUGGESTIONS = [
  "Explain the authentication architecture.",
  "Show all components connected to the API gateway.",
  "What happens if I replace PostgreSQL with MongoDB?",
  "Identify missing security controls.",
  "Add Redis caching between the API gateway and services.",
  "Recommend improvements to this architecture.",
  "Generate implementation tasks for the authentication module.",
];

const ProjectContextGraph = dynamic(
  () =>
    import("@/components/workspace/project-context-graph").then(
      (module) => module.ProjectContextGraph,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="pcg-root" data-graph-loading="true">
        <div className="pcg-boot" role="status" aria-live="polite">
          <div className="pcg-boot-brand">
            <PixelMark />
            <span>mind</span>
          </div>
          <span className="mono-label">MAPPING PROJECT CONTEXT</span>
          <span className="pcg-boot-line" aria-hidden="true" />
        </div>
      </div>
    ),
  },
);

const DesignImporterWorkspace = dynamic(
  () =>
    import("@/components/workspace/design-importer").then(
      (module) => module.DesignImporter,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="ds-root" data-designs-state="loading">
        <div className="ds-loading"><span className="spinner" aria-hidden="true" /> Opening Design Importer…</div>
      </div>
    ),
  },
);

const InfrastructureWorkspace = dynamic(
  () =>
    import("@/components/workspace/infrastructure-workspace").then(
      (m) => m.InfrastructureWorkspace,
    ),
  { ssr: false },
);

const AgentHandoffView = dynamic(
  () => import("@/components/workspace/agent-handoff").then((m) => m.AgentHandoffView),
  { ssr: false },
);

const DocumentationWorkspace = dynamic(
  () =>
    import("@/components/workspace/documentation-workspace").then(
      (m) => m.DocumentationWorkspace,
    ),
  { ssr: false },
);

const OpenSourceExplorer = dynamic(
  () =>
    import("@/components/workspace/open-source-explorer").then(
      (module) => module.OpenSourceExplorer,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="ose-root" data-ose-state="loading">
        <div className="ose-boot" role="status" aria-live="polite">
          <PixelMark />
          <span className="mono-label">OPENING OPEN SOURCE EXPLORER</span>
          <span className="ose-boot-line" aria-hidden="true" />
        </div>
      </div>
    ),
  },
);

type LensView = Exclude<WorkspaceView, "architecture">;
type ItemMove = { id: string; x: number; y: number };
type ApplyOptions = {
  activity?: ActivityKind;
  history?: "push" | "coalesce" | "none";
  historyKey?: string;
};

function activityForTypes(types: NodeType[]): ActivityKind {
  return connectionActivity(types);
}

function activityForItem(item: CanvasItem): ActivityKind {
  if (item.kind === "node") return activityForTypes([item.type]);
  if (item.kind === "group") return "architecture";
  return "planning";
}

function slugForFile(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "project"
  );
}

export function WorkspacePage({ projectId }: { projectId: string }) {
  return (
    <AuthGate>
      <Workspace projectId={projectId} />
    </AuthGate>
  );
}

function Workspace({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const reduce = useReducedMotion();
  const userId = user?.id ?? "";

  const [project, setProject] = useState<Project | null>(null);
  const projectRef = useRef<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"missing" | "storage" | "">("");

  const [viewport, setViewport] = useState<CanvasViewport>({
    x: 0,
    y: 0,
    zoom: 1,
  });
  const viewportRef = useRef(viewport);
  const [needsFit, setNeedsFit] = useState(false);

  const [dbViewport, setDbViewport] = useState<CanvasViewport>({
    x: 0,
    y: 0,
    zoom: 1,
  });
  const dbViewportRef = useRef(dbViewport);
  const dbVisitedRef = useRef(false);
  const [needsDbFit, setNeedsDbFit] = useState(false);
  const [dbSelection, setDbSelection] = useState<DbSelection>(null);
  const [dbInspectorOpen, setDbInspectorOpen] = useState(false);

  const [view, setView] = useState<string>("graph");
  const [graphKey, setGraphKey] = useState(0);
  const [tool, setToolState] = useState<CanvasTool>("select");
  const [addType, setAddType] = useState<NodeType>("backend");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [lensOpen, setLensOpen] = useState(true);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceHeldRef = useRef(false);

  const [toast, setToast] = useState("");
  const [saveError, setSaveError] = useState(false);
  const saveErrorRef = useRef(false);
  const [historyState, setHistoryState] = useState({ undo: 0, redo: 0 });
  const historyRef = useRef<{ past: Project[]; future: Project[] }>({
    past: [],
    future: [],
  });
  const lastCoalesceRef = useRef<{ key: string; at: number } | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const [planPrompt, setPlanPrompt] = useState("");
  const [planBusy, setPlanBusy] = useState(false);
  const [planNotice, setPlanNotice] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);
  const [oseContext, setOseContext] = useState<{
    analysis: RepoAnalysis;
    selectedNode: RepoGraphNode | null;
  } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [infraKey, setInfraKey] = useState(0);
  const [chatMessages, setChatMessages] = useState<
    Array<{
      id: string;
      role: "user" | "assistant";
      text: string;
      contextLabel?: string;
      pendingRunId?: string;
      pendingProposal?: {
        proposal: NonNullable<ReturnType<typeof proposalFromProject>>;
        note: string;
        addedWorkspaceId?: string;
      };
    }>
  >([]);

  useEffect(() => {
    if (typeof window === "undefined" || !project?.id) return;
    try {
      const raw = window.sessionStorage.getItem(`mind.chat.${project.id}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setChatMessages(Array.isArray(parsed) ? parsed : []);
    } catch {
      setChatMessages([]);
    }
  }, [project?.id]);

  useEffect(() => {
    if (typeof window === "undefined" || !project?.id) return;
    try {
      window.sessionStorage.setItem(
        `mind.chat.${project.id}`,
        JSON.stringify(chatMessages.slice(-40)),
      );
    } catch {
      /* Ignore storage quota errors. */
    }
  }, [project?.id, chatMessages]);

  const syncHistory = useCallback(() => {
    setHistoryState({
      undo: historyRef.current.past.length,
      redo: historyRef.current.future.length,
    });
  }, []);

  const reportSaveError = useCallback((cause: unknown) => {
    const message =
      cause instanceof Error ? cause.message : "Changes were not saved.";
    saveErrorRef.current = true;
    setSaveError(true);
    setToast(message);
  }, []);

  const persist = useCallback(
    (next: Project, activityKind?: ActivityKind | null) => {
      if (!userId) return;
      projectService
        .saveProject(userId, next, { activityKind: activityKind ?? null })
        .then(() => {
          if (saveErrorRef.current) {
            saveErrorRef.current = false;
            setSaveError(false);
          }
        })
        .catch(reportSaveError);
    },
    [userId, reportSaveError],
  );

  const apply = useCallback(
    (mutator: (previous: Project) => Project, options: ApplyOptions = {}) => {
      const previous = projectRef.current;
      if (!previous) return;
      const mutated = mutator(previous);
      if (mutated === previous) return;
      const next: Project = {
        ...mutated,
        updatedAt: new Date().toISOString(),
      };
      const mode = options.history ?? "push";
      if (mode !== "none") {
        const push = () => {
          historyRef.current.past.push(previous);
          if (historyRef.current.past.length > 60) {
            historyRef.current.past.shift();
          }
          historyRef.current.future = [];
        };
        if (mode === "coalesce" && options.historyKey) {
          const now = Date.now();
          const last = lastCoalesceRef.current;
          if (
            !last ||
            last.key !== options.historyKey ||
            now - last.at > 900
          ) {
            push();
          }
          lastCoalesceRef.current = { key: options.historyKey, at: now };
        } else {
          push();
          lastCoalesceRef.current = null;
        }
        syncHistory();
      }
      projectRef.current = next;
      setProject(next);
      persist(next, options.activity ?? null);
    },
    [persist, syncHistory],
  );

  // Persist an approved graph proposal first. The graph updates only after the
  // save succeeds, so a failed save never shows unconfirmed architecture.
  const applyGraphProposal = useCallback(
    async (
      proposal: GraphChangeProposal,
    ): Promise<{ ok: boolean; note: string; appliedNodeIds?: string[] }> => {
      const current = projectRef.current;
      if (!current || !userId) {
        return { ok: false, note: "The project is not ready. Try again." };
      }
      const result = applyGraphProposalToProject(current, proposal);
      if (!result.project) {
        return {
          ok: false,
          note: result.note || "This change cannot be applied to the project data.",
        };
      }
      try {
        await projectService.saveProject(userId, result.project, {
          activityKind: "architecture",
        });
      } catch (cause) {
        reportSaveError(cause);
        return {
          ok: false,
          note:
            cause instanceof Error
              ? cause.message
              : "The change could not be saved.",
        };
      }
      historyRef.current.past.push(current);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
      historyRef.current.future = [];
      lastCoalesceRef.current = null;
      syncHistory();
      projectRef.current = result.project;
      setProject(result.project);
      if (saveErrorRef.current) {
        saveErrorRef.current = false;
        setSaveError(false);
      }
      return {
        ok: true,
        note: result.note,
        appliedNodeIds: result.appliedNodeIds,
      };
    },
    [reportSaveError, syncHistory, userId],
  );

  // Persist an approved open-source integration first, then update state.
  const applyOpenSourceIntegration = useCallback(
    async (
      proposal: IntegrationProposal,
      analysis: RepoAnalysis,
    ): Promise<{ ok: boolean; note: string }> => {
      const current = projectRef.current;
      if (!current || !userId) {
        return { ok: false, note: "The project is not ready. Try again." };
      }
      const result = applyIntegrationToProject(current, proposal, analysis);
      if (!result.project) {
        return {
          ok: false,
          note: result.note || "The integration cannot be applied to the project data.",
        };
      }
      try {
        await projectService.saveProject(userId, result.project, {
          activityKind: "architecture",
        });
      } catch (cause) {
        reportSaveError(cause);
        return {
          ok: false,
          note:
            cause instanceof Error
              ? cause.message
              : "The integration could not be saved.",
        };
      }
      historyRef.current.past.push(current);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
      historyRef.current.future = [];
      lastCoalesceRef.current = null;
      syncHistory();
      projectRef.current = result.project;
      setProject(result.project);
      if (saveErrorRef.current) {
        saveErrorRef.current = false;
        setSaveError(false);
      }
      return { ok: true, note: result.note };
    },
    [reportSaveError, syncHistory, userId],
  );

  const revertOpenSourceIntegration = useCallback(
    async (integrationId: string): Promise<{ ok: boolean; note: string }> => {
      const current = projectRef.current;
      if (!current || !userId) {
        return { ok: false, note: "The project is not ready. Try again." };
      }
      const result = revertIntegrationFromProject(current, integrationId);
      if (!result.project) {
        return {
          ok: false,
          note: result.note || "The integration cannot be rolled back.",
        };
      }
      try {
        await projectService.saveProject(userId, result.project, {
          activityKind: "architecture",
        });
      } catch (cause) {
        reportSaveError(cause);
        return {
          ok: false,
          note:
            cause instanceof Error
              ? cause.message
              : "The rollback could not be saved.",
        };
      }
      historyRef.current.past.push(current);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
      historyRef.current.future = [];
      lastCoalesceRef.current = null;
      syncHistory();
      projectRef.current = result.project;
      setProject(result.project);
      if (saveErrorRef.current) {
        saveErrorRef.current = false;
        setSaveError(false);
      }
      return { ok: true, note: result.note };
    },
    [reportSaveError, syncHistory, userId],
  );

  // Persist an approved design integration, then update state.
  const applyDesignIntegration = useCallback(
    async (proposal: DesignProposal, record: DesignRecord): Promise<{ ok: boolean; note: string }> => {
      const current = projectRef.current;
      if (!current || !userId) return { ok: false, note: "The project is not ready. Try again." };
      const result = applyDesignIntegrationToProject(current, record, proposal);
      if (!result.project) return { ok: false, note: result.note || "The design integration cannot be applied." };
      const next: Project = { ...result.project, uiFlows: current.uiFlows };
      try {
        await projectService.saveProject(userId, next, { activityKind: "architecture" });
      } catch (cause) {
        reportSaveError(cause);
        return { ok: false, note: cause instanceof Error ? cause.message : "The design integration could not be saved." };
      }
      historyRef.current.past.push(current);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
      historyRef.current.future = [];
      lastCoalesceRef.current = null;
      syncHistory();
      projectRef.current = next;
      setProject(next);
      if (saveErrorRef.current) { saveErrorRef.current = false; setSaveError(false); }
      return { ok: true, note: result.note };
    },
    [reportSaveError, syncHistory, userId],
  );

  const revertDesignIntegration = useCallback(
    async (integrationId: string): Promise<{ ok: boolean; note: string }> => {
      const current = projectRef.current;
      if (!current || !userId) return { ok: false, note: "The project is not ready. Try again." };
      const result = revertDesignIntegrationFromProject(current, integrationId);
      if (!result.project) return { ok: false, note: result.note || "The design integration cannot be rolled back." };
      const next: Project = { ...result.project, uiFlows: current.uiFlows };
      try {
        await projectService.saveProject(userId, next, { activityKind: "architecture" });
      } catch (cause) {
        reportSaveError(cause);
        return { ok: false, note: cause instanceof Error ? cause.message : "The rollback could not be saved." };
      }
      historyRef.current.past.push(current);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
      historyRef.current.future = [];
      lastCoalesceRef.current = null;
      syncHistory();
      projectRef.current = next;
      setProject(next);
      if (saveErrorRef.current) { saveErrorRef.current = false; setSaveError(false); }
      return { ok: true, note: result.note };
    },
    [reportSaveError, syncHistory, userId],
  );

  // Persist UI/UX flow graphs in the project record (autosave from the flow editor).
  const saveUiFlows = useCallback(
    async (graphs: UiFlowGraph[], note: string): Promise<{ ok: boolean; note: string }> => {
      const current = projectRef.current;
      if (!current || !userId) return { ok: false, note: "The project is not ready. Try again." };
      if (JSON.stringify(current.uiFlows ?? []) === JSON.stringify(graphs)) return { ok: true, note };
      const next: Project = { ...current, uiFlows: graphs, updatedAt: new Date().toISOString() };
      try {
        await projectService.saveProject(userId, next, { activityKind: "architecture" });
      } catch (cause) {
        reportSaveError(cause);
        return { ok: false, note: cause instanceof Error ? cause.message : "The flow graph could not be saved." };
      }
      projectRef.current = next;
      setProject(next);
      if (saveErrorRef.current) { saveErrorRef.current = false; setSaveError(false); }
      return { ok: true, note };
    },
    [reportSaveError, userId],
  );

  // Load the project.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    projectService
      .getProject(userId, projectId)
      .then((loaded) => {
        if (!active) return;
        if (!loaded) {
          setLoadError("missing");
          setLoading(false);
          return;
        }
        projectRef.current = loaded;
        setProject(loaded);
        // Fits smaller than the manual zoom limit (wide graphs on phones)
        // should re-fit to the current screen instead of restoring tiny.
        const savedViewport = loaded.viewport;
        const shouldFit = !savedViewport || savedViewport.zoom < MIN_ZOOM;
        const initialViewport = shouldFit
          ? { x: 0, y: 0, zoom: 1 }
          : savedViewport;
        viewportRef.current = initialViewport;
        setViewport(initialViewport);
        setNeedsFit(shouldFit);
        const savedSchemaViewport = loaded.schemaViewport;
        const shouldFitDb =
          !savedSchemaViewport || savedSchemaViewport.zoom < MIN_ZOOM;
        const initialDbViewport = shouldFitDb
          ? { x: 0, y: 0, zoom: 1 }
          : savedSchemaViewport;
        dbViewportRef.current = initialDbViewport;
        setDbViewport(initialDbViewport);
        setNeedsDbFit(shouldFitDb);
        setDbSelection(null);
        setDbInspectorOpen(false);
        historyRef.current = { past: [], future: [] };
        lastCoalesceRef.current = null;
        syncHistory();
        setHistoryState({ undo: 0, redo: 0 });
        setSelectedIds([]);
        setInspectorOpen(false);
        setToolState("select");
        setPaletteOpen(false);
        setLensOpen(true);
        setView("graph");
        setLoading(false);
        document.title = `${loaded.name} — Mind`;
      })
      .catch(() => {
        if (!active) return;
        setLoadError("storage");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, projectId, syncHistory]);

  const handleViewportChange = useCallback((next: CanvasViewport) => {
    viewportRef.current = next;
    setViewport(next);
  }, []);

  // Persist the viewport without changing the project's modified time.
  useEffect(() => {
    viewportRef.current = viewport;
    if (loading || !userId || !projectRef.current) return;
    const timer = window.setTimeout(() => {
      const current = projectRef.current;
      if (!current) return;
      void projectService
        .saveViewport(userId, current.id, viewport)
        .catch(() => undefined);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [viewport, loading, userId]);

  const handleDbViewportChange = useCallback((next: CanvasViewport) => {
    dbViewportRef.current = next;
    setDbViewport(next);
  }, []);

  // Persist the database viewport without changing the modified time. Only
  // save after the database view has opened and is fitted.
  useEffect(() => {
    dbViewportRef.current = dbViewport;
    if (loading || !userId || !projectRef.current) return;
    const currentType = projectRef.current?.workspaces?.length
      ? (projectRef.current.workspaces.find((workspace) => workspace.id === view)?.type ?? "architecture")
      : view;
    if (currentType !== "database" || needsDbFit) return;
    dbVisitedRef.current = true;
    const timer = window.setTimeout(() => {
      const current = projectRef.current;
      if (!current) return;
      void projectService
        .saveSchemaViewport(userId, current.id, dbViewport)
        .catch(() => undefined);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [dbViewport, loading, userId, view, needsDbFit]);

  useEffect(
    () => () => {
      const current = projectRef.current;
      if (current && userId) {
        void projectService
          .saveViewport(userId, current.id, viewportRef.current)
          .catch(() => undefined);
        if (dbVisitedRef.current) {
          void projectService
            .saveSchemaViewport(userId, current.id, dbViewportRef.current)
            .catch(() => undefined);
        }
      }
    },
    [userId],
  );

  useEffect(() => {
    if (selectedIds.length > 0) setInspectorOpen(true);
  }, [selectedIds]);

  // Drop a database selection that no longer exists after undo or delete.
  useEffect(() => {
    if (!dbSelection || !project) return;
    const schema = project.schema ?? deriveSchema(project.plan);
    const exists =
      dbSelection.kind === "table"
        ? schema.tables.some((table) => table.id === dbSelection.id)
        : schema.relationships.some(
            (relationship) => relationship.id === dbSelection.id,
          );
    if (!exists) {
      setDbSelection(null);
      setDbInspectorOpen(false);
    }
  }, [project, dbSelection]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        exportRef.current &&
        !exportRef.current.contains(event.target)
      ) {
        setExportOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [exportOpen]);

  const handleSelect = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    setPaletteOpen(false);
  }, []);

  const handleDbSelect = useCallback((next: DbSelection) => {
    setDbSelection(next);
    setDbInspectorOpen(Boolean(next));
  }, []);

  const updateSchema = useCallback(
    (
      updater: (schema: DatabaseSchema) => DatabaseSchema,
      historyKey?: string,
    ) => {
      apply(
        (previous) => {
          const base = previous.schema ?? deriveSchema(previous.plan);
          const next = updater(base);
          if (next === base) return previous;
          return { ...previous, schema: next };
        },
        {
          activity: "schema",
          history: historyKey ? "coalesce" : "push",
          historyKey,
        },
      );
    },
    [apply],
  );

  const updateItem = useCallback(
    (
      id: string,
      updater: (item: CanvasItem) => CanvasItem,
      historyKey?: string,
    ) => {
      const existing = projectRef.current?.items.find((item) => item.id === id);
      if (!existing) return;
      const activity = activityForItem(existing);
      apply(
        (previous) => {
          const index = previous.items.findIndex((item) => item.id === id);
          if (index === -1) return previous;
          const current = previous.items[index];
          const next = updater(current);
          if (next === current) return previous;
          const items = [...previous.items];
          items[index] = next;
          return { ...previous, items };
        },
        {
          activity,
          history: historyKey ? "coalesce" : "push",
          historyKey,
        },
      );
    },
    [apply],
  );

  const updateDoc = useCallback(
    (docId: string, body: string) => {
      apply(
        (previous) => ({
          ...previous,
          plan: {
            ...previous.plan,
            docs: previous.plan.docs.map((doc) =>
              doc.id === docId ? { ...doc, body } : doc,
            ),
          },
        }),
        { activity: "planning", history: "coalesce", historyKey: `doc:${docId}` },
      );
    },
    [apply],
  );

  const updateWorkspaceSection = useCallback(
    (workspaceId: string, sectionId: string, body: string) => {
      apply(
        (previous) => ({
          ...previous,
          workspaces: previous.workspaces?.map((workspace) =>
            workspace.id === workspaceId
              ? {
                  ...workspace,
                  initialData: {
                    ...workspace.initialData,
                    sections: workspace.initialData.sections.map((section) =>
                      section.id === sectionId ? { ...section, body } : section,
                    ),
                  },
                }
              : workspace,
          ),
        }),
        { activity: "planning", history: "coalesce", historyKey: `ws:${workspaceId}:${sectionId}` },
      );
    },
    [apply],
  );

  const moveItems = useCallback(
    (moves: ItemMove[]) => {
      const moveMap = new Map(moves.map((move) => [move.id, move]));
      apply(
        (previous) => ({
          ...previous,
          items: previous.items.map((item) => {
            const move = moveMap.get(item.id);
            if (!move) return item;
            const x = Math.round(move.x * 10) / 10;
            const y = Math.round(move.y * 10) / 10;
            if (item.x === x && item.y === y) return item;
            return { ...item, x, y };
          }),
        }),
        { activity: "architecture" },
      );
    },
    [apply],
  );

  const addEdge = useCallback(
    (from: string, to: string): boolean => {
      const current = projectRef.current;
      if (!current || from === to) return false;
      const fromNode = current.items.find(
        (item): item is CanvasNode => item.kind === "node" && item.id === from,
      );
      const toNode = current.items.find(
        (item): item is CanvasNode => item.kind === "node" && item.id === to,
      );
      if (!fromNode || !toNode) return false;
      const exists = current.edges.some(
        (edge) =>
          (edge.from === from && edge.to === to) ||
          (edge.from === to && edge.to === from),
      );
      if (exists) {
        setToast("Those components are already connected.");
        return false;
      }
      const edge: CanvasEdge = { id: makeId("edge"), from, to };
      apply(
        (previous) => ({ ...previous, edges: [...previous.edges, edge] }),
        { activity: connectionActivity([fromNode.type, toNode.type]) },
      );
      return true;
    },
    [apply],
  );

  const addItemAt = useCallback(
    (kind: "node" | "text" | "note" | "comment" | "group", point: { x: number; y: number }) => {
      const x = Math.round(point.x);
      const y = Math.round(point.y);
      let newItem: CanvasItem;
      let activity: ActivityKind = "planning";

      if (kind === "node") {
        const defaults = NODE_DEFAULTS[addType];
        newItem = {
          id: makeId("node"),
          kind: "node",
          type: addType,
          name: defaults.name,
          description: defaults.description,
          x: x - NODE_WIDTH / 2,
          y: y - NODE_HEIGHT / 2,
          properties: [{ key: "Owner", value: "Unassigned" }],
          config: [],
        } satisfies CanvasNode;
        activity = activityForTypes([addType]);
      } else if (kind === "text") {
        newItem = {
          id: makeId("text"),
          kind: "text",
          text: "New text",
          x,
          y,
          w: 220,
        } satisfies CanvasText;
      } else if (kind === "note") {
        newItem = {
          id: makeId("note"),
          kind: "note",
          title: "Note",
          body: "Add context for your team.",
          x,
          y,
        } satisfies CanvasNote;
      } else if (kind === "comment") {
        newItem = {
          id: makeId("comment"),
          kind: "comment",
          text: "Add a comment…",
          author: user?.name ?? "Mind user",
          createdAt: new Date().toISOString(),
          resolved: false,
          x,
          y,
        } satisfies CanvasComment;
      } else {
        const count =
          (projectRef.current?.items.filter((item) => item.kind === "group")
            .length ?? 0) + 1;
        newItem = {
          id: makeId("group"),
          kind: "group",
          title: `Group ${count}`,
          x,
          y,
          w: 420,
          h: 280,
        } satisfies CanvasGroup;
        activity = "architecture";
      }

      apply(
        (previous) => ({ ...previous, items: [...previous.items, newItem] }),
        { activity },
      );
      setSelectedIds([newItem.id]);
      setToolState("select");
      setPaletteOpen(false);
      setPlanNotice(null);
    },
    [addType, apply, user?.name],
  );

  const deleteSelection = useCallback(() => {
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    const current = projectRef.current;
    if (!current) return;
    const removed = current.items.filter((item) => ids.has(item.id));
    if (removed.length === 0) return;
    const firstNode = removed.find(
      (item): item is CanvasNode => item.kind === "node",
    );
    const activity: ActivityKind = firstNode
      ? activityForTypes([firstNode.type])
      : removed.some((item) => item.kind !== "text" && item.kind !== "note" && item.kind !== "comment")
        ? "architecture"
        : "planning";
    apply(
      (previous) => ({
        ...previous,
        items: previous.items.filter((item) => !ids.has(item.id)),
        edges: previous.edges.filter(
          (edge) => !ids.has(edge.from) && !ids.has(edge.to),
        ),
      }),
      { activity },
    );
    setSelectedIds([]);
  }, [apply, selectedIds]);

  const groupSelection = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const chosen = current.items.filter((item) => selectedIds.includes(item.id));
    const bounds = getBounds(chosen);
    if (!bounds) {
      setToolState("group");
      return;
    }
    const count =
      current.items.filter((item) => item.kind === "group").length + 1;
    const group: CanvasGroup = {
      id: makeId("group"),
      kind: "group",
      title: `Group ${count}`,
      x: bounds.x - 32,
      y: bounds.y - 58,
      w: bounds.w + 64,
      h: bounds.h + 92,
    };
    apply(
      (previous) => ({ ...previous, items: [...previous.items, group] }),
      { activity: "architecture" },
    );
    setSelectedIds([group.id]);
    setToolState("select");
  }, [apply, selectedIds]);

  const chooseTool = useCallback(
    (next: CanvasTool) => {
      setPlanNotice(null);
      if (next === "add") {
        setPaletteOpen((open) => !open);
        if (tool === "add") setToolState("select");
        return;
      }
      setPaletteOpen(false);
      if (next === "group" && selectedIds.length > 0) {
        groupSelection();
        return;
      }
      setToolState(next);
    },
    [groupSelection, selectedIds.length, tool],
  );

  const restore = useCallback(
    (direction: "undo" | "redo") => {
      const current = projectRef.current;
      if (!current) return;
      const history = historyRef.current;
      if (direction === "undo") {
        const previous = history.past.pop();
        if (!previous) return;
        history.future.push(current);
        const next: Project = {
          ...previous,
          updatedAt: new Date().toISOString(),
        };
        projectRef.current = next;
        setProject(next);
        setSelectedIds((ids) =>
          ids.filter((id) => next.items.some((item) => item.id === id)),
        );
        lastCoalesceRef.current = null;
        syncHistory();
        persist(next, null);
      } else {
        const nextEntry = history.future.pop();
        if (!nextEntry) return;
        history.past.push(current);
        const next: Project = {
          ...nextEntry,
          updatedAt: new Date().toISOString(),
        };
        projectRef.current = next;
        setProject(next);
        setSelectedIds((ids) =>
          ids.filter((id) => next.items.some((item) => item.id === id)),
        );
        lastCoalesceRef.current = null;
        syncHistory();
        persist(next, null);
      }
    },
    [persist, syncHistory],
  );

  const undo = useCallback(() => restore("undo"), [restore]);
  const redo = useCallback(() => restore("redo"), [restore]);

  // Keyboard shortcuts.
  useEffect(() => {
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (exportOpen) {
          setExportOpen(false);
          return;
        }
        if (paletteOpen) {
          setPaletteOpen(false);
          setToolState("select");
          return;
        }
        if (planNotice) {
          setPlanNotice(null);
          return;
        }
        if (tool !== "select") {
          setToolState("select");
          return;
        }
        setSelectedIds([]);
        return;
      }

      if (isTyping(event.target)) return;

      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (mod || event.altKey) return;
      if (view === "graph" || view === "opensource" || view === "design") return;

      const target = event.target as HTMLElement | null;
      const inCanvas =
        !target ||
        target === document.body ||
        target.closest(".mws-canvas") !== null;

      if (event.key === " ") {
        if (!inCanvas) return;
        event.preventDefault();
        if (!spaceHeldRef.current) {
          spaceHeldRef.current = true;
          setSpaceHeld(true);
        }
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        if (inCanvas && selectedIds.length > 0) {
          event.preventDefault();
          deleteSelection();
        }
        return;
      }

      if (!inCanvas) return;
      const key = event.key.toLowerCase();
      if (key === "v") chooseTool("select");
      else if (key === "h") chooseTool("pan");
      else if (key === "c") chooseTool("connect");
      else if (key === "t") chooseTool("text");
      else if (key === "n") chooseTool("note");
      else if (key === "g") chooseTool("group");
      else if (key === "m") chooseTool("comment");
      else if (key === "a") chooseTool("add");
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " ") {
        spaceHeldRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    chooseTool,
    deleteSelection,
    exportOpen,
    paletteOpen,
    planNotice,
    redo,
    selectedIds.length,
    tool,
    undo,
    view,
  ]);

  const switchView = (next: string) => {
    setView(next);
    setLensOpen(true);
    setPaletteOpen(false);
    setToolState("select");
    setPlanNotice(null);
    setSelectedIds([]);
    setInspectorOpen(false);
    setDbSelection(null);
    setDbInspectorOpen(false);
  };

  const startPlanningFromGraph = () => {
    const workspaces = projectRef.current?.workspaces ?? [];
    const target =
      workspaces.find((workspace) => workspace.type === "architecture")?.id ??
      workspaces[0]?.id ??
      "architecture";
    switchView(target);
    window.setTimeout(() => {
      document.querySelector<HTMLInputElement>(".mws-command input")?.focus();
    }, 90);
  };

  const hint = tool === "select" ? "" : toolHint(tool, addType);
  const workspaces = project?.workspaces ?? [];
  const schemaDriven = workspaces.length > 0;
  const graphActive = view === "graph";
  const explorerActive = view === "opensource";
  const designActive = view === "design";
  const handoffActive = view === "handoff";
  const activeWorkspace = workspaces.find((workspace) => workspace.id === view);
  const activeType: WorkspaceView = graphActive || explorerActive || designActive || handoffActive
    ? "architecture"
    : activeWorkspace
      ? activeWorkspace.type
      : (view as WorkspaceView);
  const infraActive = !graphActive && !explorerActive && !designActive && !handoffActive && activeType === "infrastructure";
  const docsActive = !graphActive && !explorerActive && !designActive && !handoffActive && activeType === "documentation";
  const canvasView: WorkspaceView = schemaDriven ? "architecture" : activeType;
  const hasLens =
    !graphActive &&
    !explorerActive &&
    !designActive &&
    !docsActive &&
    activeType !== "architecture" &&
    activeType !== "database";
  const schemaLensVisible =
    schemaDriven && hasLens && lensOpen && Boolean(activeWorkspace);
  const legacyLensVisible = !schemaDriven && hasLens && lensOpen;
  const lensVisible = schemaLensVisible || legacyLensVisible;
  const currentLens = schemaDriven
    ? activeWorkspace
      ? {
          id: activeWorkspace.id,
          label: activeWorkspace.name,
          icon: WORKSPACE_TYPE_META[activeWorkspace.type].icon,
        }
      : undefined
    : VIEW_ITEMS.find((entry) => entry.id === view);
  const tabItems = schemaDriven
    ? workspaces.map((workspace) => ({
        id: workspace.id,
        label: workspace.name,
        icon: WORKSPACE_TYPE_META[workspace.type].icon,
      }))
    : VIEW_ITEMS;
  const hasSelection = selectedIds.length > 0;

  if (loading) {
    return (
      <div className="mws-loading" role="status" aria-live="polite">
        <div className="mws-loading-brand">
          <PixelMark />
          <span>mind</span>
        </div>
        <div className="mws-loading-sheet" aria-hidden="true" />
        <span className="mono-label">OPENING WORKSPACE</span>
      </div>
    );
  }

  if (!project || loadError) {
    return (
      <div className="mws-missing">
        <div className="brand">
          <PixelMark />
          <span className="brand-word">mind</span>
        </div>
        <span className="mono-label">
          {loadError === "storage" ? "STORAGE BLOCKED" : "PROJECT NOT FOUND"}
        </span>
        <h1>
          {loadError === "storage"
            ? "Could not open this workspace."
            : "This project is not here."}
        </h1>
        <p>
          {loadError === "storage"
            ? "This browser blocked local storage. Allow site storage, then try again."
            : "It may have been deleted from this browser."}
        </p>
        <Link href="/app" className="button button-light">
          Back to command center
          <Icon name="arrow-right" size={16} />
        </Link>
      </div>
    );
  }

  const schema = project.schema ?? deriveSchema(project.plan);
  const dbActive = activeType === "database";
  const panelOpen = dbActive
    ? dbInspectorOpen && Boolean(dbSelection)
    : inspectorOpen;

  const exportPayload = () =>
    JSON.stringify(
      {
        format: "mind.project.v1",
        exportedAt: new Date().toISOString(),
        project,
      },
      null,
      2,
    );

  const downloadJson = () => {
    try {
      const blob = new Blob([exportPayload()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${slugForFile(project.name)}-mind-blueprint.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExportOpen(false);
      setToast("Blueprint downloaded.");
    } catch {
      setToast("Could not export the blueprint.");
    }
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportPayload());
      setExportOpen(false);
      setToast("Blueprint JSON copied.");
    } catch {
      setToast("Clipboard is blocked. Use Download JSON.");
    }
  };

  const saveSettings = (patch: {
    name: string;
    description: string;
    status: ProjectStatus;
  }) => {
    apply(
      (previous) => ({
        ...previous,
        name: patch.name,
        description: patch.description || "No description.",
        status: patch.status,
      }),
      { activity: "planning" },
    );
    setSettingsOpen(false);
    setToast("Project settings saved.");
    document.title = `${patch.name} — Mind`;
  };

  const activeContextLabel = explorerActive && oseContext?.analysis
    ? `Open Source · ${oseContext.analysis.repository.fullName}${oseContext.selectedNode ? ` · ${oseContext.selectedNode.name}` : ""}`
    : graphActive
      ? "Context Graph"
      : dbActive
        ? "Database Schema"
        : designActive
          ? "Design Importer"
          : "Workspace";

  const runSharedAssistant = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || planBusy || !project) return;
    setPlanBusy(true);
    setPlanNotice(null);
    setChatOpen(true);
    const userMsgId = makeId("msg");
    const historyPayload = chatMessages.slice(-8).map((m) => ({
      role: m.role,
      content: m.text,
    }));
    setChatMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", text: prompt, contextLabel: activeContextLabel },
    ]);

    try {
      if (explorerActive && oseContext?.analysis) {
        const res = await openSourceService.ask(
          oseContext.analysis.id,
          prompt,
          projectProfileFromProject(project),
          oseContext.selectedNode?.id ?? null,
          {
            userId,
            projectId: project.id,
            analysis: oseContext.analysis,
            history: historyPayload,
          },
        );
        setChatMessages((prev) => [
          ...prev,
          {
            id: makeId("msg"),
            role: "assistant",
            text: res.answer,
            contextLabel: activeContextLabel,
          },
        ]);
        setPlanPrompt("");
        return;
      }

      if (
        infraActive ||
        /\b(harness|add redis|introduce docker|add load balancer)\b/i.test(prompt)
      ) {
        const run = await harnessService.startRun(userId, project.id, prompt, activeType);
        if (run.status === "waiting_for_approval" && run.pending_approval) {
          setChatMessages((prev) => [
            ...prev,
            {
              id: makeId("msg"),
              role: "assistant",
              text: `${run.summary} (${run.pending_approval?.tool}: ${run.pending_approval?.reason})`,
              contextLabel: activeContextLabel,
              pendingRunId: run.id,
            },
          ]);
        } else {
          setChatMessages((prev) => [
            ...prev,
            {
              id: makeId("msg"),
              role: "assistant",
              text: run.summary,
              contextLabel: activeContextLabel,
            },
          ]);
        }
        setPlanPrompt("");
        return;
      }

      if (/\b(defect|risk|ml model|dataset|datasets|semantic search|code search)\b/i.test(prompt)) {
        const [st, models, datasets, codeRes] = await Promise.all([
          intelligenceService.getStatus(userId, project.id),
          intelligenceService.listModels(userId, project.id),
          intelligenceService.listDatasets(userId, project.id),
          intelligenceService.searchCode(userId, project.id, prompt).catch(() => ({ results: [] })),
        ]);
        const modelLine =
          models.length > 0
            ? `Trained ML models: ${models.map((m) => `${m.name} v${m.version} (F1=${String(m.metrics?.f1 ?? "n/a")})`).join(", ")}.`
            : "Predictive defect risk model is not yet trained (no fabricated scores returned).";
        const codeLine =
          codeRes.results.length > 0
            ? ` Top code matches: ${codeRes.results.slice(0, 3).map((r) => `${r.file_path}:${r.start_line}`).join(", ")}.`
            : "";
        const answer = `[Observation / ML Status] Indexed files: ${st.indexed_file_count} (${st.chunk_count} chunks). Registered datasets: ${datasets.length}. ${modelLine}${codeLine}`;
        setChatMessages((prev) => [
          ...prev,
          { id: makeId("msg"), role: "assistant", text: answer, contextLabel: activeContextLabel },
        ]);
        setPlanPrompt("");
        return;
      }

      const isDesignOrSynth =
        /\b(design|landing|scroll|redesign|typography|polar\.sh|screenshot|reference|ui|login page)\b/i.test(
          prompt,
        ) && !/^(what|how|why|which|where|explain|list|show)\b|\?$/i.test(prompt);

      if (isDesignOrSynth && userId) {
        try {
          const synth = await designService.synthesize(userId, project.id, prompt, false);
          const refsLine =
            synth.references_used.length > 0
              ? ` References used: ${synth.references_used.join(", ")}.`
              : "";
          const changesLine =
            synth.proposed_changes.length > 0
              ? ` Proposed graph additions: ${synth.proposed_changes.join(", ")}.`
              : "";
          const impactLine =
            synth.affected_nodes.length > 0
              ? ` Affected nodes: ${synth.affected_nodes.join(", ")}.`
              : "";
          setChatMessages((prev) => [
            ...prev,
            {
              id: makeId("msg"),
              role: "assistant",
              text: `[Design Synthesis rev ${synth.design_revision}]${refsLine}${changesLine}${impactLine} Proposal ${synth.proposal_id} created (pending approval).`,
              contextLabel: activeContextLabel,
            },
          ]);
        } catch {
          // Fall through to standard planning proposal if backend synthesis fails.
        }
      }

      const isQuestion =
        graphActive ||
        dbActive ||
        /^(what|how|why|which|where|explain|analyze|analyse|list|show|summarize)\b|\?$/i.test(
          prompt,
        );

      if (isQuestion) {
        const pcg = buildProjectContextGraph(project);
        const res = await graphService.query(prompt, pcg, {
          userId,
          projectId: project.id,
          history: historyPayload,
        });
        setChatMessages((prev) => [
          ...prev,
          {
            id: makeId("msg"),
            role: "assistant",
            text: res.answer,
            contextLabel: activeContextLabel,
          },
        ]);
        setPlanPrompt("");
        return;
      }

      const proposal = proposalFromProject(project);
      if (!proposal) {
        const msg =
          "Natural-language architecture edits require a planned workspace, or ask a question about your graph, schema, or open-source repo.";
        setChatMessages((prev) => [
          ...prev,
          { id: makeId("msg"), role: "assistant", text: msg, contextLabel: activeContextLabel },
        ]);
        setPlanNotice({ tone: "info", text: msg });
        return;
      }
      const result = await planningService.refinePlan(proposal, prompt);
      const existingNodeKeys = new Set(project.items.map((item) => item.id));
      const newNodes = result.proposal.architecture.nodes.filter(
        (n) => !existingNodeKeys.has(n.id),
      );
      const existingTechNames = new Set(
        (project.planning?.technologies ?? []).map((t) => t.name.toLowerCase()),
      );
      const newTechs = result.proposal.technologies.filter(
        (t) => !existingTechNames.has(t.name.toLowerCase()),
      );
      const affectedIds = new Set<string>();
      for (const edge of result.proposal.architecture.edges) {
        if (newNodes.some((n) => n.id === edge.from || n.id === edge.to)) {
          affectedIds.add(edge.from);
          affectedIds.add(edge.to);
        }
      }
      const added = result.proposal.workspaces.find(
        (workspace) =>
          !(project.workspaces ?? []).some((existing) => existing.id === workspace.id),
      );
      const impactParts = [
        result.note,
        newNodes.length > 0 ? `New nodes: ${newNodes.map((n) => n.name).join(", ")}.` : null,
        newTechs.length > 0 ? `Tech stack additions: ${newTechs.map((t) => t.name).join(", ")}.` : null,
        affectedIds.size > 0 ? `Affected graph connections: ${affectedIds.size} nodes.` : null,
        added ? `New workspace module: ${added.name}.` : null,
      ].filter(Boolean);
      setPlanPrompt("");
      setChatMessages((prev) => [
        ...prev,
        {
          id: makeId("msg"),
          role: "assistant",
          text: `${impactParts.join(" ")} Approve to update the project graph and MCP context.`,
          contextLabel: activeContextLabel,
          pendingProposal: {
            proposal: result.proposal,
            note: result.note,
            addedWorkspaceId: added?.id,
          },
        },
      ]);
      setPlanNotice({ tone: "info", text: "Review and approve the proposed architecture change in chat." });
    } catch (cause) {
      const errText =
        cause instanceof PlanningServiceError || cause instanceof Error
          ? cause.message
          : "Mind assistant is not available right now.";
      setChatMessages((prev) => [
        ...prev,
        { id: makeId("msg"), role: "assistant", text: `Error: ${errText}`, contextLabel: activeContextLabel },
      ]);
      setPlanNotice({ tone: "error", text: errText });
    } finally {
      setPlanBusy(false);
    }
  };

  const askMind = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runSharedAssistant(planPrompt);
  };

  const closeHint = () => {
    setToolState("select");
    setPaletteOpen(false);
    setPlanNotice(null);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="mws-shell">
        <header className="mws-topbar">
          <div className="mws-topbar-left">
            <Link href="/app" className="brand mws-brand" aria-label="Mind command center">
              <PixelMark />
              <span className="brand-word">mind</span>
            </Link>
            <span className="mws-topbar-sep" aria-hidden="true">/</span>
            <nav className="mws-crumb" aria-label="Breadcrumb">
              <Link href="/app">Workspace</Link>
              <Icon name="chevron-right" size={12} />
              <span className="mws-project-name" title={project.name}>
                {project.name}
              </span>
            </nav>
            <span
              className={cx("mws-save-state", saveError && "is-error")}
              data-tip={
                saveError
                  ? "Local storage is blocked."
                  : "Saved in this browser."
              }
              data-tip-pos="bottom"
            >
              <span className="status-square" aria-hidden="true" />
              {saveError ? "Not saved" : "Saved"}
            </span>
          </div>

          <div className="mws-topbar-right">
            <div className="mws-top-group">
              <button
                type="button"
                className="icon-button mws-top-btn"
                onClick={undo}
                disabled={historyState.undo === 0}
                aria-label="Undo"
                data-tip="Undo (Ctrl+Z)"
                data-tip-pos="bottom"
              >
                <Icon name="undo" size={16} />
              </button>
              <button
                type="button"
                className="icon-button mws-top-btn"
                onClick={redo}
                disabled={historyState.redo === 0}
                aria-label="Redo"
                data-tip="Redo (Shift+Ctrl+Z)"
                data-tip-pos="bottom"
              >
                <Icon name="redo" size={16} />
              </button>
            </div>
            <span className="mws-top-sep" aria-hidden="true" />
            <button
              type="button"
              className="mws-top-action"
              onClick={() => setShareOpen(true)}
              aria-label="Share project"
              data-tip="Share project"
              data-tip-pos="bottom"
            >
              <Icon name="share" size={15} />
              <span>Share</span>
            </button>
            <div className="mws-export-wrap" ref={exportRef}>
              <button
                type="button"
                className="mws-top-action"
                onClick={() => setExportOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={exportOpen}
                aria-label="Export options"
              >
                <Icon name="download" size={15} />
                <span>Export</span>
              </button>
              <AnimatePresence>
                {exportOpen && (
                  <motion.div
                    className="mws-export-pop"
                    role="menu"
                    aria-label="Export options"
                    initial={reduce ? false : { opacity: 0, y: -5, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduce ? undefined : { opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: EASE_OUT }}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={downloadJson}
                    >
                      <Icon name="download" size={15} />
                      Download JSON
                    </button>
                    <button type="button" role="menuitem" onClick={copyJson}>
                      <Icon name="copy" size={15} />
                      Copy JSON
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            <button
              type="button"
              className="icon-button mws-top-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="Project settings"
              data-tip="Project settings"
              data-tip-pos="bottom"
            >
              <Icon name="settings" size={16} />
            </button>
            <ProfileMenu className="mws-profile" />
          </div>
        </header>

        <div className="mws-body">
          <nav className="mws-rail" aria-label="Project views">
            <button
              type="button"
              className={cx("mws-rail-btn", graphActive && "is-active")}
              onClick={() => switchView("graph")}
              aria-label="Context Graph"
              aria-pressed={graphActive}
              data-mws-view="graph"
              data-tip="Context Graph"
              data-tip-pos="right"
            >
              <Icon name="relation" size={17} />
            </button>
            <button
              type="button"
              className={cx("mws-rail-btn", explorerActive && "is-active")}
              onClick={() => switchView("opensource")}
              aria-label="Open Source Explorer"
              aria-pressed={explorerActive}
              data-mws-view="opensource"
              data-tip="Open Source Explorer"
              data-tip-pos="right"
            >
              <Icon name="source" size={17} />
            </button>
            <button
              type="button"
              className={cx("mws-rail-btn", designActive && "is-active")}
              onClick={() => switchView("design")}
              aria-label="Design Importer"
              aria-pressed={designActive}
              data-mws-view="design"
              data-tip="Design Importer"
              data-tip-pos="right"
            >
              <Icon name="design" size={17} />
            </button>
            <button
              type="button"
              className={cx("mws-rail-btn", handoffActive && "is-active")}
              onClick={() => switchView("handoff")}
              aria-label="Agent Handoff"
              aria-pressed={handoffActive}
              data-mws-view="handoff"
              data-tip="Agent Handoff (MCP)"
              data-tip-pos="right"
            >
              <Icon name="plug" size={17} />
            </button>
            <span className="mws-rail-rule" aria-hidden="true" />
            {tabItems.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={cx("mws-rail-btn", view === entry.id && "is-active")}
                onClick={() => switchView(entry.id)}
                aria-label={entry.label}
                aria-pressed={view === entry.id}
                data-mws-view={entry.id}
                data-tip={entry.label}
                data-tip-pos="right"
              >
                <Icon name={entry.icon} size={17} />
              </button>
            ))}
            <span className="mws-rail-spacer" aria-hidden="true" />
            <button
              type="button"
              className="mws-rail-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="Project settings"
              data-mws-view="settings"
              data-tip="Project settings"
              data-tip-pos="right"
            >
              <Icon name="settings" size={17} />
            </button>
          </nav>

          <div className="mws-stage">
            {handoffActive ? (
              <AgentHandoffView project={project} onToast={setToast} />
            ) : docsActive ? (
              <DocumentationWorkspace
                key={project.id}
                project={project}
                onOpenView={switchView}
                onToast={setToast}
                onProjectReload={async () => {
                  if (!user) return;
                  const fresh = await projectService.getProject(user.id, project.id);
                  if (fresh) setProject(fresh);
                }}
              />
            ) : infraActive ? (
              <InfrastructureWorkspace key={`${project.id}-${infraKey}`} project={project} onToast={setToast} />
            ) : designActive ? (
              <DesignImporterWorkspace
                key={project.id}
                project={project}
                onApplyDesignIntegration={applyDesignIntegration}
                onRevertDesignIntegration={revertDesignIntegration}
                onSaveFlows={saveUiFlows}
                onOpenView={switchView}
                onToast={setToast}
              />
            ) : explorerActive ? (
              <OpenSourceExplorer
                project={project}
                onApplyIntegration={applyOpenSourceIntegration}
                onRevertIntegration={revertOpenSourceIntegration}
                onOpenView={switchView}
                onToast={setToast}
                onContextChange={setOseContext}
                onAskSharedAssistant={(q) => void runSharedAssistant(q)}
              />
            ) : graphActive ? (
              <GraphErrorBoundary
                key={graphKey}
                onRetry={() => setGraphKey((value) => value + 1)}
              >
                <SelectionProvider projectId={project.id}>
                  <ProjectContextGraph
                    project={project}
                    onOpenView={switchView}
                    onApplyProposal={applyGraphProposal}
                    onStartPlanning={startPlanningFromGraph}
                    onToast={setToast}
                    onProjectReload={async () => {
                      if (!user) return;
                      const fresh = await projectService.getProject(user.id, project.id);
                      if (fresh) setProject(fresh);
                    }}
                  />
                </SelectionProvider>
              </GraphErrorBoundary>
            ) : (
        <div
          className={cx(
            "mws-canvas-area",
            dbActive && "is-database",
            hasSelection && "has-selection",
            panelOpen && "inspector-open",
            lensVisible && "has-lens",
          )}
        >
          {dbActive ? (
            <DatabaseEditor
              schema={schema}
              projectName={project.name}
              viewport={dbViewport}
              needsFit={needsDbFit}
              selection={dbSelection}
              canUndo={historyState.undo > 0}
              canRedo={historyState.redo > 0}
              onViewportChange={handleDbViewportChange}
              onFitComplete={() => setNeedsDbFit(false)}
              onSelect={handleDbSelect}
              onChange={updateSchema}
              onUndo={undo}
              onRedo={redo}
              onToast={setToast}
            />
          ) : (
            <WorkspaceCanvas
              projectId={project.id}
              items={project.items}
              edges={project.edges}
              view={canvasView}
              tool={tool}
              addType={addType}
              selectedIds={selectedIds}
              viewport={viewport}
              spaceHeld={spaceHeld}
              needsFit={needsFit}
              onViewportChange={handleViewportChange}
              onFitComplete={() => setNeedsFit(false)}
              onSelect={handleSelect}
              onToolChange={setToolState}
              onAddItem={addItemAt}
              onAddEdge={addEdge}
              onMoveItems={moveItems}
              onRequestAddNode={() => {
                setPaletteOpen(true);
                setToolState("select");
              }}
            />
          )}

          {!dbActive && (
            <>
          <div className="mws-toolbar" role="toolbar" aria-label="Canvas tools" aria-orientation="vertical">
            {TOOLBAR_ITEMS.map((entry) => {
              const active =
                entry.tool === "add"
                  ? paletteOpen || tool === "add"
                  : tool === entry.tool;
              return (
                <button
                  key={entry.tool}
                  type="button"
                  className={cx("mws-tool", active && "is-active")}
                  onClick={() => chooseTool(entry.tool)}
                  aria-label={entry.label}
                  aria-pressed={active}
                  data-mws-tool={entry.tool}
                  data-tip={`${entry.label}${entry.shortcut ? ` (${entry.shortcut})` : ""}`}
                  data-tip-pos="right"
                >
                  <Icon name={entry.icon} size={17} />
                </button>
              );
            })}
          </div>

          <AnimatePresence>
            {paletteOpen && (
              <motion.div
                className="mws-palette"
                role="menu"
                aria-label="Add component"
                initial={reduce ? false : { opacity: 0, x: -8, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reduce ? undefined : { opacity: 0, x: -6, scale: 0.98 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
              >
                <div className="mws-palette-head">
                  <span className="mono-label">ADD COMPONENT</span>
                  <button
                    type="button"
                    className="mws-palette-close"
                    onClick={() => {
                      setPaletteOpen(false);
                      setToolState("select");
                    }}
                    aria-label="Close component menu"
                  >
                    <Icon name="close" size={13} />
                  </button>
                </div>
                <div className="mws-palette-grid">
                  {NODE_TYPES.map((meta) => (
                    <button
                      key={meta.type}
                      type="button"
                      role="menuitem"
                      className={cx(
                        "mws-palette-item",
                        addType === meta.type && "is-active",
                      )}
                      onClick={() => {
                        setAddType(meta.type);
                        setToolState("add");
                        setPaletteOpen(false);
                        setPlanNotice(null);
                      }}
                      data-add-type={meta.type}
                    >
                      <Icon name={meta.icon} size={15} />
                      <span>
                        <strong>{meta.label}</strong>
                        <small>{meta.short}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {hint && (
            <div className="mws-hint" role="status">
              <span>{hint}</span>
              <button type="button" onClick={closeHint}>
                Cancel
              </button>
            </div>
          )}
            </>
          )}

          <AnimatePresence>
            {schemaLensVisible && activeWorkspace && (
              <SchemaWorkspaceLens
                key={activeWorkspace.id}
                definition={activeWorkspace}
                project={project}
                onClose={() => setLensOpen(false)}
                onUpdateSection={(sectionId, body) =>
                  updateWorkspaceSection(activeWorkspace.id, sectionId, body)
                }
              />
            )}
            {legacyLensVisible && (
              <WorkspaceLens
                key={view}
                view={activeType as LensView}
                project={project}
                onClose={() => setLensOpen(false)}
                onUpdateDoc={updateDoc}
              />
            )}
          </AnimatePresence>

          {hasLens && !lensOpen && (
            <button
              type="button"
              className="mws-lens-reopen"
              onClick={() => setLensOpen(true)}
            >
              <Icon name={currentLens?.icon ?? "layers"} size={14} />
              {schemaDriven
                ? `${activeWorkspace?.name ?? "Workspace"} details`
                : `${VIEW_LABELS[activeType]} details`}
            </button>
          )}

          <AnimatePresence>
            {!dbActive && inspectorOpen && (
              <WorkspaceInspector
                key="inspector"
                project={project}
                selectedIds={selectedIds}
                onCollapse={() => setInspectorOpen(false)}
                onSelect={handleSelect}
                onUpdateItem={updateItem}
                onDeleteSelection={deleteSelection}
                onGroupSelection={groupSelection}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {dbActive && dbInspectorOpen && dbSelection && (
              <DatabaseInspector
                key="db-inspector"
                schema={schema}
                selection={dbSelection}
                onCollapse={() => setDbInspectorOpen(false)}
                onChange={updateSchema}
                onSelect={handleDbSelect}
              />
            )}
          </AnimatePresence>

          {((!dbActive && !inspectorOpen) ||
            (dbActive && dbSelection && !dbInspectorOpen)) && (
            <button
              type="button"
              className="mws-inspect-open"
              onClick={() => {
                if (dbActive) setDbInspectorOpen(true);
                else setInspectorOpen(true);
              }}
              aria-label="Open inspector"
              data-tip="Open inspector"
              data-tip-pos="left"
            >
              <Icon name="panel" size={16} />
              <span>Inspect</span>
            </button>
          )}

        </div>
            )}

          <div className="mws-command-wrap">
            {chatOpen && chatMessages.length > 0 && (
              <div
                style={{
                  maxHeight: 240,
                  overflowY: "auto",
                  background: "rgba(12, 14, 18, 0.96)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  borderRadius: 10,
                  padding: "10px 12px",
                  marginBottom: 8,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
                role="log"
                aria-label="Shared assistant conversation"
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="mono-label" style={{ fontSize: 10 }}>
                    MIND ASSISTANT · {activeContextLabel.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setChatOpen(false)}
                    aria-label="Collapse assistant history"
                    style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
                {chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    style={{
                      fontSize: 12.5,
                      lineHeight: 1.45,
                      opacity: msg.role === "user" ? 0.78 : 0.96,
                      borderLeft: msg.role === "assistant" ? "2px solid rgba(125,211,252,0.5)" : "none",
                      paddingLeft: msg.role === "assistant" ? 8 : 0,
                    }}
                  >
                    <strong style={{ fontSize: 11, textTransform: "uppercase", marginRight: 6 }}>
                      {msg.role === "user" ? "You" : "Mind"}:
                    </strong>
                    <span>{msg.text}</span>
                    {msg.pendingProposal && (
                      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        <button
                          type="button"
                          className="mws-insp-add"
                          onClick={() => {
                            const pending = msg.pendingProposal!;
                            apply(
                              (previous) => applyRefinedProposal(previous, pending.proposal, pending.note),
                              { activity: "planning" },
                            );
                            if (pending.addedWorkspaceId) {
                              switchView(pending.addedWorkspaceId);
                            }
                            setChatMessages((prev) =>
                              prev
                                .map((m) =>
                                  m.id === msg.id ? { ...m, pendingProposal: undefined } : m,
                                )
                                .concat({
                                  id: makeId("msg"),
                                  role: "assistant",
                                  text: `Approved and persisted: ${pending.note}`,
                                  contextLabel: activeContextLabel,
                                }),
                            );
                            setPlanNotice({ tone: "info", text: pending.note });
                          }}
                        >
                          Approve & Apply
                        </button>
                        <button
                          type="button"
                          className="mws-text-action"
                          onClick={() => {
                            setChatMessages((prev) =>
                              prev
                                .map((m) =>
                                  m.id === msg.id ? { ...m, pendingProposal: undefined } : m,
                                )
                                .concat({
                                  id: makeId("msg"),
                                  role: "assistant",
                                  text: "Proposal rejected. Project graph was not modified.",
                                  contextLabel: activeContextLabel,
                                }),
                            );
                          }}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                    {msg.pendingRunId && (
                      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                        <button
                          type="button"
                          className="mws-insp-add"
                          onClick={async () => {
                            if (!project) return;
                            try {
                              const done = await harnessService.approveRun(
                                userId,
                                project.id,
                                msg.pendingRunId!,
                              );
                              setInfraKey((k) => k + 1);
                              setChatMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id ? { ...m, pendingRunId: undefined } : m,
                                ).concat({
                                  id: makeId("msg"),
                                  role: "assistant",
                                  text: done.summary,
                                  contextLabel: activeContextLabel,
                                }),
                              );
                            } catch (e) {
                              setPlanNotice({
                                tone: "error",
                                text: e instanceof Error ? e.message : "Approval failed.",
                              });
                            }
                          }}
                        >
                          Approve & Execute
                        </button>
                        <button
                          type="button"
                          className="mws-text-action"
                          onClick={async () => {
                            if (!project) return;
                            await harnessService.cancelRun(userId, project.id, msg.pendingRunId!);
                            setChatMessages((prev) =>
                              prev.map((m) =>
                                m.id === msg.id ? { ...m, pendingRunId: undefined } : m,
                              ),
                            );
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            {graphActive && !planBusy && (
              <div className="mws-planner-suggest" role="group" aria-label="Planner suggestions">
                {PLANNER_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void runSharedAssistant(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
            {planNotice && (
              <div
                className={cx(
                  "mws-plan-notice",
                  planNotice.tone === "error" && "is-error",
                )}
                role="status"
              >
                <Icon name="alert" size={13} />
                <span>{planNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setPlanNotice(null)}
                  aria-label="Dismiss notice"
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            )}
            <form className="mws-command" onSubmit={askMind} noValidate>
              <Icon name="spark" size={16} className="mws-command-spark" />
              <input
                type="text"
                value={planPrompt}
                onChange={(event) => {
                  setPlanPrompt(event.target.value);
                  if (planNotice) setPlanNotice(null);
                }}
                placeholder={`Ask Mind (${activeContextLabel})…`}
                aria-label="Ask Mind assistant"
                disabled={planBusy}
              />
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  className="mws-command-send"
                  onClick={() => setChatOpen((v) => !v)}
                  aria-label="Toggle assistant conversation"
                  data-tip={chatOpen ? "Hide history" : "Show history"}
                  data-tip-pos="top"
                >
                  <Icon name="panel" size={14} />
                </button>
              )}
              <button
                type="submit"
                className="mws-command-send"
                aria-label="Send assistant request"
                disabled={planBusy || !planPrompt.trim()}
                data-tip="Send request"
                data-tip-pos="top"
              >
                {planBusy ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <Icon name="send" size={15} />
                )}
              </button>
            </form>
          </div>
          </div>
        </div>

        <ShareDialog
          open={shareOpen}
          projectName={project.name}
          onClose={() => setShareOpen(false)}
        />
        <WorkspaceSettingsDialog
          open={settingsOpen}
          project={project}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
          onRequestDelete={() => {
            setSettingsOpen(false);
            setDeleteOpen(true);
          }}
        />
        <DeleteProjectDialog
          project={deleteOpen ? project : null}
          userId={userId}
          onClose={() => setDeleteOpen(false)}
          onDeleted={(deleted) => {
            setDeleteOpen(false);
            setToast(`${deleted.name} deleted.`);
            router.push("/app");
          }}
        />

        <AnimatePresence>
          {toast && (
            <motion.div
              className="app-toast mws-toast"
              role="status"
              initial={reduce ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: 8 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
            >
              <Icon name="check" size={14} />
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

// Unused type import guard for generated declarations.
export type { WorkspaceView };
