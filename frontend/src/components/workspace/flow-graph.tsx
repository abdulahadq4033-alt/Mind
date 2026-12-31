"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { Icon } from "@/components/icon";

const FlowGraph3DView = dynamic(
  () => import("@/components/workspace/flow-graph-3d").then((mod) => mod.FlowGraph3DView),
  { ssr: false },
);
import { cx } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import {
  FLOW_EDGE_LABELS,
  FLOW_NODE_META,
  FLOW_PROVENANCE_LABEL,
  FLOW_VERIFICATION_LABEL,
  analyzeFlow,
  emptyFlowGraph,
  evaluateCondition,
  flowMetrics,
  transitionsFrom,
  type FlowEdge,
  type FlowFinding,
  type FlowGroup,
  type FlowNode,
  type FlowNodeCategory,
  type FlowProvenance,
  type FlowTransitionType,
  type FlowVerification,
  type UiFlowGraph,
} from "@/lib/design/flows";
import type { DesignSummary } from "@/lib/design/types";
import type { CanvasNode, Project } from "@/lib/types";
import { makeId } from "@/lib/seed";

const NODE_W = 196;
const NODE_H = 66;
const CATEGORIES = Object.keys(FLOW_NODE_META) as FlowNodeCategory[];
const EDGE_TYPES = Object.keys(FLOW_EDGE_LABELS) as FlowTransitionType[];
const PROVENANCES: FlowProvenance[] = ["discovered", "imported", "inferred", "manual"];
const VERIFICATIONS: FlowVerification[] = ["verified", "proposed", "unverified"];

type Props = {
  project: Project;
  designs: DesignSummary[];
  onSaveFlows: (graphs: UiFlowGraph[], note: string) => Promise<{ ok: boolean; note: string }>;
  onRevertDesignIntegration: (integrationId: string) => Promise<{ ok: boolean; note: string }>;
  onOpenView: (view: string) => void;
  onToast: (message: string) => void;
};

type Selection = { kind: "node"; id: string } | { kind: "edge"; id: string } | null;
type Transform = { x: number; y: number; k: number };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function flowSignature(flows: UiFlowGraph[]): string {
  return JSON.stringify(flows);
}

export function FlowGraphWorkspace({ project, designs, onSaveFlows, onRevertDesignIntegration, onOpenView, onToast }: Props) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [flows, setFlows] = useState<UiFlowGraph[]>(() => (project.uiFlows ?? []).filter((flow) => flow.projectId === project.id));
  const [activeId, setActiveId] = useState<string>(() => (project.uiFlows ?? [])[0]?.id ?? "");
  const [selection, setSelection] = useState<Selection>(null);
  const [multi, setMulti] = useState<string[]>([]);
  const [sideTab, setSideTab] = useState<"analysis" | "simulate" | "guide">("analysis");
  const [mode, setMode] = useState<"select" | "connect">("select");
  const [viewDim, setViewDim] = useState<"3d" | "2d">("3d");
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [hiddenCategories, setHiddenCategories] = useState<Set<FlowNodeCategory>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [transform, setTransform] = useState<Transform>({ x: 0, y: 0, k: 1 });
  const [size, setSize] = useState({ w: 900, h: 560 });
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");
  const [extractBusy, setExtractBusy] = useState(false);
  const [designFlowId, setDesignFlowId] = useState("");
  const [sim, setSim] = useState<{ started: boolean; currentId: string | null; trail: string[]; authenticated: boolean; fail: boolean }>({ started: false, currentId: null, trail: [], authenticated: true, fail: false });
  const [reviewNote, setReviewNote] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);

  const graphRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ nodeId: string; startClientX: number; startClientY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const panRef = useRef<{ startClientX: number; startClientY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const historyRef = useRef<{ past: UiFlowGraph[][]; future: UiFlowGraph[][] }>({ past: [], future: [] });
  const [historyTick, setHistoryTick] = useState(0);
  const lastSavedRef = useRef(flowSignature(project.uiFlows ?? []));
  const skipSaveRef = useRef(true);
  const projectIdRef = useRef(project.id);
  const saveTimerRef = useRef<number | null>(null);
  const flowsRef = useRef(flows);
  flowsRef.current = flows;

  const active = flows.find((flow) => flow.id === activeId) ?? flows[0] ?? null;
  const metric = useMemo(() => (active ? flowMetrics(active) : null), [active]);
  const findings: FlowFinding[] = useMemo(() => (active ? analyzeFlow(active) : []), [active]);
  const nodeById = useMemo(() => new Map((active?.nodes ?? []).map((node) => [node.id, node])), [active]);
  const edgeById = useMemo(() => new Map((active?.edges ?? []).map((edge) => [edge.id, edge])), [active]);

  /* Reset when the project changes (isolation). */
  useEffect(() => {
    if (projectIdRef.current !== project.id) {
      projectIdRef.current = project.id;
      const next = (project.uiFlows ?? []).filter((flow) => flow.projectId === project.id);
      skipSaveRef.current = true;
      lastSavedRef.current = flowSignature(project.uiFlows ?? []);
      setFlows(next);
      setActiveId(next[0]?.id ?? "");
      setSelection(null);
      setMulti([]);
      setSim({ started: false, currentId: null, trail: [], authenticated: true, fail: false });
      setHiddenCategories(new Set());
      historyRef.current = { past: [], future: [] };
      setHistoryTick((value) => value + 1);
      setTransform({ x: 0, y: 0, k: 1 });
      setSaveState("idle");
      setReviewNote("");
    }
  }, [project.id, project.uiFlows]);

  /* Measure the canvas. */
  useEffect(() => {
    const element = graphRef.current;
    if (!element) return;
    const measure = () => setSize({ w: Math.max(320, element.clientWidth), h: Math.max(320, element.clientHeight) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /* Autosave through the project record (persists between sessions). */
  useEffect(() => {
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      return;
    }
    const signature = flowSignature(flows);
    if (signature === lastSavedRef.current) return;
    setSaveState("saving");
    setSaveError("");
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void onSaveFlows(flows, "Updated UI/UX user flow graph.").then((result) => {
        if (result.ok) {
          lastSavedRef.current = signature;
          setSaveState("saved");
        } else {
          setSaveState("error");
          setSaveError(result.note || "The flow graph could not be saved.");
        }
      }).catch((cause) => {
        setSaveState("error");
        setSaveError(cause instanceof Error ? cause.message : "The flow graph could not be saved.");
      });
    }, 650);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [flows, onSaveFlows]);

  /* Keep the active selection valid. */
  useEffect(() => {
    if (!active) {
      if (selection) setSelection(null);
      return;
    }
    if (selection?.kind === "node" && !active.nodes.some((node) => node.id === selection.id)) setSelection(null);
    if (selection?.kind === "edge" && !active.edges.some((edge) => edge.id === selection.id)) setSelection(null);
    if (selection?.kind === "node" && sim.started && sim.currentId && active.nodes.some((node) => node.id === sim.currentId)) {
      /* keep simulation state */
    }
    if (sim.started && sim.currentId && !active.nodes.some((node) => node.id === sim.currentId)) {
      setSim((current) => ({ ...current, started: false, currentId: null, trail: [] }));
    }
  }, [active, selection, sim.currentId, sim.started]);

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;
  void historyTick;

  const commit = useCallback((updater: (current: UiFlowGraph[]) => UiFlowGraph[], options: { history?: boolean } = {}) => {
    const before = flowsRef.current;
    const next = updater(before);
    if (next === before) return;
    if (options.history !== false) {
      historyRef.current.past.push(before);
      if (historyRef.current.past.length > 50) historyRef.current.past.shift();
      historyRef.current.future = [];
      setHistoryTick((value) => value + 1);
    }
    setFlows(next);
  }, []);

  const updateActive = useCallback((updater: (flow: UiFlowGraph) => UiFlowGraph, options: { history?: boolean } = {}) => {
    const target = activeId || flowsRef.current[0]?.id;
    if (!target) return;
    commit((current) => current.map((flow) => (flow.id === target ? { ...updater(flow), updatedAt: new Date().toISOString() } : flow)), options);
  }, [activeId, commit]);

  const undo = () => {
    const previous = historyRef.current.past.pop();
    if (!previous) return;
    historyRef.current.future.push(flowsRef.current);
    setFlows(previous);
    setHistoryTick((value) => value + 1);
  };
  const redo = () => {
    const next = historyRef.current.future.pop();
    if (!next) return;
    historyRef.current.past.push(flowsRef.current);
    setFlows(next);
    setHistoryTick((value) => value + 1);
  };

  const createFlow = (name = "Untitled flow") => {
    const graph = emptyFlowGraph(project.id, name);
    graph.notes = ["Manual flow graph. Add pages and UI states, connect them with labelled transitions, then analyse and simulate the journey."];
    commit((current) => [...current, graph]);
    setActiveId(graph.id);
    setSelection(null);
    setSim({ started: false, currentId: null, trail: [], authenticated: true, fail: false });
    setTransform({ x: 0, y: 0, k: 1 });
    return graph;
  };

  const removeFlow = (id: string) => {
    if (!window.confirm("Delete this saved flow? This cannot be undone.")) return;
    commit((current) => current.filter((flow) => flow.id !== id));
    const remaining = flowsRef.current.filter((flow) => flow.id !== id);
    setActiveId(remaining[0]?.id ?? "");
    setSelection(null);
  };

  /* ---------- Generation ---------- */

  const extractFromFrontend = async () => {
    if (!project.id || extractBusy) return;
    setExtractBusy(true);
    try {
      const response = await fetch("/api/designs/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "extract", projectId: project.id, userId, project }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; graph?: UiFlowGraph; inspectedFiles?: number } | null;
      if (!response.ok || !data?.ok || !data.graph) throw new Error(data?.message ?? "Flow extraction failed.");
      const graph = data.graph;
      commit((current) => [...current, graph]);
      setActiveId(graph.id);
      setSelection(null);
      setSideTab("analysis");
      setTransform({ x: 0, y: 0, k: 1 });
      onToast(data.inspectedFiles ? `Extracted ${graph.nodes.length} nodes from ${data.inspectedFiles} source file${data.inspectedFiles === 1 ? "" : "s"}.` : "No frontend source files were found to analyse in this project. The empty flow is saved with an explanation.");
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "Flow extraction failed.");
    } finally {
      setExtractBusy(false);
    }
  };

  const generateFromDesign = async () => {
    if (!designFlowId || extractBusy) return;
    setExtractBusy(true);
    try {
      const response = await fetch("/api/designs/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "from-design", projectId: project.id, userId, designId: designFlowId }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; graph?: UiFlowGraph } | null;
      if (!response.ok || !data?.ok || !data.graph) throw new Error(data?.message ?? "Design flow generation failed.");
      const graph = data.graph;
      commit((current) => [...current, graph]);
      setActiveId(graph.id);
      setSelection(null);
      setSideTab("analysis");
      setTransform({ x: 0, y: 0, k: 1 });
      onToast(`Proposed journey for "${graph.designName}" created. All inferred transitions are marked unverified.`);
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "Design flow generation failed.");
    } finally {
      setExtractBusy(false);
    }
  };

  /* ---------- Graph editing ---------- */

  const addNode = (category: FlowNodeCategory) => {
    if (!active) {
      const graph = createFlow();
      const node: FlowNode = { id: makeId("fn"), projectId: project.id, category, name: FLOW_NODE_META[category].label, description: "", x: 120, y: 120, provenance: "manual", verification: "verified" };
      updateActive((flow) => ({ ...flow, nodes: [...flow.nodes, node] }), { history: true });
      void graph;
      setSelection({ kind: "node", id: node.id });
      return;
    }
    const centerX = (size.w / 2 - transform.x) / transform.k;
    const centerY = (size.h / 2 - transform.y) / transform.k;
    let x = Math.round(centerX - NODE_W / 2);
    let y = Math.round(centerY - NODE_H / 2);
    let guard = 0;
    while (active.nodes.some((entry) => Math.abs(entry.x - x) < NODE_W * 0.85 && Math.abs(entry.y - y) < NODE_H * 0.95) && guard < 40) {
      y += NODE_H + 22;
      guard += 1;
      if (guard % 4 === 0) {
        x += NODE_W + 30;
        y = Math.round(centerY - NODE_H / 2);
      }
    }
    const node: FlowNode = {
      id: makeId("fn"),
      projectId: project.id,
      category,
      name: `New ${FLOW_NODE_META[category].label.toLowerCase()}`,
      description: "",
      state: category === "page" ? "Default view" : category,
      x,
      y,
      provenance: "manual",
      verification: "verified",
    };
    updateActive((flow) => ({ ...flow, nodes: [...flow.nodes, node] }));
    setSelection({ kind: "node", id: node.id });
    setMulti([]);
  };

  const updateNode = (id: string, patch: Partial<FlowNode>, history = true) => {
    updateActive((flow) => ({ ...flow, nodes: flow.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)) }), { history });
  };
  const updateEdge = (id: string, patch: Partial<FlowEdge>, history = true) => {
    updateActive((flow) => ({ ...flow, edges: flow.edges.map((edge) => (edge.id === id ? { ...edge, ...patch } : edge)) }), { history });
  };

  const addEdge = (source: string, target: string) => {
    if (!active) return;
    if (source === target) {
      onToast("A transition needs two different nodes. Add a new state for a loop.");
      return;
    }
    const edge: FlowEdge = {
      id: makeId("fe"),
      source,
      target,
      type: "navigate",
      label: "Next",
      trigger: "User action",
      condition: "",
      provenance: "manual",
      verification: "unverified",
    };
    updateActive((flow) => ({ ...flow, edges: [...flow.edges, edge] }));
    setSelection({ kind: "edge", id: edge.id });
    setConnectFrom(null);
    setMode("select");
  };

  const deleteSelection = () => {
    if (!active || !selection) return;
    if (selection.kind === "node") {
      const id = selection.id;
      updateActive((flow) => ({
        ...flow,
        nodes: flow.nodes.filter((node) => node.id !== id),
        edges: flow.edges.filter((edge) => edge.source !== id && edge.target !== id),
        groups: flow.groups.map((group) => ({ ...group, nodeIds: group.nodeIds.filter((nodeId) => nodeId !== id) })).filter((group) => group.nodeIds.length > 0),
      }));
    } else {
      updateActive((flow) => ({ ...flow, edges: flow.edges.filter((edge) => edge.id !== selection.id) }));
    }
    setSelection(null);
    setMulti((current) => current.filter((id) => id !== selection.kind || selection.id !== id));
  };

  const groupSelected = () => {
    if (!active || multi.length < 2) return;
    const group: FlowGroup = { id: makeId("fg"), name: `Group ${active.groups.length + 1}`, nodeIds: [...multi], collapsed: false };
    updateActive((flow) => ({
      ...flow,
      groups: [...flow.groups, group],
      nodes: flow.nodes.map((node) => (multi.includes(node.id) ? { ...node, groupId: group.id } : node)),
    }));
    setMulti([]);
    onToast("Nodes grouped. Rename or collapse the group from the inspector.");
  };

  const ungroup = (groupId: string) => {
    updateActive((flow) => ({
      ...flow,
      groups: flow.groups.filter((group) => group.id !== groupId),
      nodes: flow.nodes.map((node) => (node.groupId === groupId ? { ...node, groupId: undefined } : node)),
    }));
    setCollapsedGroups((current) => { const next = new Set(current); next.delete(groupId); return next; });
  };

  const toggleGroup = (groupId: string) => {
    const willCollapse = !collapsedGroups.has(groupId);
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
    updateActive((flow) => ({ ...flow, groups: flow.groups.map((group) => (group.id === groupId ? { ...group, collapsed: willCollapse } : group)) }));
  };

  const verifySelection = () => {
    if (!selection || !active) return;
    if (selection.kind === "node") updateNode(selection.id, { verification: "verified", provenance: selection.id ? (nodeById.get(selection.id)?.provenance === "inferred" ? "manual" : nodeById.get(selection.id)?.provenance) : "manual" });
    else updateEdge(selection.id, { verification: "verified" });
    onToast("Marked as verified.");
  };

  const verifyAllProposed = () => {
    if (!active) return;
    updateActive((flow) => ({
      ...flow,
      nodes: flow.nodes.map((node) => (node.verification === "unverified" && node.provenance === "inferred" ? node : node)),
      edges: flow.edges.map((edge) => (edge.verification === "unverified" ? { ...edge, verification: "verified" as FlowVerification } : edge)),
    }));
    onToast("All unverified transitions are now marked verified.");
  };

  /* ---------- Pointer interactions ---------- */

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    const x = clientX - (rect?.left ?? 0);
    const y = clientY - (rect?.top ?? 0);
    return { x: (x - transform.x) / transform.k, y: (y - transform.y) / transform.k };
  };

  const onNodePointerDown = (event: ReactPointerEvent<SVGGElement>, node: FlowNode) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (mode === "connect") {
      if (!connectFrom) {
        setConnectFrom(node.id);
        setSelection({ kind: "node", id: node.id });
      } else if (connectFrom === node.id) {
        setConnectFrom(null);
      } else {
        addEdge(connectFrom, node.id);
      }
      return;
    }
    if (event.shiftKey) {
      setMulti((current) => current.includes(node.id) ? current.filter((id) => id !== node.id) : [...current, node.id]);
    } else {
      setMulti([]);
    }
    setSelection({ kind: "node", id: node.id });
    const before = flowsRef.current;
    /* Push a history snapshot once per drag, but only if the node actually moves. */
    dragRef.current = { nodeId: node.id, startClientX: event.clientX, startClientY: event.clientY, origX: node.x, origY: node.y, moved: false };
    void before;
    svgRef.current?.setPointerCapture?.(event.pointerId);
  };

  const onSvgPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      const drag = dragRef.current;
      const dx = (event.clientX - drag.startClientX) / transform.k;
      const dy = (event.clientY - drag.startClientY) / transform.k;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!drag.moved) {
        drag.moved = true;
        const target = activeId || flowsRef.current[0]?.id;
        if (target) {
          historyRef.current.past.push(flowsRef.current.map((flow) => (flow.id === target ? { ...flow, nodes: flow.nodes.map((node) => ({ ...node })), edges: flow.edges.map((edge) => ({ ...edge })) } : flow)));
          if (historyRef.current.past.length > 50) historyRef.current.past.shift();
          historyRef.current.future = [];
          setHistoryTick((value) => value + 1);
        }
      }
      updateNode(drag.nodeId, { x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) }, false);
      return;
    }
    if (panRef.current) {
      const pan = panRef.current;
      const dx = event.clientX - pan.startClientX;
      const dy = event.clientY - pan.startClientY;
      if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
      setTransform((current) => ({ ...current, x: pan.origX + dx, y: pan.origY + dy }));
    }
  };

  const onSvgPointerUp = () => {
    dragRef.current = null;
    panRef.current = null;
  };

  const onBgPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    if (mode === "connect" && connectFrom) {
      setConnectFrom(null);
      return;
    }
    setSelection(null);
    setMulti([]);
    panRef.current = { startClientX: event.clientX, startClientY: event.clientY, origX: transform.x, origY: transform.y, moved: false };
    svgRef.current?.setPointerCapture?.(event.pointerId);
  };

  const onWheel = (event: ReactWheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    const mx = event.clientX - (rect?.left ?? 0);
    const my = event.clientY - (rect?.top ?? 0);
    const factor = Math.exp(-event.deltaY * 0.0012);
    setTransform((current) => {
      const k = clamp(current.k * factor, 0.3, 2.4);
      const worldX = (mx - current.x) / current.k;
      const worldY = (my - current.y) / current.k;
      return { k, x: mx - worldX * k, y: my - worldY * k };
    });
  };

  const zoomBy = (factor: number) => {
    setTransform((current) => {
      const mx = size.w / 2;
      const my = size.h / 2;
      const k = clamp(current.k * factor, 0.3, 2.4);
      const worldX = (mx - current.x) / current.k;
      const worldY = (my - current.y) / current.k;
      return { k, x: mx - worldX * k, y: my - worldY * k };
    });
  };

  const fitView = useCallback(() => {
    if (!active || active.nodes.length === 0) {
      setTransform({ x: 0, y: 0, k: 1 });
      return;
    }
    const xs = active.nodes.map((node) => node.x);
    const ys = active.nodes.map((node) => node.y);
    const minX = Math.min(...xs) - 40;
    const minY = Math.min(...ys) - 50;
    const maxX = Math.max(...xs) + NODE_W + 40;
    const maxY = Math.max(...ys) + NODE_H + 60;
    const k = clamp(Math.min((size.w - 30) / (maxX - minX), (size.h - 30) / (maxY - minY)), 0.3, 1.25);
    setTransform({ k, x: (size.w - (maxX - minX) * k) / 2 - minX * k, y: (size.h - (maxY - minY) * k) / 2 - minY * k });
  }, [active, size.h, size.w]);

  useEffect(() => {
    /* Fit a newly selected flow the first time it is shown. */
    const timer = window.setTimeout(() => fitView(), 60);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, size.w, size.h]);

  /* Keyboard: undo/redo/delete/escape. Ignore inputs. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      const meta = event.ctrlKey || event.metaKey;
      if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        if (selection) { event.preventDefault(); deleteSelection(); }
      } else if (event.key === "Escape") {
        setConnectFrom(null);
        setMode("select");
        setMulti([]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ---------- Simulation ---------- */

  const startSimulation = (nodeId: string) => {
    setSim({ started: true, currentId: nodeId, trail: [nodeId], authenticated: true, fail: false });
    setSelection({ kind: "node", id: nodeId });
  };
  const simTransitions = active && sim.currentId ? transitionsFrom(active, sim.currentId) : [];
  const simNext = simTransitions.map((edge) => ({ edge, allowed: evaluateCondition(edge.condition, { authenticated: sim.authenticated, attempt: sim.fail ? 1 : 0 }) }));
  const walkSimulation = (edge: FlowEdge) => {
    setSim((current) => ({ ...current, currentId: edge.target, trail: [...current.trail, edge.target] }));
    setSelection({ kind: "node", id: edge.target });
  };

  /* ---------- Derived render helpers ---------- */

  const visibleNodes = useMemo(() => {
    if (!active) return [];
    return active.nodes.filter((node) => {
      if (hiddenCategories.has(node.category)) return false;
      if (node.groupId) {
        const group = active.groups.find((entry) => entry.id === node.groupId);
        if (group && collapsedGroups.has(group.id)) return false;
      }
      return true;
    });
  }, [active, hiddenCategories, collapsedGroups]);
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const searchLower = search.trim().toLowerCase();
  const highlighted = useMemo(() => {
    if (!active || !searchLower) return new Set<string>();
    const ids = new Set<string>();
    for (const node of active.nodes) {
      if (`${node.name} ${node.description} ${node.route ?? ""} ${node.state ?? ""} ${node.componentRef ?? ""}`.toLowerCase().includes(searchLower)) ids.add(node.id);
    }
    for (const edge of active.edges) {
      if (`${edge.label} ${edge.trigger} ${edge.condition ?? ""}`.toLowerCase().includes(searchLower)) {
        ids.add(edge.source);
        ids.add(edge.target);
      }
    }
    return ids;
  }, [active, searchLower]);

  const incident = useMemo(() => {
    if (!active || !selection || selection.kind !== "node") return { in: [] as FlowEdge[], out: [] as FlowEdge[] };
    return {
      in: active.edges.filter((edge) => edge.target === selection.id),
      out: active.edges.filter((edge) => edge.source === selection.id),
    };
  }, [active, selection]);

  const nodeRelatedContext = useMemo(() => {
    if (!selection || selection.kind !== "node") return [];
    const node = nodeById.get(selection.id);
    if (!node) return [];
    const refs: string[] = [];
    if (node.route) {
      const endpoints = (project.plan?.endpoints ?? []).filter((endpoint) => endpoint.path === node.route);
      if (endpoints.length) refs.push(`API plan: ${endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`).join(", ")}`);
    }
    if (node.componentRef) {
      const canvas = project.items.find((item): item is CanvasNode => item.kind === "node" && item.name.toLowerCase() === node.componentRef!.toLowerCase());
      if (canvas) refs.push(`Architecture canvas component: ${canvas.name}`);
    }
    if (node.apiRef) {
      const known = (project.plan?.endpoints ?? []).some((endpoint) => endpoint.path === node.apiRef || `${endpoint.method} ${endpoint.path}` === node.apiRef);
      refs.push(`API endpoint ${node.apiRef}: ${known ? "listed in the project API plan" : "not listed in the project API plan"}`);
    }
    if (node.authRef) refs.push(`Authentication reference: ${node.authRef}`);
    return refs;
  }, [selection, nodeById, project.plan?.endpoints, project.items]);

  const findingFocus = (finding: FlowFinding) => {
    if (finding.nodeIds.length) {
      setSelection({ kind: "node", id: finding.nodeIds[0] });
      return;
    }
    if (finding.edgeIds.length) setSelection({ kind: "edge", id: finding.edgeIds[0] });
  };

  /* ---------- Render SVG ---------- */

  const renderEdge = (edge: FlowEdge) => {
    if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) return null;
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) return null;
    const selected = selection?.kind === "edge" && selection.id === edge.id;
    const connected = selection?.kind === "node" && (edge.source === selection.id || edge.target === selection.id);
    const simEdge = sim.started && sim.currentId && edge.source === sim.currentId;
    const dim = hiddenCategories.size > 0 && false;
    let d: string;
    let lx: number;
    let ly: number;
    if (source.id === target.id) {
      const x = source.x + NODE_W;
      const y = source.y + NODE_H / 2;
      d = `M ${x} ${y} C ${x + 70} ${y - 60}, ${x + 70} ${y + 60}, ${x} ${y}`;
      lx = x + 56;
      ly = y - 28;
    } else {
      const sx = source.x + NODE_W / 2;
      const sy = source.y + NODE_H / 2;
      const tx = target.x + NODE_W / 2;
      const ty = target.y + NODE_H / 2;
      const dx = tx - sx;
      const dy = ty - sy;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / dist;
      const uy = dy / dist;
      const startX = sx + ux * (Math.abs(ux) > Math.abs(uy) ? NODE_W / 2 : NODE_W / 2.4);
      const startY = sy + uy * (Math.abs(uy) >= Math.abs(ux) ? NODE_H / 2 : NODE_H / 2.2);
      const endX = tx - ux * (Math.abs(ux) > Math.abs(uy) ? NODE_W / 2 : NODE_W / 2.4);
      const endY = ty - uy * (Math.abs(uy) >= Math.abs(ux) ? NODE_H / 2 : NODE_H / 2.2);
      const bend = Math.min(70, dist * 0.18) * (dx * dy > 0 ? 1 : -1);
      const cx = (startX + endX) / 2 - uy * bend;
      const cy = (startY + endY) / 2 + ux * bend;
      d = `M ${startX} ${startY} Q ${cx} ${cy} ${endX} ${endY}`;
      lx = (startX + 2 * cx + endX) / 4;
      ly = (startY + 2 * cy + endY) / 4 - 7;
    }
    const color = selected ? "#f2f0ea" : simEdge ? "#9fc9a6" : connected ? "#c9c7c1" : "#6f6e69";
    const labelText = edge.label.length > 24 ? `${edge.label.slice(0, 23)}…` : edge.label;
    const labelWidth = Math.min(210, Math.max(44, labelText.length * 6.1 + 16));
    return (
      <g key={edge.id} className="dsf-edge" opacity={dim ? 0.3 : 1}>
        <path d={d} fill="none" stroke="transparent" strokeWidth={16} style={{ pointerEvents: "stroke", cursor: "pointer" }} onClick={(event) => { event.stopPropagation(); setSelection({ kind: "edge", id: edge.id }); setMulti([]); }} />
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={selected ? 2 : 1.3}
          strokeDasharray={edge.verification === "verified" ? undefined : "5 4"}
          markerEnd={`url(#dsf-arrow${selected ? "-sel" : simEdge ? "-sim" : ""})`}
          style={{ pointerEvents: "none" }}
        />
        <g transform={`translate(${lx - labelWidth / 2}, ${ly - 11})`} style={{ pointerEvents: "none" }}>
          <rect width={labelWidth} height={20} rx={4} fill="#0c0c0e" stroke={selected ? "#f2f0ea" : "#262624"} strokeWidth={0.8} />
          <text x={labelWidth / 2} y={13.5} textAnchor="middle" fontSize={9.5} fill={selected ? "#f2f0ea" : edge.verification === "verified" ? "#b8b6af" : "#9a9993"} fontFamily="var(--font-sans)">
            {edge.verification !== "verified" ? "◌ " : ""}{labelText}
          </text>
        </g>
        {selected && (
          <text x={lx} y={ly + 24} textAnchor="middle" fontSize={8.5} fill="#777671" style={{ pointerEvents: "none" }}>
            {FLOW_EDGE_LABELS[edge.type]} · {edge.provenance}
          </text>
        )}
      </g>
    );
  };

  const renderGroup = (group: FlowGroup) => {
    const all = group.nodeIds.map((id) => nodeById.get(id)).filter((node): node is FlowNode => Boolean(node));
    if (all.length === 0) return null;
    const minX = Math.min(...all.map((node) => node.x)) - 18;
    const minY = Math.min(...all.map((node) => node.y)) - 34;
    const maxX = Math.max(...all.map((node) => node.x)) + NODE_W + 18;
    const maxY = Math.max(...all.map((node) => node.y)) + NODE_H + 18;
    const collapsed = collapsedGroups.has(group.id);
    if (collapsed) {
      const filtered = all.some((node) => hiddenCategories.has(node.category));
      if (filtered) return null;
      return (
        <g key={`group-${group.id}`} transform={`translate(${minX}, ${minY})`} style={{ cursor: "pointer" }} onClick={(event) => { event.stopPropagation(); toggleGroup(group.id); }}>
          <rect width={maxX - minX} height={Math.min(120, maxY - minY)} rx={12} fill="#121214" stroke="#8a8983" strokeDasharray="4 4" />
          <text x={16} y={28} fontSize={11} fill="#e7e5df" fontWeight={600}>{group.name}</text>
          <text x={16} y={46} fontSize={10} fill="#9a9993">{group.nodeIds.length} nodes hidden · click to expand</text>
          <text x={16} y={64} fontSize={9.5} fill="#777671">Group {group.id}</text>
        </g>
      );
    }
    return (
      <g key={`group-${group.id}`} style={{ pointerEvents: "none" }}>
        <rect x={minX} y={minY} width={maxX - minX} height={maxY - minY} rx={14} fill="rgba(246,244,238,0.025)" stroke="#3a3936" strokeDasharray="5 5" />
        <text x={minX + 12} y={minY + 15} fontSize={10} fill="#9c9b95" fontWeight={550}>{group.name} · {group.nodeIds.length} nodes</text>
      </g>
    );
  };

  const relatedFindingIds = useMemo(() => {
    if (!selection) return new Set<string>();
    return new Set(findings.filter((finding) => finding.nodeIds.includes(selection.id) || finding.edgeIds.includes(selection.id)).map((finding) => finding.id));
  }, [findings, selection]);

  return (
    <div className="dsf-root" data-flow-root="true">
      <div className="dsf-bar">
        <div className="dsf-bar-group">
          <span className="mono-label">FLOW</span>
          <select className="ds-input dsf-select" value={activeId} onChange={(event) => { setActiveId(event.target.value); setSelection(null); setMulti([]); setSim({ started: false, currentId: null, trail: [], authenticated: true, fail: false }); }} aria-label="Saved flow">
            {flows.length === 0 && <option value="">No flows yet</option>}
            {flows.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
          </select>
          <button type="button" className="ds-btn" onClick={() => createFlow()}><Icon name="plus" size={14} /> New flow</button>
          {active && <button type="button" className="ds-icon-btn" aria-label="Delete flow" title="Delete flow" onClick={() => removeFlow(active.id)}><Icon name="trash" size={14} /></button>}
        </div>
        <div className="dsf-bar-group">
          <button type="button" className="ds-icon-btn" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><Icon name="undo" size={15} /></button>
          <button type="button" className="ds-icon-btn" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Icon name="redo" size={15} /></button>
          <span className={cx("dsf-save", saveState === "error" && "is-error")} role="status">
            {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved to project" : saveState === "error" ? saveError || "Not saved" : active ? "Persisted in project record" : ""}
          </span>
        </div>
        <div className="dsf-bar-group dsf-bar-right">
          <button type="button" className="ds-btn" onClick={() => void extractFromFrontend()} disabled={extractBusy} data-flow-extract="true" title="Static analysis of stored project source files">
            {extractBusy ? <span className="spinner" aria-hidden="true" /> : <Icon name="source" size={14} />} Extract from frontend
          </button>
          <select className="ds-input dsf-select" value={designFlowId} onChange={(event) => setDesignFlowId(event.target.value)} aria-label="Design for proposed journey" disabled={designs.filter((entry) => !entry.archived).length === 0}>
            <option value="">{designs.filter((entry) => !entry.archived).length ? "Generate from imported design…" : "No imported designs"}</option>
            {designs.filter((entry) => !entry.archived).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
          <button type="button" className="ds-btn" onClick={() => void generateFromDesign()} disabled={!designFlowId || extractBusy} data-flow-from-design="true"><Icon name="spark" size={14} /> Propose journey</button>
        </div>
      </div>

      {!active ? (
        <div className="dsf-empty">
          <Icon name="relation" size={26} />
          <h3>Map how users move through the application</h3>
          <p>Create a flow manually, extract routes and interactions from the project&apos;s stored frontend files, or propose a journey from an imported design. Pages, loading states, errors, modals and auth states are separate nodes. Cycles are allowed.</p>
          <div className="dsf-empty-actions">
            <button type="button" className="ds-btn is-primary" onClick={() => {
              const graph = emptyFlowGraph(project.id, "Manual flow");
              const node: FlowNode = { id: makeId("fn"), projectId: project.id, category: "page", name: "Home", description: "Entry page. Describe what the user sees and why it exists.", route: "/", state: "Default view", x: 140, y: 140, provenance: "manual", verification: "verified" };
              graph.nodes = [node];
              graph.notes = ["Manual flow graph. Add pages and UI states, connect them with labelled transitions, then analyse and simulate the journey."];
              graph.description = "Started manually with a Home entry page.";
              commit((current) => [...current, graph]);
              setActiveId(graph.id);
              setSelection({ kind: "node", id: node.id });
              setTransform({ x: 0, y: 0, k: 1 });
            }}><Icon name="plus" size={14} /> Start a manual flow</button>
            <button type="button" className="ds-btn" onClick={() => void extractFromFrontend()} disabled={extractBusy}><Icon name="source" size={14} /> Extract from frontend files</button>
          </div>
          <p className="ds-hint">This graph is separate from the Project Context Graph. Nodes reference shared routes, components and APIs, but the two graphs keep different responsibilities.</p>
        </div>
      ) : (
        <div className="dsf-layout">
          <aside className="dsf-side" aria-label="Flow tools">
            <div className="dsf-side-tabs" role="tablist">
              {(["analysis", "simulate", "guide"] as const).map((entry) => (
                <button key={entry} type="button" role="tab" aria-selected={sideTab === entry} className={cx("ds-tab", sideTab === entry && "is-active")} onClick={() => setSideTab(entry)}>
                  {entry === "analysis" ? `Analysis${findings.length ? ` (${findings.length})` : ""}` : entry === "simulate" ? "Simulate" : "Guide"}
                </button>
              ))}
            </div>
            <div className="dsf-side-body">
              {sideTab === "analysis" && (
                <>
                  <p className="ds-copy">Automatic checks on this graph only. Intentional cycles such as retry, back and auth are not flagged unless they mix with other transitions.</p>
                  {findings.length === 0 && <p className="ds-empty">No flow problems found in the current graph.</p>}
                  <ul className="dsf-findings">
                    {findings.map((finding) => (
                      <li key={finding.id} className={cx("dsf-finding", `is-${finding.severity}`, relatedFindingIds.has(finding.id) && "is-related")}>
                        <button type="button" onClick={() => findingFocus(finding)}>
                          <span className="dsf-finding-head"><span className={cx("ds-pill", finding.severity === "high" || finding.severity === "medium" ? "is-conflict" : finding.severity === "low" ? "is-adaptation" : "")}>{finding.severity}</span><strong>{finding.title}</strong></span>
                          <span className="ds-copy">{finding.explanation}</span>
                          <span className="dsf-suggest">Suggestion: {finding.suggestion}</span>
                          {(finding.nodeIds.length > 0 || finding.edgeIds.length > 0) && <span className="ds-kind">Affects {finding.nodeIds.length} node{finding.nodeIds.length === 1 ? "" : "s"} · {finding.edgeIds.length} transition{finding.edgeIds.length === 1 ? "" : "s"} — click to focus</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {sideTab === "simulate" && (
                <>
                  <p className="ds-copy">Walk the journey by activating transitions. Simulation follows this graph only. It is not a live application preview, and edges marked unverified are shown as proposed.</p>
                  <div className="dsf-field">
                    <label className="mono-label" htmlFor="dsf-sim-start">START PAGE</label>
                    <select id="dsf-sim-start" className="ds-input dsf-select" value={sim.currentId && !sim.started ? sim.currentId : (sim.trail[0] ?? "")} onChange={(event) => startSimulation(event.target.value)}>
                      <option value="">Choose a starting node…</option>
                      {active.nodes.filter((node) => node.category === "page" || node.category === "auth").map((node) => <option key={node.id} value={node.id}>{node.name}{node.route ? ` (${node.route})` : ""}</option>)}
                    </select>
                  </div>
                  <div className="dsf-sim-vars">
                    <label className="ds-check"><input type="checkbox" checked={sim.authenticated} onChange={(event) => setSim((current) => ({ ...current, authenticated: event.target.checked }))} /><span>User is signed in</span></label>
                    <label className="ds-check"><input type="checkbox" checked={sim.fail} onChange={(event) => setSim((current) => ({ ...current, fail: event.target.checked }))} /><span>Next attempt fails</span></label>
                  </div>
                  {sim.started && sim.currentId ? (
                    <>
                      <div className="dsf-sim-current">
                        <span className="mono-label">CURRENT STATE</span>
                        <strong>{nodeById.get(sim.currentId)?.name}</strong>
                        <span className="ds-kind">{FLOW_NODE_META[nodeById.get(sim.currentId)?.category ?? "custom"].label} · {nodeById.get(sim.currentId)?.verification === "verified" ? "verified" : "unverified"}</span>
                      </div>
                      <div className="dsf-sim-trail">{sim.trail.map((id, index) => <span key={`${id}-${index}`}>{nodeById.get(id)?.name ?? "?"}{index < sim.trail.length - 1 ? " → " : ""}</span>)}</div>
                      <span className="mono-label">AVAILABLE TRANSITIONS · {simNext.length}</span>
                      {simNext.length === 0 && <p className="ds-copy">This state has no outgoing transition. It is a dead end in this flow.</p>}
                      <div className="dsf-sim-next">
                        {simNext.map(({ edge, allowed }) => (
                          <button key={edge.id} type="button" className={cx("dsf-transition", !allowed && "is-blocked")} onClick={() => walkSimulation(edge)} disabled={allowed === false} title={allowed === false ? "Condition is false with the current simulation values" : undefined}>
                            <span><strong>{edge.label}</strong><small>{FLOW_EDGE_LABELS[edge.type]} · to {nodeById.get(edge.target)?.name}</small></span>
                            <span className={cx("ds-pill", edge.verification === "verified" ? "is-ok" : "is-inferred")}>{edge.verification === "verified" ? "verified" : "proposed"}</span>
                            {edge.condition && <em>Condition: {edge.condition}{allowed === false ? " (false)" : allowed === true ? " (true)" : ""}</em>}
                            {allowed === false && <em>Change the simulation values above to take this branch.</em>}
                          </button>
                        ))}
                      </div>
                      <button type="button" className="ds-btn" onClick={() => setSim({ started: false, currentId: null, trail: [], authenticated: sim.authenticated, fail: sim.fail })}>Reset simulation</button>
                    </>
                  ) : <p className="ds-empty">Choose a start page to begin the simulated journey.</p>}
                </>
              )}
              {sideTab === "guide" && (
                <div className="dsf-guide">
                  <p className="ds-copy"><strong>Add nodes:</strong> use the category buttons above the canvas. Each category has its own color and glyph.</p>
                  <p className="ds-copy"><strong>Connect:</strong> choose Connect, click the source node, then the target node. Multiple different transitions between the same nodes are allowed.</p>
                  <p className="ds-copy"><strong>Edit:</strong> drag nodes to move them. Shift-click nodes to select several and group them. Drag the background to pan; scroll to zoom.</p>
                  <p className="ds-copy"><strong>Verify:</strong> imported and inferred relationships start as proposed or unverified. Open a node or transition and set Verification to verified only after you confirm it in the real frontend.</p>
                  <p className="ds-copy"><strong>Persist:</strong> flows save in the project record. They reopen with the project in any session.</p>
                  <p className="ds-copy"><strong>Context Graph:</strong> this graph stays separate. Route, component, API and auth references connect it to the project architecture. Open the Project Context Graph to inspect shared project entities.</p>
                  <button type="button" className="ds-btn" onClick={() => onOpenView("graph")}><Icon name="relation" size={14} /> Open Project Context Graph</button>
                  {findings.some((finding) => finding.category === "structure" && finding.title.includes("not verified")) && (
                    <button type="button" className="ds-btn" onClick={verifyAllProposed}>Mark all unverified transitions as verified</button>
                  )}
                </div>
              )}
            </div>
          </aside>

          <div className="dsf-main">
            <div className="dsf-toolbar">
              <div className="dsf-tool-group">
                <button type="button" className={cx("ds-btn", mode === "select" && "is-primary")} onClick={() => { setMode("select"); setConnectFrom(null); }} aria-pressed={mode === "select"}><Icon name="cursor" size={14} /> Select</button>
                <button type="button" className={cx("ds-btn", mode === "connect" && "is-primary")} onClick={() => { setMode("connect"); setConnectFrom(null); }} aria-pressed={mode === "connect"}><Icon name="relation" size={14} /> {connectFrom ? "Pick target…" : "Connect"}</button>
                <button type="button" className="ds-btn" onClick={groupSelected} disabled={multi.length < 2}><Icon name="group" size={14} /> Group ({multi.length})</button>
              </div>
              <div className="dsf-tool-group">
                <select className="ds-input dsf-add-select" value="" onChange={(event) => { if (event.target.value) addNode(event.target.value as FlowNodeCategory); }} aria-label="Add node">
                  <option value="">+ Add node…</option>
                  {CATEGORIES.map((category) => <option key={category} value={category}>{FLOW_NODE_META[category].glyph} {FLOW_NODE_META[category].label}</option>)}
                </select>
                <input className="ds-input dsf-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search pages and interactions…" aria-label="Search flow graph" />
              </div>
              <div className="dsf-tool-group dsf-tool-right">
                <button
                  type="button"
                  className={cx("ds-btn", viewDim === "3d" && "is-primary")}
                  onClick={() => setViewDim("3d")}
                  aria-pressed={viewDim === "3d"}
                >
                  3D
                </button>
                <button
                  type="button"
                  className={cx("ds-btn", viewDim === "2d" && "is-primary")}
                  onClick={() => setViewDim("2d")}
                  aria-pressed={viewDim === "2d"}
                >
                  2D
                </button>
                <button type="button" className="ds-icon-btn" onClick={() => zoomBy(0.85)} aria-label="Zoom out"><Icon name="zoom-out" size={15} /></button>
                <span className="ds-kind dsf-zoom">{Math.round(transform.k * 100)}%</span>
                <button type="button" className="ds-icon-btn" onClick={() => zoomBy(1.18)} aria-label="Zoom in"><Icon name="zoom-in" size={15} /></button>
                <button type="button" className="ds-icon-btn" onClick={fitView} aria-label="Fit graph to screen" title="Fit to screen"><Icon name="fit" size={15} /></button>
              </div>
            </div>
            <div className="dsf-filters" aria-label="Filter by node category">
              {CATEGORIES.map((category) => (
                <button key={category} type="button" className={cx("dsf-filter", hiddenCategories.has(category) && "is-off")} onClick={() => setHiddenCategories((current) => { const next = new Set(current); if (next.has(category)) next.delete(category); else next.add(category); return next; })} aria-pressed={!hiddenCategories.has(category)} title={`Filter ${FLOW_NODE_META[category].label}`}>
                  <span className="dsf-filter-dot" style={{ background: FLOW_NODE_META[category].color }} aria-hidden="true" />{FLOW_NODE_META[category].label}
                </button>
              ))}
            </div>
            <div className="dsf-canvas" ref={graphRef}>
              {viewDim === "3d" ? (
                <FlowGraph3DView
                  nodes={visibleNodes}
                  edges={active.edges}
                  selectedNodeId={selection?.kind === "node" ? selection.id : null}
                  onSelectNode={(nodeId) => {
                    setSelection({ kind: "node", id: nodeId });
                    setMulti([nodeId]);
                  }}
                  width={size.w}
                  height={size.h}
                />
              ) : (
              <svg
                ref={svgRef}
                className="dsf-svg"
                role="application"
                aria-label={`Flow graph ${active.name}. ${active.nodes.length} nodes and ${active.edges.length} transitions.`}
                tabIndex={0}
                onPointerDown={onBgPointerDown}
                onPointerMove={onSvgPointerMove}
                onPointerUp={onSvgPointerUp}
                onPointerCancel={onSvgPointerUp}
                onWheel={onWheel}
                onDragStart={(event) => event.preventDefault()}
              >
                <defs>
                  {[["", "#777671"], ["-sel", "#f2f0ea"], ["-sim", "#9fc9a6"]].map(([suffix, color]) => (
                    <marker key={suffix} id={`dsf-arrow${suffix}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={color} />
                    </marker>
                  ))}
                  <pattern id="dsf-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                    <circle cx="1" cy="1" r="1" fill="rgba(246,244,238,0.07)" />
                  </pattern>
                </defs>
                <rect x={0} y={0} width="100%" height="100%" fill="url(#dsf-grid)" />
                <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
                  {active.groups.map((group) => renderGroup(group))}
                  {active.edges.map((edge) => renderEdge(edge))}
                  {visibleNodes.map((node) => {
                    const meta = FLOW_NODE_META[node.category] ?? FLOW_NODE_META.custom;
                    const selected = selection?.kind === "node" && selection.id === node.id;
                    const multiSel = multi.includes(node.id);
                    const connectedToSelected = selection?.kind === "node" && active.edges.some((edge) => (edge.source === selection.id && edge.target === node.id) || (edge.target === selection.id && edge.source === node.id));
                    const simCurrent = sim.started && sim.currentId === node.id;
                    const simNextNode = sim.started && sim.currentId && simTransitions.some((edge) => edge.target === node.id);
                    const dimmed = (hiddenCategories.size > 0 && false) || Boolean(searchLower && !highlighted.has(node.id) && !selected);
                    const connectSource = connectFrom === node.id;
                    let stroke = selected || multiSel ? "#f2f0ea" : simCurrent ? "#9fc9a6" : connectedToSelected || simNextNode ? "#b8b6af" : "#2a2a28";
                    let strokeWidth = selected || multiSel || simCurrent ? 1.8 : 1;
                    if (connectSource) { stroke = "#d9c48f"; strokeWidth = 2; }
                    if (searchLower && highlighted.has(node.id) && !selected) { stroke = "#d9c48f"; strokeWidth = 1.6; }
                    const subtitle = node.route ?? node.state ?? FLOW_NODE_META[node.category].label;
                    const name = node.name.length > 24 ? `${node.name.slice(0, 23)}…` : node.name;
                    const subtitleShort = subtitle.length > 29 ? `${subtitle.slice(0, 28)}…` : subtitle;
                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x}, ${node.y})`}
                        className="dsf-node"
                        data-flow-node={node.id}
                        data-flow-category={node.category}
                        opacity={dimmed ? 0.28 : 1}
                        style={{ cursor: mode === "connect" ? "crosshair" : "grab" }}
                        onPointerDown={(event) => onNodePointerDown(event, node)}
                      >
                        <rect width={NODE_W} height={NODE_H} rx={10} fill={selected || multiSel ? "#17171a" : "#0f0f11"} stroke={stroke} strokeWidth={strokeWidth} />
                        <rect width={4} height={NODE_H - 16} x={0} y={8} rx={2} fill={meta.color} />
                        <circle cx={24} cy={22} r={9} fill="rgba(246,244,238,0.06)" stroke={meta.color} strokeWidth={0.8} />
                        <text x={24} y={26} textAnchor="middle" fontSize={11} fill={meta.color}>{meta.glyph}</text>
                        <text x={40} y={26} fontSize={11.5} fill="#f2f0ea" fontWeight={560} fontFamily="var(--font-sans)">{name}</text>
                        <text x={40} y={43} fontSize={9.5} fill="#9a9993" fontFamily="var(--font-sans)">{subtitleShort}</text>
                        <text x={40} y={57} fontSize={8.2} fill="#777671" fontFamily="var(--font-sans)">
                          {FLOW_PROVENANCE_LABEL[node.provenance].split(" ")[0].toLowerCase()} · {node.verification === "verified" ? "verified" : node.verification === "proposed" ? "proposed" : "unverified"}
                        </text>
                        {node.verification !== "verified" && <circle cx={NODE_W - 13} cy={13} r={3.2} fill="none" stroke="#d9c48f" strokeWidth={1} />}
                        {node.annotations && <circle cx={NODE_W - 13} cy={NODE_H - 13} r={2.6} fill="#b8b6af" />}
                      </g>
                    );
                  })}
                  {visibleNodes.length === 0 && active.nodes.length === 0 && (
                    <text x={40} y={60} fontSize={12} fill="#777671" fontFamily="var(--font-sans)">This flow is empty. Add a node from the toolbar above.</text>
                  )}
                </g>
              </svg>
              )}
              {connectFrom && <div className="dsf-connect-hint" role="status"><Icon name="relation" size={14} /> Choose the target node for this transition. Press Esc to cancel.</div>}
              {active.nodes.length > 0 && visibleNodes.length === 0 && <div className="dsf-connect-hint">All nodes are hidden by filters or collapsed groups. Adjust the filters above.</div>}
            </div>
          </div>

          <aside className="dsf-inspector" aria-label="Flow inspector">
            {selection?.kind === "node" && nodeById.get(selection.id) ? (() => {
              const node = nodeById.get(selection.id)!;
              const incidentEdges = [...incident.in, ...incident.out];
              return (
                <>
                  <header className="dsf-insp-head">
                    <div><span className="mono-label">NODE INSPECTOR</span><h3>{node.name}</h3></div>
                    <button type="button" className="ds-icon-btn" onClick={() => setSelection(null)} aria-label="Close inspector"><Icon name="close" size={14} /></button>
                  </header>
                  <div className="dsf-insp-body">
                    <div className="dsf-pills">
                      <span className="ds-pill" style={{ borderColor: `${FLOW_NODE_META[node.category].color}66` }}>{FLOW_NODE_META[node.category].glyph} {FLOW_NODE_META[node.category].label}</span>
                      <span className={cx("ds-pill", node.verification === "verified" ? "is-ok" : "is-inferred")}>{FLOW_VERIFICATION_LABEL[node.verification]}</span>
                    </div>
                    <section className="dsf-context-box">
                      <span className="mono-label">WHAT THIS NODE IS</span>
                      <p className="ds-copy">{node.name} is a <strong>{FLOW_NODE_META[node.category].label}</strong> state{node.route ? ` at route ${node.route}` : ""}. {node.description || "No description has been written yet — add one so this state is understandable on its own."}</p>
                      <p className="ds-copy"><strong>Why it exists:</strong> {node.provenance === "discovered" ? "Discovered by static analysis of the stored frontend source." : node.provenance === "imported" ? "Comes from an imported design." : node.provenance === "inferred" ? "Proposed by Mind from the design; not yet confirmed." : "Created manually by a user."}</p>
                      {node.evidence && <p className="ds-copy"><strong>Evidence:</strong> {node.evidence}</p>}
                      {node.sourcePath && <p className="ds-copy ds-mono"><strong>Source:</strong> {node.sourcePath}</p>}
                      {!node.sourcePath && !node.evidence && <p className="ds-copy">Source file or code reference: not recorded (unknown).</p>}
                      {nodeRelatedContext.length > 0 ? <ul className="ds-list">{nodeRelatedContext.map((entry) => <li key={entry}>{entry}</li>)}</ul> : <p className="ds-copy">Shared project context references: none matched in the project API plan or architecture canvas.</p>}
                      {node.verification !== "verified" && <p className="ds-copy dsf-warn">Unverified: this state is {node.verification === "proposed" ? "proposed" : "not confirmed"} in the real frontend.</p>}
                      <div className="dsf-rel-lists">
                        <span className="mono-label">INCOMING ({incident.in.length})</span>
                        {incident.in.length === 0 ? <p className="ds-copy">None. {node.provenance === "discovered" && node.category === "page" ? "This page can only be an entry point or is unreachable." : ""}</p> : incident.in.map((edge) => (
                          <button key={edge.id} type="button" className="dsf-rel" onClick={() => setSelection({ kind: "edge", id: edge.id })}><span>{nodeById.get(edge.source)?.name ?? "?"}</span><small>{edge.label} · {FLOW_EDGE_LABELS[edge.type]}</small></button>
                        ))}
                        <span className="mono-label">OUTGOING ({incident.out.length})</span>
                        {incident.out.length === 0 ? <p className="ds-copy">None. This state is a dead end in this flow.</p> : incident.out.map((edge) => (
                          <button key={edge.id} type="button" className="dsf-rel" onClick={() => setSelection({ kind: "edge", id: edge.id })}><span>{nodeById.get(edge.target)?.name ?? "?"}</span><small>{edge.label} · {FLOW_EDGE_LABELS[edge.type]}</small></button>
                        ))}
                      </div>
                    </section>
                    <div className="dsf-form">
                      <label><span className="mono-label">NAME</span><input className="ds-input" value={node.name} onChange={(event) => updateNode(node.id, { name: event.target.value }, false)} maxLength={80} /></label>
                      <label><span className="mono-label">NODE TYPE</span><select className="ds-input" value={node.category} onChange={(event) => updateNode(node.id, { category: event.target.value as FlowNodeCategory })}>{CATEGORIES.map((category) => <option key={category} value={category}>{FLOW_NODE_META[category].label}</option>)}</select></label>
                      <label><span className="mono-label">DESCRIPTION / PURPOSE</span><textarea className="ds-textarea" rows={3} value={node.description} onChange={(event) => updateNode(node.id, { description: event.target.value }, false)} placeholder="What does the user see here and why does this state exist?" maxLength={400} /></label>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">ROUTE</span><input className="ds-input ds-mono" value={node.route ?? ""} onChange={(event) => updateNode(node.id, { route: event.target.value || undefined }, false)} placeholder="/path" /></label>
                        <label><span className="mono-label">STATE</span><input className="ds-input" value={node.state ?? ""} onChange={(event) => updateNode(node.id, { state: event.target.value || undefined }, false)} placeholder="Default / loading / error" /></label>
                      </div>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">COMPONENT REF</span><input className="ds-input" value={node.componentRef ?? ""} onChange={(event) => updateNode(node.id, { componentRef: event.target.value || undefined }, false)} placeholder="Component name" /></label>
                        <label><span className="mono-label">API REF</span><input className="ds-input" value={node.apiRef ?? ""} onChange={(event) => updateNode(node.id, { apiRef: event.target.value || undefined }, false)} placeholder="/api/..." /></label>
                      </div>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">AUTH REF</span><input className="ds-input" value={node.authRef ?? ""} onChange={(event) => updateNode(node.id, { authRef: event.target.value || undefined }, false)} placeholder="Auth service" /></label>
                        <label><span className="mono-label">TRIGGER</span><input className="ds-input" value={node.trigger ?? ""} onChange={(event) => updateNode(node.id, { trigger: event.target.value || undefined }, false)} placeholder="What causes this state" /></label>
                      </div>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">PROVENANCE</span><select className="ds-input" value={node.provenance} onChange={(event) => updateNode(node.id, { provenance: event.target.value as FlowProvenance })}>{PROVENANCES.map((entry) => <option key={entry} value={entry}>{FLOW_PROVENANCE_LABEL[entry]}</option>)}</select></label>
                        <label><span className="mono-label">VERIFICATION</span><select className="ds-input" value={node.verification} onChange={(event) => updateNode(node.id, { verification: event.target.value as FlowVerification })}>{VERIFICATIONS.map((entry) => <option key={entry} value={entry}>{FLOW_VERIFICATION_LABEL[entry]}</option>)}</select></label>
                      </div>
                      <label><span className="mono-label">ANNOTATION</span><textarea className="ds-textarea" rows={2} value={node.annotations ?? ""} onChange={(event) => updateNode(node.id, { annotations: event.target.value || undefined }, false)} placeholder="Notes, open questions, assumptions" /></label>
                      <label><span className="mono-label">GROUP</span>
                        <select className="ds-input" value={node.groupId ?? ""} onChange={(event) => {
                          const groupId = event.target.value || undefined;
                          updateActive((flow) => ({
                            ...flow,
                            nodes: flow.nodes.map((entry) => (entry.id === node.id ? { ...entry, groupId } : entry)),
                            groups: flow.groups.map((group) => ({ ...group, nodeIds: group.id === groupId ? Array.from(new Set([...group.nodeIds, node.id])) : group.nodeIds.filter((id) => id !== node.id) })).filter((group) => group.nodeIds.length > 0),
                          }));
                        }}>
                          <option value="">No group</option>
                          {active.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                        </select>
                      </label>
                    </div>
                    <div className="dsf-insp-actions">
                      <button type="button" className="ds-btn" onClick={() => { setMode("connect"); setConnectFrom(node.id); }}><Icon name="relation" size={14} /> Add transition from here</button>
                      {node.verification !== "verified" && <button type="button" className="ds-btn" onClick={verifySelection}><Icon name="check" size={14} /> Mark verified</button>}
                      <button type="button" className="ds-btn is-danger" onClick={deleteSelection}><Icon name="trash" size={14} /> Delete node ({incidentEdges.length} links)</button>
                    </div>
                    {active.groups.filter((group) => group.nodeIds.includes(node.id)).map((group) => (
                      <div key={group.id} className="dsf-group-row">
                        <button type="button" className="ds-btn" onClick={() => toggleGroup(group.id)}>{collapsedGroups.has(group.id) ? "Expand" : "Collapse"} {group.name}</button>
                        <button type="button" className="ds-btn" onClick={() => ungroup(group.id)}>Ungroup</button>
                      </div>
                    ))}
                  </div>
                </>
              );
            })() : selection?.kind === "edge" && edgeById.get(selection.id) ? (() => {
              const edge = edgeById.get(selection.id)!;
              return (
                <>
                  <header className="dsf-insp-head">
                    <div><span className="mono-label">TRANSITION INSPECTOR</span><h3>{edge.label || FLOW_EDGE_LABELS[edge.type]}</h3></div>
                    <button type="button" className="ds-icon-btn" onClick={() => setSelection(null)} aria-label="Close inspector"><Icon name="close" size={14} /></button>
                  </header>
                  <div className="dsf-insp-body">
                    <div className="dsf-pills">
                      <span className="ds-pill">{FLOW_EDGE_LABELS[edge.type]}</span>
                      <span className={cx("ds-pill", edge.verification === "verified" ? "is-ok" : "is-inferred")}>{FLOW_VERIFICATION_LABEL[edge.verification]}</span>
                    </div>
                    <section className="dsf-context-box">
                      <span className="mono-label">WHAT THIS TRANSITION IS</span>
                      <p className="ds-copy"><strong>{nodeById.get(edge.source)?.name ?? "Missing node"}</strong> → <strong>{nodeById.get(edge.target)?.name ?? "Missing node"}</strong>. Type: {FLOW_EDGE_LABELS[edge.type]}. Trigger: {edge.trigger || "not specified"}.</p>
                      {edge.condition && <p className="ds-copy"><strong>Condition:</strong> {edge.condition}</p>}
                      <p className="ds-copy"><strong>Why it exists:</strong> {FLOW_PROVENANCE_LABEL[edge.provenance]}. {edge.componentRef ? `Component reference: ${edge.componentRef}.` : "No component reference is recorded (unknown)."} {edge.apiRef ? `API reference: ${edge.apiRef}.` : "No API reference is recorded."}</p>
                      {edge.provenance === "inferred" && <p className="ds-copy dsf-warn">AI-proposed transition: confirm this behaviour in the imported design or frontend before trusting it.</p>}
                    </section>
                    <div className="dsf-form">
                      <label><span className="mono-label">LABEL</span><input className="ds-input" value={edge.label} onChange={(event) => updateEdge(edge.id, { label: event.target.value }, false)} maxLength={80} /></label>
                      <label><span className="mono-label">TRANSITION TYPE</span><select className="ds-input" value={edge.type} onChange={(event) => updateEdge(edge.id, { type: event.target.value as FlowTransitionType })}>{EDGE_TYPES.map((type) => <option key={type} value={type}>{FLOW_EDGE_LABELS[type]}</option>)}</select></label>
                      <label><span className="mono-label">TRIGGER</span><input className="ds-input" value={edge.trigger} onChange={(event) => updateEdge(edge.id, { trigger: event.target.value }, false)} placeholder="User action or system event" maxLength={160} /></label>
                      <label><span className="mono-label">CONDITION / GUARD</span><textarea className="ds-textarea" rows={2} value={edge.condition ?? ""} onChange={(event) => updateEdge(edge.id, { condition: event.target.value || undefined }, false)} placeholder="e.g. authenticated, success, attempt > 0. Used by simulation when readable." maxLength={240} /></label>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">COMPONENT REF</span><input className="ds-input" value={edge.componentRef ?? ""} onChange={(event) => updateEdge(edge.id, { componentRef: event.target.value || undefined }, false)} placeholder="Button or form component" /></label>
                        <label><span className="mono-label">API REF</span><input className="ds-input" value={edge.apiRef ?? ""} onChange={(event) => updateEdge(edge.id, { apiRef: event.target.value || undefined }, false)} placeholder="API endpoint" /></label>
                      </div>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">PROVENANCE</span><select className="ds-input" value={edge.provenance} onChange={(event) => updateEdge(edge.id, { provenance: event.target.value as FlowProvenance })}>{PROVENANCES.map((entry) => <option key={entry} value={entry}>{FLOW_PROVENANCE_LABEL[entry]}</option>)}</select></label>
                        <label><span className="mono-label">VERIFICATION</span><select className="ds-input" value={edge.verification} onChange={(event) => updateEdge(edge.id, { verification: event.target.value as FlowVerification })}>{VERIFICATIONS.map((entry) => <option key={entry} value={entry}>{FLOW_VERIFICATION_LABEL[entry]}</option>)}</select></label>
                      </div>
                      <div className="dsf-form-2">
                        <label><span className="mono-label">FROM</span><select className="ds-input" value={edge.source} onChange={(event) => { if (event.target.value === edge.target) return; updateEdge(edge.id, { source: event.target.value }); }}>{active.nodes.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
                        <label><span className="mono-label">TO</span><select className="ds-input" value={edge.target} onChange={(event) => { if (event.target.value === edge.source) return; updateEdge(edge.id, { target: event.target.value }); }}>{active.nodes.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
                      </div>
                    </div>
                    <div className="dsf-insp-actions">
                      <button type="button" className="ds-btn" onClick={() => updateEdge(edge.id, { source: edge.target, target: edge.source })}><Icon name="rotate-ccw" size={14} /> Reverse direction</button>
                      {edge.verification !== "verified" && <button type="button" className="ds-btn" onClick={verifySelection}><Icon name="check" size={14} /> Mark verified</button>}
                      <button type="button" className="ds-btn is-danger" onClick={deleteSelection}><Icon name="trash" size={14} /> Delete transition</button>
                    </div>
                  </div>
                </>
              );
            })() : (
              <>
                <header className="dsf-insp-head"><div><span className="mono-label">FLOW OVERVIEW</span><h3>{active.name}</h3></div></header>
                <div className="dsf-insp-body">
                  <p className="ds-copy">{active.description || "No flow description yet."}</p>
                  <div className="ds-stat-row dsf-stats">
                    <div className="ds-stat"><span>Nodes</span><strong>{metric?.nodes ?? 0}</strong></div>
                    <div className="ds-stat"><span>Transitions</span><strong>{metric?.edges ?? 0}</strong></div>
                    <div className="ds-stat"><span>Pages</span><strong>{metric?.pages ?? 0}</strong></div>
                    <div className="ds-stat"><span>Unverified</span><strong>{metric?.proposedEdges ?? 0}</strong></div>
                  </div>
                  <div className="dsf-form">
                    <label><span className="mono-label">FLOW NAME</span><input className="ds-input" value={active.name} onChange={(event) => updateActive((flow) => ({ ...flow, name: event.target.value }), { history: false })} maxLength={80} /></label>
                    <label><span className="mono-label">DESCRIPTION</span><textarea className="ds-textarea" rows={3} value={active.description} onChange={(event) => updateActive((flow) => ({ ...flow, description: event.target.value }), { history: false })} maxLength={400} /></label>
                  </div>
                  <section>
                    <span className="mono-label">SOURCE</span>
                    <p className="ds-copy">{active.source === "frontend-analysis" ? "Extracted statically from stored project frontend source files." : active.source === "design" ? `Proposed from imported design "${active.designName ?? "unknown"}". Inferred transitions are unverified.` : "Created manually."}</p>
                    {active.notes.map((note, index) => <p key={index} className="ds-copy">• {note}</p>)}
                  </section>
                  <section>
                    <span className="mono-label">HOW TO INSPECT</span>
                    <p className="ds-copy">Select any node or transition in the graph to open its context inspector. Use Shift-click to select several nodes and group them. Choose a tool in the left panel to analyse the flow or simulate a user journey.</p>
                  </section>
                  {active.groups.length > 0 && (
                    <section>
                      <span className="mono-label">GROUPS · {active.groups.length}</span>
                      {active.groups.map((group) => (
                        <div key={group.id} className="dsf-group-row">
                          <span className="ds-copy">{group.name} ({group.nodeIds.length})</span>
                          <button type="button" className="ds-btn" onClick={() => toggleGroup(group.id)}>{collapsedGroups.has(group.id) ? "Expand" : "Collapse"}</button>
                          <button type="button" className="ds-btn" onClick={() => ungroup(group.id)}>Ungroup</button>
                        </div>
                      ))}
                    </section>
                  )}
                  <section>
                    <span className="mono-label">CONNECT TO PROJECT CONTEXT</span>
                    <p className="ds-copy">Flows stay in their own graph. They reference Project Context Graph entities through route, component, API and auth fields on nodes and transitions.</p>
                    <div className="dsf-insp-actions">
                      <button type="button" className="ds-btn" onClick={() => onOpenView("graph")}><Icon name="relation" size={14} /> Open Project Context Graph</button>
                    </div>
                  </section>
                  {flows.some((flow) => flow.designId) && (
                    <section>
                      <span className="mono-label">APPLIED DESIGN INTEGRATIONS</span>
                      {(project.designImports ?? []).length === 0 ? <p className="ds-copy">No design integration is applied in this project yet.</p> : (project.designImports ?? []).map((entry) => (
                        <div key={entry.id} className="dsf-group-row">
                          <span className="ds-copy">{entry.designName} · {entry.files.length} files</span>
                          <button type="button" className="ds-btn" disabled={reviewBusy} onClick={() => { setReviewBusy(true); setReviewNote(""); void onRevertDesignIntegration(entry.id).then((result) => setReviewNote(result.note)).finally(() => setReviewBusy(false)); }}>Review / roll back</button>
                        </div>
                      ))}
                      {reviewNote && <p className="ds-copy">{reviewNote}</p>}
                    </section>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
