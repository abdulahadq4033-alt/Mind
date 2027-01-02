"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph3D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-3d";
import * as THREE from "three";
import { Icon } from "@/components/icon";
import { useAuth } from "@/lib/auth-context";
import {
  infrastructureService,
  type InfraBlueprint,
  type InfraConnection,
  type InfraResource,
} from "@/lib/infrastructure-service";
import type { Project } from "@/lib/types";

type GInfraNode = NodeObject<InfraResource> & {
  id: string;
  x?: number;
  y?: number;
  z?: number;
};

type GInfraLink = LinkObject<GInfraNode, InfraConnection> & {
  id: string;
  source: string | GInfraNode;
  target: string | GInfraNode;
  protocol: string;
  port: number;
  kind: string;
};

const LAYERS = [
  { id: "all", label: "All Topology" },
  { id: "application", label: "Application" },
  { id: "compute", label: "Compute" },
  { id: "data", label: "Data" },
  { id: "networking", label: "Networking" },
  { id: "deployment", label: "CI/CD & Deploy" },
] as const;

const LAYER_COLORS: Record<string, string> = {
  application: "#e2e8f0",
  compute: "#93c5fd",
  data: "#86efac",
  networking: "#fde68a",
  storage: "#c4b5fd",
  deployment: "#fca5a5",
  external: "#cbd5e1",
};

function geometryForInfra(resourceType: string): THREE.BufferGeometry {
  switch (resourceType) {
    case "database_server":
      return new THREE.CylinderGeometry(7, 7, 13, 18);
    case "redis_cache":
      return new THREE.OctahedronGeometry(7.5, 0);
    case "reverse_proxy":
    case "load_balancer":
    case "firewall":
      return new THREE.TorusGeometry(6, 2.2, 10, 22);
    case "cicd_runner":
      return new THREE.ConeGeometry(6.5, 12, 6);
    default:
      return new THREE.BoxGeometry(11, 9, 8);
  }
}

export function InfrastructureWorkspace({
  project,
  onToast,
}: {
  project: Project;
  onToast: (msg: string) => void;
}) {
  const { user } = useAuth();
  const fgRef = useRef<ForceGraphMethods<GInfraNode, GInfraLink> | undefined>(undefined);
  const [blueprint, setBlueprint] = useState<InfraBlueprint | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [layer, setLayer] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [iacOutput, setIacOutput] = useState<{ target: string; content: string } | null>(null);
  const [composeInput, setComposeInput] = useState("");
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError("");
    try {
      const bp = await infrastructureService.getBlueprint(user.id, project.id);
      setBlueprint(bp);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load infrastructure blueprint.");
    } finally {
      setLoading(false);
    }
  }, [user?.id, project.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(
    () => blueprint?.resources.find((r) => r.id === selectedId) ?? null,
    [blueprint, selectedId],
  );

  const graphData = useMemo(() => {
    if (!blueprint) return { nodes: [], links: [] };
    const filtered =
      layer === "all"
        ? blueprint.resources
        : blueprint.resources.filter((r) => r.layer === layer);
    const nodes: GInfraNode[] = filtered.map((r) => ({
      ...r,
      fx: r.position_3d?.x ?? 0,
      fy: r.position_3d?.y ?? 0,
      fz: r.position_3d?.z ?? 0,
    }));
    const valid = new Set(nodes.map((n) => n.id));
    const links: GInfraLink[] = blueprint.connections
      .filter((c) => valid.has(c.source) && valid.has(c.target))
      .map((c) => ({ ...c, source: c.source, target: c.target }));
    return { nodes, links };
  }, [blueprint, layer]);

  const nodeThreeObject = useCallback(
    (node: GInfraNode) => {
      const group = new THREE.Group();
      const color = LAYER_COLORS[node.layer] ?? "#cbd5e1";
      const isSelected = node.id === selectedId;
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: isSelected ? 0.5 : 0.16,
        roughness: 0.35,
        metalness: 0.35,
      });
      group.add(new THREE.Mesh(geometryForInfra(node.resource_type), mat));
      if (isSelected) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(10, 11.8, 32),
          new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.DoubleSide }),
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
      }
      return group;
    },
    [selectedId],
  );

  const handleSaveResource = async (patch: Partial<InfraResource>) => {
    if (!user?.id || !blueprint || !selected) return;
    setBusy(true);
    try {
      const nextResources = blueprint.resources.map((r) =>
        r.id === selected.id ? { ...r, ...patch } : r,
      );
      const updated = await infrastructureService.saveBlueprint(
        user.id,
        project.id,
        nextResources,
        blueprint.connections,
      );
      setBlueprint(updated);
      onToast("Infrastructure component saved.");
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateIac = async (target: "docker-compose" | "nginx" | "env") => {
    if (!user?.id) return;
    setBusy(true);
    try {
      const res = await infrastructureService.generateIac(user.id, project.id, target);
      setIacOutput({ target: res.target, content: res.content });
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "IaC generation failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleParseCompose = async () => {
    if (!user?.id || !composeInput.trim()) return;
    setBusy(true);
    try {
      const updated = await infrastructureService.parseCompose(user.id, project.id, composeInput);
      setBlueprint(updated);
      setShowComposeModal(false);
      setComposeInput("");
      onToast("Parsed docker-compose.yml into 3D infrastructure topology.");
    } catch (cause) {
      onToast(cause instanceof Error ? cause.message : "Could not parse docker-compose.yml.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 32, color: "#cbd5e1" }}>
        Loading 3D Infrastructure Topology…
      </div>
    );
  }

  if (error || !blueprint) {
    return (
      <div style={{ padding: 32, color: "#fca5a5" }}>
        <p>{error || "Infrastructure blueprint unavailable."}</p>
        <button type="button" onClick={() => void load()} className="mws-insp-add">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 330px", width: "100%", height: "100%", background: "#07090d" }}>
      <div style={{ position: "relative", height: "100%", overflow: "hidden" }}>
        <div
          style={{
            position: "absolute",
            top: 12,
            left: 16,
            right: 16,
            zIndex: 10,
            display: "flex",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {LAYERS.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLayer(l.id)}
                style={{
                  padding: "4px 10px",
                  fontSize: 11,
                  borderRadius: 6,
                  border: "1px solid rgba(255,255,255,0.14)",
                  background: layer === l.id ? "rgba(255,255,255,0.15)" : "rgba(12,14,18,0.85)",
                  color: "#f1f5f9",
                  cursor: "pointer",
                }}
              >
                {l.label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              onClick={() => setShowComposeModal((v) => !v)}
              style={{
                padding: "4px 10px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid rgba(255,255,255,0.16)",
                background: "rgba(12,14,18,0.88)",
                color: "#e2e8f0",
                cursor: "pointer",
              }}
            >
              Parse Compose
            </button>
            <button
              type="button"
              onClick={() => fgRef.current?.zoomToFit(450, 40)}
              style={{
                padding: "4px 10px",
                fontSize: 11,
                borderRadius: 6,
                border: "1px solid rgba(255,255,255,0.14)",
                background: "rgba(12,14,18,0.88)",
                color: "#cbd5e1",
                cursor: "pointer",
              }}
            >
              Reset Camera
            </button>
          </div>
        </div>

        {showComposeModal && (
          <div
            style={{
              position: "absolute",
              top: 52,
              right: 16,
              zIndex: 20,
              width: 360,
              background: "#0d1016",
              border: "1px solid rgba(255,255,255,0.16)",
              borderRadius: 10,
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <span className="mono-label">PARSE DOCKER-COMPOSE.YML</span>
            <textarea
              className="mws-textarea"
              rows={7}
              placeholder={"services:\n  api:\n    image: node:20\n    ports:\n      - \"8000:8000\""}
              value={composeInput}
              onChange={(e) => setComposeInput(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="mws-insp-add" disabled={busy || !composeInput.trim()} onClick={handleParseCompose}>
                Parse & Apply
              </button>
              <button type="button" className="mws-text-action" onClick={() => setShowComposeModal(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <ForceGraph3D
          ref={fgRef}
          graphData={graphData}
          backgroundColor="#07090d"
          nodeLabel={(n) => `${n.name} · ${n.provider} [${n.status}]`}
          nodeThreeObject={nodeThreeObject}
          linkLabel={(l) => `${l.protocol}${l.port ? ` :${l.port}` : ""}`}
          linkDirectionalArrowLength={4.5}
          linkDirectionalArrowRelPos={1}
          linkDirectionalParticles={2}
          linkDirectionalParticleWidth={1.6}
          linkColor={() => "rgba(148, 163, 184, 0.45)"}
          onNodeClick={(node) => {
            setSelectedId(node.id);
            if (fgRef.current && node.x !== undefined && node.y !== undefined && node.z !== undefined) {
              fgRef.current.cameraPosition(
                { x: node.x + 65, y: node.y + 35, z: node.z + 95 },
                { x: node.x, y: node.y, z: node.z },
                550,
              );
            }
          }}
        />
      </div>

      <aside
        style={{
          borderLeft: "1px solid rgba(255,255,255,0.1)",
          background: "#0b0d12",
          padding: 16,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
        aria-label="Infrastructure inspector"
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="mono-label">INFRASTRUCTURE OPS</span>
          <span style={{ fontSize: 11, opacity: 0.7 }}>{blueprint.resources.length} nodes</span>
        </div>

        {blueprint.analysis.single_points_of_failure.length > 0 && (
          <div style={{ fontSize: 11.5, padding: 8, borderRadius: 6, border: "1px solid rgba(251,191,36,0.3)", background: "rgba(251,191,36,0.06)" }}>
            <strong>SPOF Watch:</strong>{" "}
            {blueprint.analysis.single_points_of_failure.map((s) => `${s.name} (${s.in_degree} inbound)`).join(", ")}
          </div>
        )}

        {selected ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="mono-label" style={{ fontSize: 10 }}>
              {selected.resource_type.toUpperCase()} · {selected.layer.toUpperCase()}
            </span>
            <input
              className="mws-input"
              value={selected.name}
              onChange={(e) =>
                setBlueprint((prev) =>
                  prev
                    ? {
                        ...prev,
                        resources: prev.resources.map((r) =>
                          r.id === selected.id ? { ...r, name: e.target.value } : r,
                        ),
                      }
                    : prev,
                )
              }
            />
            <input
              className="mws-input"
              value={selected.provider}
              placeholder="Provider"
              onChange={(e) =>
                setBlueprint((prev) =>
                  prev
                    ? {
                        ...prev,
                        resources: prev.resources.map((r) =>
                          r.id === selected.id ? { ...r, provider: e.target.value } : r,
                        ),
                      }
                    : prev,
                )
              }
            />
            <select
              className="mws-input"
              value={selected.status}
              onChange={(e) => void handleSaveResource({ status: e.target.value })}
            >
              <option value="proposed">Proposed</option>
              <option value="configured">Configured</option>
              <option value="connected">Connected</option>
              <option value="verified">Verified</option>
            </select>
            <textarea
              className="mws-textarea"
              rows={3}
              value={selected.description}
              onChange={(e) =>
                setBlueprint((prev) =>
                  prev
                    ? {
                        ...prev,
                        resources: prev.resources.map((r) =>
                          r.id === selected.id ? { ...r, description: e.target.value } : r,
                        ),
                      }
                    : prev,
                )
              }
            />
            <p style={{ fontSize: 11, opacity: 0.78, margin: 0 }}>
              <strong>Security:</strong> {selected.security_notes || "None"}
            </p>
            <p style={{ fontSize: 11, opacity: 0.78, margin: 0 }}>
              <strong>Env Vars:</strong> {selected.env_vars.length ? selected.env_vars.join(", ") : "None"}
            </p>
            <button
              type="button"
              className="mws-insp-add"
              disabled={busy}
              onClick={() =>
                void handleSaveResource({
                  name: selected.name,
                  provider: selected.provider,
                  description: selected.description,
                })
              }
            >
              Save Component
            </button>
          </div>
        ) : (
          <p style={{ fontSize: 12, opacity: 0.75, margin: 0 }}>
            Select a 3D infrastructure resource to inspect or edit its configuration, environment variables, and security notes.
          </p>
        )}

        <div style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="mono-label">GENERATE IAC CONFIG</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="mws-insp-add" disabled={busy} onClick={() => void handleGenerateIac("docker-compose")}>
              docker-compose.yml
            </button>
            <button type="button" className="mws-insp-add" disabled={busy} onClick={() => void handleGenerateIac("nginx")}>
              nginx.conf
            </button>
            <button type="button" className="mws-insp-add" disabled={busy} onClick={() => void handleGenerateIac("env")}>
              .env.example
            </button>
          </div>
          {iacOutput && (
            <pre
              style={{
                marginTop: 6,
                padding: 10,
                borderRadius: 8,
                background: "#06080b",
                border: "1px solid rgba(255,255,255,0.1)",
                fontSize: 11,
                overflowX: "auto",
                color: "#cbd5e1",
              }}
            >
              <code>{iacOutput.content}</code>
            </pre>
          )}
        </div>
      </aside>
    </div>
  );
}
