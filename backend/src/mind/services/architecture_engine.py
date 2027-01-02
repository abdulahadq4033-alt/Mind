"""Conditional architecture generator and quality validator."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from mind.services.project_classifier import ProjectClassification


@dataclass
class GeneratedNodeSpec:
    """A single node in the generated architecture."""

    key: str
    node_type: str
    category: str
    title: str
    description: str
    position_3d: dict[str, float]
    dimensions_3d: dict[str, float] = field(default_factory=lambda: {"w": 18, "h": 12, "d": 12})
    dependencies: list[str] = field(default_factory=list)
    recommended_tools: list[str] = field(default_factory=list)
    validation_requirements: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass
class ValidationReport:
    """Result of architecture quality validation."""

    valid: bool
    issues: list[str] = field(default_factory=list)
    pruned_keys: list[str] = field(default_factory=list)


class ArchitectureGeneratorService:
    """Generates only components justified by the ProjectClassification."""

    def generate(
        self,
        classification: ProjectClassification,
        *,
        project_name: str,
    ) -> dict[str, Any]:
        """Generate conditional architecture nodes, edges, tasks, and 3D layout."""
        nodes: list[GeneratedNodeSpec] = []
        edges: list[dict[str, str]] = []
        excluded = set(classification.excluded_components)

        def add_node(
            key: str,
            node_type: str,
            category: str,
            title: str,
            description: str,
            x: float,
            y: float,
            z: float,
            tools: list[str] | None = None,
            validations: list[str] | None = None,
        ) -> None:
            nodes.append(
                GeneratedNodeSpec(
                    key=key,
                    node_type=node_type,
                    category=category,
                    title=title,
                    description=description,
                    position_3d={"x": x, "y": y, "z": z},
                    recommended_tools=tools or [],
                    validation_requirements=validations or [],
                )
            )

        def add_edge(src: str, tgt: str, edge_type: str = "depends_on") -> None:
            if src != tgt:
                edges.append({"source": src, "target": tgt, "type": edge_type})

        # Frontend nodes
        if classification.frontend_requirements and "frontend" not in excluded:
            add_node(
                "fe-pages",
                "ui_view",
                "frontend",
                "Pages & Routing",
                f"Client views and navigation for {project_name}.",
                -120,
                40,
                0,
                tools=["mind.get_node_context"],
                validations=["All primary routes render without runtime errors"],
            )
            add_node(
                "fe-components",
                "component",
                "frontend",
                "UI Component System",
                "Reusable UI components, design tokens, and interactive states.",
                -60,
                0,
                30,
                validations=["Responsive layout and accessible controls"],
            )
            add_edge("fe-pages", "fe-components", "depends_on")

            if any("kanban" in r.lower() for r in classification.frontend_requirements):
                add_node(
                    "fe-kanban",
                    "ui_view",
                    "frontend",
                    "Kanban Board & Search",
                    "Status columns, task cards, search, and filtering.",
                    -120,
                    -40,
                    40,
                    validations=["Tasks filter and transition across status columns"],
                )
                add_edge("fe-kanban", "fe-components", "depends_on")

            if any("entity-relationship" in r.lower() for r in classification.frontend_requirements):
                add_node(
                    "fe-erd-canvas",
                    "ui_view",
                    "frontend",
                    "Interactive ERD Canvas",
                    "Visual entity, field, and relationship editor.",
                    -90,
                    -30,
                    40,
                    validations=["Entities and relationships render and connect cleanly"],
                )
                add_edge("fe-erd-canvas", "fe-components", "depends_on")

        # Backend nodes
        if classification.backend_requirements and "backend_services" not in excluded:
            add_node(
                "be-api",
                "api_contract",
                "backend",
                "REST API & Controllers",
                "HTTP endpoints, request validation, and error handling.",
                40,
                20,
                0,
                tools=["mind.get_node_context", "mind.report_implementation_result"],
                validations=["Input validation returns 400/422 on invalid payloads"],
            )
            add_node(
                "be-services",
                "component",
                "backend",
                "Domain Services",
                "Core business logic and service orchestration.",
                40,
                -30,
                20,
                validations=["Unit tests cover domain rules"],
            )
            add_edge("be-api", "be-services", "depends_on")
            if any(n.key == "fe-pages" for n in nodes):
                add_edge("fe-pages", "be-api", "depends_on")

        # Auth nodes
        if classification.auth_requirements and "authentication" not in excluded:
            add_node(
                "auth-core",
                "auth_rule",
                "security",
                "Authentication & JWT",
                "User registration, login, password hashing, and token verification.",
                0,
                60,
                -30,
                tools=["mind.get_node_context", "mind.check_architecture_impact"],
                validations=["Protected routes reject unauthenticated requests with 401"],
            )
            if any(n.key == "be-api" for n in nodes):
                add_edge("be-api", "auth-core", "secures")

        # Database nodes
        if classification.database_requirements and "database" not in excluded:
            db_title = (
                "MongoDB Collections & Schemas"
                if any("mongo" in r.lower() for r in classification.database_requirements)
                else "Database Schema & Persistence"
            )
            add_node(
                "db-schema",
                "data_entity",
                "database",
                db_title,
                "Persistent data models, indexes, and schema validation.",
                110,
                0,
                -20,
                tools=["mind.get_node_context"],
                validations=["Schema constraints and user-scoped queries enforced"],
            )
            if any(n.key == "be-services" for n in nodes):
                add_edge("be-services", "db-schema", "depends_on")
            if any(n.key == "fe-erd-canvas" for n in nodes):
                add_edge("fe-erd-canvas", "db-schema", "depends_on")

        # AI/ML nodes
        if classification.ai_ml_requirements and "ai_ml_pipeline" not in excluded:
            add_node(
                "ml-ingest",
                "component",
                "ai_ml",
                "Data Ingestion & Preprocessing",
                "Data loading, cleaning, and feature/chunk preparation.",
                0,
                -60,
                -40,
            )
            add_node(
                "ml-inference",
                "component",
                "ai_ml",
                "Model Inference & Evaluation",
                "Model execution, prompt/feature evaluation, and quality checks.",
                80,
                -60,
                -40,
            )
            add_edge("ml-inference", "ml-ingest", "depends_on")

        # Deployment nodes (ONLY when requested)
        if classification.deployment_requirements and "cloud_infrastructure" not in excluded:
            add_node(
                "infra-deploy",
                "infrastructure",
                "infrastructure",
                "Deployment & Containers",
                "Container build and environment configuration.",
                140,
                50,
                -60,
            )

        # Testing node
        if classification.testing_requirements:
            add_node(
                "qa-tests",
                "task",
                "testing",
                "Automated Test Suite",
                ", ".join(classification.testing_requirements),
                0,
                -80,
                50,
                validations=["All automated tests pass without skipped assertions"],
            )
            for n in list(nodes):
                if n.key in {"fe-pages", "be-api", "db-schema", "ml-inference"}:
                    add_edge("qa-tests", n.key, "satisfies")

        return {
            "project_name": project_name,
            "category": classification.project_category,
            "nodes": nodes,
            "edges": edges,
        }


class ArchitectureValidatorService:
    """Validates and prunes generated architectures before persistence or display."""

    _EXCLUDED_NODE_TYPES: dict[str, set[str]] = {
        "database": {"data_entity"},
        "authentication": {"auth_rule", "security_control"},
        "cloud_infrastructure": {"infrastructure"},
        "backend_services": {"api_contract"},
    }

    def validate_and_revise(
        self,
        architecture: dict[str, Any],
        classification: ProjectClassification,
    ) -> tuple[dict[str, Any], ValidationReport]:
        """Remove excluded/duplicate nodes, repair edges, and report issues."""
        excluded_types: set[str] = set()
        for ex in classification.excluded_components:
            excluded_types.update(self._EXCLUDED_NODE_TYPES.get(ex, set()))

        seen_keys: set[str] = set()
        kept_nodes: list[GeneratedNodeSpec] = []
        pruned: list[str] = []
        issues: list[str] = []

        for node in architecture.get("nodes", []):
            if node.node_type in excluded_types:
                pruned.append(node.key)
                issues.append(f"Pruned excluded node '{node.key}' ({node.node_type}).")
                continue
            if node.key in seen_keys:
                issues.append(f"Removed duplicate node '{node.key}'.")
                continue
            seen_keys.add(node.key)
            kept_nodes.append(node)

        valid_keys = {n.key for n in kept_nodes}
        kept_edges: list[dict[str, str]] = []
        seen_edges: set[tuple[str, str, str]] = set()
        for edge in architecture.get("edges", []):
            src, tgt, etype = edge["source"], edge["target"], edge["type"]
            if src not in valid_keys or tgt not in valid_keys or src == tgt:
                continue
            sig = (src, tgt, etype)
            if sig not in seen_edges:
                seen_edges.add(sig)
                kept_edges.append(edge)

        revised = {
            **architecture,
            "nodes": kept_nodes,
            "edges": kept_edges,
        }
        return revised, ValidationReport(
            valid=len(kept_nodes) > 0,
            issues=issues,
            pruned_keys=pruned,
        )
