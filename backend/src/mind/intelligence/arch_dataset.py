"""Custom repository architecture graph dataset exporter for future GNN research."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError
from mind.intelligence.architecture_analysis import _resolve_import_targets
from mind.intelligence.datasets import DatasetRegistryService
from mind.repositories.models import Edge, IndexedFile, Node
from mind.repositories.projects import ProjectRepository

_DATASET_DIR = Path(__file__).resolve().parents[3] / ".mind_datasets"


class ArchitectureDatasetExporter:
    """Exports structured project architecture graphs (nodes, edges, metadata) as JSONL."""

    def __init__(self, session: Session, *, output_dir: Path | None = None) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._datasets = DatasetRegistryService(session)
        self._dir = output_dir or _DATASET_DIR

    def export_project_graph(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> dict[str, Any]:
        """Build a structured graph record from indexed files and PCG nodes/edges."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        files = list(
            self._session.scalars(select(IndexedFile).where(IndexedFile.project_id == project_id))
        )
        pcg_nodes = list(
            self._session.scalars(select(Node).where(Node.project_id == project_id))
        )
        pcg_edges = list(
            self._session.scalars(select(Edge).where(Edge.project_id == project_id))
        )

        nodes: list[dict[str, Any]] = []
        edges: list[dict[str, str]] = []
        known_paths = {f.file_path for f in files}

        for f in files:
            nodes.append(
                {
                    "id": f"file:{f.file_path}",
                    "type": "module",
                    "language": f.language,
                    "metadata": {
                        "line_count": f.line_count,
                        "symbol_count": len(f.symbols),
                        "import_count": len(f.imports),
                    },
                }
            )
            for tgt in _resolve_import_targets(f.file_path, list(f.imports), known_paths):
                edges.append(
                    {
                        "source": f"file:{f.file_path}",
                        "target": f"file:{tgt}",
                        "type": "imports",
                    }
                )

        pcg_id_to_key = {n.id: n.key for n in pcg_nodes}
        for n in pcg_nodes:
            nodes.append(
                {
                    "id": f"pcg:{n.key}",
                    "type": n.type,
                    "language": "architecture",
                    "metadata": {"status": n.status, "provenance": n.provenance},
                }
            )
        for e in pcg_edges:
            src_key = pcg_id_to_key.get(e.source_id)
            tgt_key = pcg_id_to_key.get(e.target_id)
            if src_key and tgt_key:
                edges.append(
                    {
                        "source": f"pcg:{src_key}",
                        "target": f"pcg:{tgt_key}",
                        "type": e.type,
                    }
                )

        record = {
            "project_id": str(project_id),
            "project_name": project.name,
            "languages": sorted({f.language for f in files}),
            "nodes": nodes,
            "edges": edges,
        }

        self._dir.mkdir(parents=True, exist_ok=True)
        out_path = self._dir / "custom_architecture_graphs.jsonl"
        with out_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record) + "\n")

        self._datasets.ensure_catalog_seeded()
        self._datasets.update_status(
            slug="custom_architecture_graph",
            download_status="local_generated",
            processing_status="processed",
            record_count=len(nodes),
            extra_metadata={"last_export_path": str(out_path)},
        )

        return {
            "project_id": str(project_id),
            "node_count": len(nodes),
            "edge_count": len(edges),
            "output_path": str(out_path),
            "gnn_trained": False,
        }
