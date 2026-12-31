"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import ForceGraph3D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-3d";
import * as THREE from "three";
import type { CanvasEdge, CanvasNode, NodeType } from "@/lib/types";

type ArchGNode = NodeObject<CanvasNode> & {
  id: string;
  x?: number;
  y?: number;
  z?: number;
};

type ArchGLink = LinkObject<ArchGNode, CanvasEdge> & {
  id: string;
  source: string | ArchGNode;
  target: string | ArchGNode;
  label: string;
};

const TYPE_COLORS: Record<NodeType, string> = {
  frontend: "#e2e8f0",
  backend: "#cbd5e1",
  database: "#94a3b8",
  auth: "#f8fafc",
  api: "#a1a1aa",
  infra: "#71717a",
  external: "#d4d4d8",
  ai: "#bae6fd",
};

const LAYER_Z: Record<NodeType, number> = {
  frontend: 60,
  api: 30,
  auth: 15,
  backend: 0,
  ai: -20,
  database: -45,
  infra: -70,
  external: -35,
};

function geometryForType(type: NodeType): THREE.BufferGeometry {
  switch (type) {
    case "frontend":
      return new THREE.BoxGeometry(12, 8, 3);
    case "database":
      return new THREE.CylinderGeometry(6.5, 6.5, 11, 16);
    case "auth":
      return new THREE.OctahedronGeometry(7, 0);
    case "api":
      return new THREE.IcosahedronGeometry(6.5, 0);
    case "infra":
      return new THREE.TorusGeometry(5.5, 2, 10, 20);
    default:
      return new THREE.DodecahedronGeometry(6.5, 0);
  }
}

export function Architecture3DView({
  nodes,
  edges,
  selectedIds,
  onSelectNode,
  onSwitch2D,
}: {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  selectedIds: string[];
  onSelectNode: (id: string) => void;
  onSwitch2D?: () => void;
}) {
  const fgRef = useRef<ForceGraphMethods<ArchGNode, ArchGLink> | undefined>(undefined);
  const [layerFilter, setLayerFilter] = useState<NodeType | "all">("all");

  const graphData = useMemo(() => {
    const filtered =
      layerFilter === "all" ? nodes : nodes.filter((n) => n.type === layerFilter);
    const gNodes: ArchGNode[] = filtered.map((n, idx) => ({
      ...n,
      fx: (n.x - 350) * 0.35 || (idx - filtered.length / 2) * 45,
      fy: -(n.y - 200) * 0.35 || 0,
      fz: LAYER_Z[n.type] ?? 0,
    }));
    const valid = new Set(gNodes.map((n) => n.id));
    const gLinks: ArchGLink[] = edges
      .filter((e) => valid.has(e.from) && valid.has(e.to))
      .map((e) => ({
        ...e,
        source: e.from,
        target: e.to,
        label: e.label || "depends_on",
      }));
    return { nodes: gNodes, links: gLinks };
  }, [nodes, edges, layerFilter]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const nodeThreeObject = useCallback(
    (node: ArchGNode) => {
      const group = new THREE.Group();
      const color = TYPE_COLORS[node.type] ?? "#cbd5e1";
      const isSelected = selectedSet.has(node.id);
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: isSelected ? 0.45 : 0.14,
        roughness: 0.4,
        metalness: 0.3,
      });
      group.add(new THREE.Mesh(geometryForType(node.type), mat));
      if (isSelected) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(9.5, 11, 32),
          new THREE.MeshBasicMaterial({
            color: "#ffffff",
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
      }
      return group;
    },
    [selectedSet],
  );

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", background: "#07090d" }}>
      <div
        style={{
          position: "absolute",
          top: 12,
          left: 16,
          zIndex: 10,
          display: "flex",
          gap: 6,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        {(["all", "frontend", "api", "auth", "backend", "database", "infra", "ai"] as const).map(
          (layer) => (
            <button
              key={layer}
              type="button"
              onClick={() => setLayerFilter(layer)}
              style={{
                padding: "4px 9px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid rgba(255,255,255,0.14)",
                background: layerFilter === layer ? "rgba(255,255,255,0.14)" : "rgba(12,14,18,0.85)",
                color: "#f1f5f9",
                cursor: "pointer",
                textTransform: "uppercase",
              }}
            >
              {layer}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => fgRef.current?.zoomToFit(450, 40)}
          style={{
            padding: "4px 9px",
            fontSize: 11,
            borderRadius: 6,
            border: "1px solid rgba(255,255,255,0.14)",
            background: "rgba(12,14,18,0.85)",
            color: "#cbd5e1",
            cursor: "pointer",
          }}
        >
          Reset Camera
        </button>
        {onSwitch2D && (
          <button
            type="button"
            onClick={onSwitch2D}
            style={{
              padding: "4px 9px",
              fontSize: 11,
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.18)",
              background: "rgba(255,255,255,0.08)",
              color: "#f8fafc",
              cursor: "pointer",
            }}
          >
            2D Canvas
          </button>
        )}
      </div>

      <ForceGraph3D
        ref={fgRef}
        graphData={graphData}
        backgroundColor="#07090d"
        nodeLabel={(n) => `${n.name} (${n.type}) — ${n.description || ""}`}
        nodeThreeObject={nodeThreeObject}
        linkDirectionalArrowLength={4}
        linkDirectionalArrowRelPos={1}
        linkColor={() => "rgba(148, 163, 184, 0.35)"}
        onNodeClick={(node) => {
          onSelectNode(node.id);
          if (fgRef.current && node.x !== undefined && node.y !== undefined && node.z !== undefined) {
            fgRef.current.cameraPosition(
              { x: node.x + 65, y: node.y + 35, z: node.z + 90 },
              { x: node.x, y: node.y, z: node.z },
              550,
            );
          }
        }}
      />
    </div>
  );
}
