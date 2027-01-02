"""Research-driven workspace engine with PostgreSQL caching and GitHub provenance."""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy.orm import Session

from mind.config import get_settings
from mind.repositories.context_registry import ContextRegistryRepository
from mind.services.architecture_engine import (
    ArchitectureGeneratorService,
    ArchitectureValidatorService,
)
from mind.services.project_classifier import ProjectClassification, ProjectClassifierService

_REFERENCE_REPOSITORIES: dict[str, list[dict[str, Any]]] = {
    "database_application": [
        {
            "name": "drawdb-io/drawdb",
            "url": "https://github.com/drawdb-io/drawdb",
            "license": "MIT",
            "relevant_paths": ["src/components/EditorCanvas", "src/data/datatypes.js"],
            "patterns": ["Entity-relationship canvas", "SQL/DDL export", "Table & field inspector"],
            "source": "curated_reference",
        },
        {
            "name": "xyflow/xyflow",
            "url": "https://github.com/xyflow/xyflow",
            "license": "MIT",
            "relevant_paths": ["packages/react/src"],
            "patterns": ["Node-based graph editor", "Custom handles & edge routing"],
            "source": "curated_reference",
        },
    ],
    "automation_tool": [
        {
            "name": "n8n-io/n8n",
            "url": "https://github.com/n8n-io/n8n",
            "license": "Sustainable Use License",
            "relevant_paths": ["packages/workflow", "packages/editor-ui"],
            "patterns": ["Trigger-action DAG execution", "Node parameter inspector"],
            "source": "curated_reference",
        },
        {
            "name": "xyflow/xyflow",
            "url": "https://github.com/xyflow/xyflow",
            "license": "MIT",
            "relevant_paths": ["packages/react/src"],
            "patterns": ["Interactive node canvas", "Minimap & viewport controls"],
            "source": "curated_reference",
        },
    ],
    "frontend_application": [
        {
            "name": "excalidraw/excalidraw",
            "url": "https://github.com/excalidraw/excalidraw",
            "license": "MIT",
            "relevant_paths": ["packages/excalidraw"],
            "patterns": ["Component state isolation", "Responsive canvas interactions"],
            "source": "curated_reference",
        },
    ],
    "mern_application": [
        {
            "name": "xyflow/xyflow",
            "url": "https://github.com/xyflow/xyflow",
            "license": "MIT",
            "relevant_paths": ["packages/react/src"],
            "patterns": ["Modular React state & component boundaries"],
            "source": "curated_reference",
        },
    ],
}


class WorkspaceResearchService:
    """Runs selective, cached repository research and builds a Workspace Specification."""

    def __init__(self, session: Session | None = None) -> None:
        self._session = session
        self._repo = ContextRegistryRepository(session) if session is not None else None
        self._classifier = ProjectClassifierService()
        self._generator = ArchitectureGeneratorService()
        self._validator = ArchitectureValidatorService()

    def build_research_queries(self, classification: ProjectClassification) -> list[str]:
        """Generate targeted GitHub search queries from project classification."""
        queries: list[str] = []
        cat = classification.project_category
        if cat == "database_application":
            queries.append("database schema diagramming erd react")
        elif cat == "mern_application":
            queries.append("mern task management jwt express mongodb react")
        elif cat in {"ai_ml_application", "rag_application"}:
            queries.append("rag pipeline fastapi vector retrieval")
        elif cat == "automation_tool":
            queries.append("node workflow automation builder")
        elif cat == "frontend_application":
            queries.append("react portfolio design system")
        else:
            stack_hint = " ".join(classification.required_stack[:3])
            queries.append(f"{cat.replace('_', ' ')} {stack_hint}".strip())
        return queries[:2]

    def _fetch_github_repos(self, query: str) -> list[dict[str, Any]]:
        """Query GitHub Search API selectively with short timeout; return [] on failure."""
        settings = get_settings()
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "Mind-Research-Agent",
        }
        if settings.github_token:
            headers["Authorization"] = f"Bearer {settings.github_token}"
        try:
            with httpx.Client(timeout=4.0) as client:
                resp = client.get(
                    "https://api.github.com/search/repositories",
                    params={"q": query, "sort": "stars", "order": "desc", "per_page": 3},
                    headers=headers,
                )
            if resp.status_code != 200:
                return []
            items = resp.json().get("items", [])
            results: list[dict[str, Any]] = []
            for item in items[:3]:
                lic = item.get("license") or {}
                results.append(
                    {
                        "name": item.get("full_name"),
                        "url": item.get("html_url"),
                        "license": lic.get("spdx_id") if isinstance(lic, dict) else None,
                        "description": item.get("description"),
                        "stars": item.get("stargazers_count", 0),
                        "source": "github_api",
                    }
                )
            return results
        except Exception:
            return []

    def research(
        self,
        classification: ProjectClassification,
        *,
        enable_live_github: bool = True,
    ) -> dict[str, Any]:
        """Return cached or freshly researched repository references & patterns."""
        queries = self.build_research_queries(classification)
        cache_key = hashlib.sha256(
            f"{classification.project_category}:{'|'.join(queries)}".encode()
        ).hexdigest()

        if self._repo is not None:
            cached = self._repo.get_research_cache(cache_key=cache_key)
            if cached is not None:
                return {**dict(cached.payload), "cached": True}

        references: list[dict[str, Any]] = list(
            _REFERENCE_REPOSITORIES.get(classification.project_category, [])
        )
        if enable_live_github:
            for query in queries:
                for repo in self._fetch_github_repos(query):
                    if not any(r.get("url") == repo.get("url") for r in references):
                        references.append(repo)

        payload: dict[str, Any] = {
            "queries": queries,
            "references": references[:6],
            "cached": False,
        }
        if self._repo is not None and self._session is not None:
            self._repo.upsert_research_cache(
                cache_key=cache_key,
                category=classification.project_category,
                payload=payload,
                expires_at=datetime.now(UTC) + timedelta(hours=24),
            )
            self._session.commit()
        return payload

    def generate_workspace_specification(
        self,
        *,
        description: str,
        project_name: str = "New Project",
        enable_live_github: bool = True,
    ) -> dict[str, Any]:
        """Run full Phase 1+2 pipeline: classify -> research -> generate -> validate."""
        classification = self._classifier.classify(description, name=project_name)
        research_result = self.research(classification, enable_live_github=enable_live_github)
        raw_arch = self._generator.generate(classification, project_name=project_name)
        validated_arch, validation = self._validator.validate_and_revise(raw_arch, classification)

        nodes_payload = [
            {
                "key": n.key,
                "node_type": n.node_type,
                "category": n.category,
                "title": n.title,
                "description": n.description,
                "position_3d": n.position_3d,
                "dimensions_3d": n.dimensions_3d,
                "recommended_tools": n.recommended_tools,
                "validation_requirements": n.validation_requirements,
            }
            for n in validated_arch["nodes"]
        ]

        return {
            "workspace_type": classification.project_category,
            "classification": classification.to_dict(),
            "layout_configuration": {
                "mode": "3d_layered_graph",
                "spacing": 80,
            },
            "nodes": nodes_payload,
            "dependencies": validated_arch["edges"],
            "repository_references": research_result["references"],
            "implementation_order": [n["key"] for n in nodes_payload],
            "validation": {
                "valid": validation.valid,
                "issues": validation.issues,
                "pruned_keys": validation.pruned_keys,
            },
            "research_provenance": {
                "queries": research_result["queries"],
                "cached": research_result["cached"],
            },
        }
