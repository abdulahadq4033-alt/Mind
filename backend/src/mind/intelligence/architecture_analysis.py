"""Deterministic dependency graph and architecture findings analyzer using NetworkX."""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any

import networkx as nx
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError
from mind.repositories.models import ArchitectureFinding, IndexedFile
from mind.repositories.projects import ProjectRepository


def _resolve_import_targets(
    importer_path: str,
    raw_imports: list[str],
    known_paths: set[str],
) -> list[str]:
    """Match import strings against indexed project file paths deterministically."""
    targets: list[str] = []
    stem_map: dict[str, str] = {}
    for p in known_paths:
        no_ext = p.rsplit(".", 1)[0]
        stem_map[no_ext] = p
        stem_map[no_ext.replace("/", ".")] = p
        stem_map[Path(p).stem] = p

    for imp in raw_imports:
        tokens = re.findall(r"[A-Za-z0-9_./-]+", imp)
        for tok in tokens:
            cleaned = tok.lstrip("./")
            if cleaned in stem_map and stem_map[cleaned] != importer_path:
                targets.append(stem_map[cleaned])
    return sorted(set(targets))


class CodeArchitectureAnalyzer:
    """Builds a NetworkX dependency graph from indexed files and detects findings."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)

    def analyze(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> dict[str, Any]:
        """Run deterministic dependency & coupling analysis and persist findings."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        files = list(
            self._session.scalars(select(IndexedFile).where(IndexedFile.project_id == project_id))
        )
        known_paths = {f.file_path for f in files}
        graph = nx.DiGraph()
        for f in files:
            graph.add_node(f.file_path, language=f.language, line_count=f.line_count)

        edges: list[dict[str, str]] = []
        for f in files:
            for target in _resolve_import_targets(f.file_path, list(f.imports), known_paths):
                graph.add_edge(f.file_path, target)
                edges.append({"source": f.file_path, "target": target})

        self._session.execute(
            delete(ArchitectureFinding).where(ArchitectureFinding.project_id == project_id)
        )

        findings: list[ArchitectureFinding] = []
        cycles = [list(c) for c in nx.simple_cycles(graph)]
        for cycle in cycles[:20]:
            findings.append(
                ArchitectureFinding(
                    project_id=project_id,
                    component=" -> ".join(cycle),
                    finding_type="circular_dependency",
                    severity="warning",
                    description=f"Circular module dependency detected across {len(cycle)} files.",
                    evidence={"cycle": cycle},
                    detection_method="networkx_simple_cycles",
                    certainty="confirmed",
                )
            )

        for node in sorted(graph.nodes()):
            out_deg = graph.out_degree(node)
            in_deg = graph.in_degree(node)
            if out_deg >= 8:
                findings.append(
                    ArchitectureFinding(
                        project_id=project_id,
                        component=node,
                        finding_type="high_fan_out",
                        severity="info",
                        description=f"Module '{node}' has {out_deg} outgoing internal dependencies.",
                        evidence={"out_degree": out_deg, "in_degree": in_deg},
                        detection_method="networkx_degree_threshold",
                        certainty="heuristic",
                    )
                )
            if in_deg >= 8:
                findings.append(
                    ArchitectureFinding(
                        project_id=project_id,
                        component=node,
                        finding_type="high_fan_in_hub",
                        severity="info",
                        description=f"Module '{node}' is depended on by {in_deg} modules.",
                        evidence={"in_degree": in_deg, "out_degree": out_deg},
                        detection_method="networkx_degree_threshold",
                        certainty="heuristic",
                    )
                )

        self._session.add_all(findings)
        self._session.commit()

        return {
            "project_id": str(project_id),
            "node_count": graph.number_of_nodes(),
            "edge_count": graph.number_of_edges(),
            "cycles": cycles,
            "edges": edges,
            "findings": [
                {
                    "component": f.component,
                    "finding_type": f.finding_type,
                    "severity": f.severity,
                    "description": f.description,
                    "evidence": f.evidence,
                    "detection_method": f.detection_method,
                    "certainty": f.certainty,
                }
                for f in findings
            ],
        }
