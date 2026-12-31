"use client";

import { useCallback, useMemo, useRef } from "react";
import ForceGraph3D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-3d";
import * as THREE from "three";
import {
  FLOW_NODE_META,
  type FlowEdge,
  type FlowNode,
  type FlowNodeCategory,
} from "@/lib/design/flows";

type GFlowNode = NodeObject<FlowNode> & {
  id: string;
  x?: number;
  y?: number;
  z?: number;
};

type GFlowLink = LinkObject<GFlowNode, FlowEdge> & {
  id: string;
  source: string | GFlowNode;
  target: string | GFlowNode;
  label: string;
};

function createGeometryForCategory(category: FlowNodeCategory): THREE.BufferGeometry {
  switch (category) {
    case "form":
    case "modal":
      return new THREE.OctahedronGeometry(7, 0);
    case "auth":
      return new THREE.CylinderGeometry(5, 5, 11, 6);
    case "success":
    case "notification":
      return new THREE.DodecahedronGeometry(6.5, 0);
    case "error":
      return new THREE.TetrahedronGeometry(7, 0);
    case "page":
      return new THREE.BoxGeometry(11, 8, 4);
    default:
      return new THREE.SphereGeometry(6, 20, 20);
  }
}

export function FlowGraph3DView({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
  width,
  height,
}: {
  nodes: FlowNode[];
  edges: FlowEdge[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  width: number;
  height: number;
}) {
  const fgRef = useRef<ForceGraphMethods<GFlowNode, GFlowLink> | undefined>(undefined);

  const graphData = useMemo(() => {
    const gNodes: GFlowNode[] = nodes.map((n, index) => ({
      ...n,
      fx: (n.x - 360) * 0.45,
      fy: -(n.y - 240) * 0.45,
      fz: ((index % 5) - 2) * 28,
    }));
    const validIds = new Set(gNodes.map((n) => n.id));
    const gLinks: GFlowLink[] = edges
      .filter((e) => validIds.has(e.source) && validIds.has(e.target))
      .map((e) => ({
        ...e,
        source: e.source,
        target: e.target,
        label: e.label || e.type,
      }));
    return { nodes: gNodes, links: gLinks };
  }, [nodes, edges]);

  const nodeThreeObject = useCallback(
    (rawNode: GFlowNode) => {
      const group = new THREE.Group();
      const colorHex = FLOW_NODE_META[rawNode.category]?.color ?? "#7dd3fc";
      const isSelected = rawNode.id === selectedNodeId;
      const geo = createGeometryForCategory(rawNode.category);
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: isSelected ? 0.55 : 0.2,
        roughness: 0.35,
        metalness: 0.25,
      });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);

      if (isSelected) {
        const ringGeo = new THREE.RingGeometry(9.5, 11.2, 32);
        const ringMat = new THREE.MeshBasicMaterial({
          color: "#ffffff",
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
      }
      return group;
    },
    [selectedNodeId],
  );

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      <ForceGraph3D
        ref={fgRef}
        width={Math.max(width, 320)}
        height={Math.max(height, 360)}
        graphData={graphData}
        backgroundColor="#070a0f"
        nodeLabel={(n) => `${n.name} (${FLOW_NODE_META[n.category]?.label ?? n.category})`}
        nodeThreeObject={nodeThreeObject}
        linkDirectionalArrowLength={4.5}
        linkDirectionalArrowRelPos={1}
        linkDirectionalParticles={2}
        linkDirectionalParticleWidth={1.6}
        linkColor={() => "rgba(148, 163, 184, 0.45)"}
        onNodeClick={(node) => {
          onSelectNode(node.id);
          if (fgRef.current && node.x !== undefined && node.y !== undefined && node.z !== undefined) {
            fgRef.current.cameraPosition(
              { x: node.x + 55, y: node.y + 30, z: node.z + 85 },
              { x: node.x, y: node.y, z: node.z },
              600,
            );
          }
        }}
      />
    </div>
  );
}
