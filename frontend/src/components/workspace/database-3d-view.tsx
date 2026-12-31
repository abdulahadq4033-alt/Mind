"use client";

import { useCallback, useMemo, useRef } from "react";
import ForceGraph3D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-3d";
import * as THREE from "three";
import type { DatabaseSchema, SchemaRelationship, SchemaTable } from "@/lib/types";

type DbGNode = NodeObject<SchemaTable> & {
  id: string;
  x?: number;
  y?: number;
  z?: number;
};

type DbGLink = LinkObject<DbGNode, SchemaRelationship> & {
  id: string;
  source: string | DbGNode;
  target: string | DbGNode;
  cardinality: string;
};

export function Database3DView({
  schema,
  selectedTableId,
  onSelectTable,
  onSwitch2D,
}: {
  schema: DatabaseSchema;
  selectedTableId: string | null;
  onSelectTable: (tableId: string) => void;
  onSwitch2D?: () => void;
}) {
  const fgRef = useRef<ForceGraphMethods<DbGNode, DbGLink> | undefined>(undefined);

  const graphData = useMemo(() => {
    const gNodes: DbGNode[] = schema.tables.map((t, idx) => ({
      ...t,
      fx: (t.x - 300) * 0.35 || (idx % 3 - 1) * 75,
      fy: -(t.y - 200) * 0.35 || 0,
      fz: Math.floor(idx / 3) * -45,
    }));
    const valid = new Set(gNodes.map((n) => n.id));
    const gLinks: DbGLink[] = schema.relationships
      .filter((r) => valid.has(r.parentTableId) && valid.has(r.childTableId))
      .map((r) => ({
        ...r,
        source: r.parentTableId,
        target: r.childTableId,
        cardinality: r.cardinality || "1:N",
      }));
    return { nodes: gNodes, links: gLinks };
  }, [schema]);

  const nodeThreeObject = useCallback(
    (table: DbGNode) => {
      const group = new THREE.Group();
      const isSelected = table.id === selectedTableId;
      const height = Math.max(8, Math.min(20, 6 + table.columns.length * 1.4));
      const geo = new THREE.CylinderGeometry(8, 8, height, 20);
      const mat = new THREE.MeshStandardMaterial({
        color: isSelected ? "#e2e8f0" : "#94a3b8",
        emissive: isSelected ? "#94a3b8" : "#334155",
        emissiveIntensity: isSelected ? 0.5 : 0.18,
        roughness: 0.35,
        metalness: 0.35,
      });
      group.add(new THREE.Mesh(geo, mat));
      if (isSelected) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(10.5, 12, 32),
          new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.DoubleSide }),
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
      }
      return group;
    },
    [selectedTableId],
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
          gap: 8,
          alignItems: "center",
        }}
      >
        <span className="mono-label" style={{ fontSize: 11 }}>
          3D SCHEMA TOPOLOGY · {schema.tables.length} TABLES · {schema.relationships.length} RELATIONS
        </span>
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
            2D Schema Editor
          </button>
        )}
      </div>

      <ForceGraph3D
        ref={fgRef}
        graphData={graphData}
        backgroundColor="#07090d"
        nodeLabel={(t) => `${t.name} (${t.columns.length} columns)`}
        nodeThreeObject={nodeThreeObject}
        linkLabel={(l) => `Relationship (${l.cardinality})`}
        linkDirectionalArrowLength={4.5}
        linkDirectionalArrowRelPos={1}
        linkDirectionalParticles={2}
        linkDirectionalParticleWidth={1.5}
        linkColor={() => "rgba(148, 163, 184, 0.45)"}
        onNodeClick={(node) => {
          onSelectTable(node.id);
          if (fgRef.current && node.x !== undefined && node.y !== undefined && node.z !== undefined) {
            fgRef.current.cameraPosition(
              { x: node.x + 60, y: node.y + 35, z: node.z + 85 },
              { x: node.x, y: node.y, z: node.z },
              550,
            );
          }
        }}
      />
    </div>
  );
}
