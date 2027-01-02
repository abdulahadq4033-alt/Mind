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
        keys: set[str] = set()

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
            metadata: dict[str, Any] | None = None,
        ) -> None:
            if key in keys:
                return
            keys.add(key)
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
                    metadata=metadata or {},
                )
            )

        def add_edge(src: str, tgt: str, edge_type: str = "depends_on") -> None:
            if src == tgt or src not in keys or tgt not in keys:
                return
            if any(
                e["source"] == src and e["target"] == tgt and e["type"] == edge_type for e in edges
            ):
                return
            edges.append({"source": src, "target": tgt, "type": edge_type})

        def has_feature(fragment: str) -> bool:
            return any(fragment.lower() in feature.lower() for feature in classification.features)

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
            if any(
                "entity-relationship" in r.lower() for r in classification.frontend_requirements
            ):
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
            title = (
                "Authentication & RBAC"
                if any("role" in r.lower() for r in classification.auth_requirements)
                else "Authentication & JWT"
            )
            add_node(
                "auth-core",
                "auth_rule",
                "security",
                title,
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

        # RAG pipeline
        if classification.wants_rag:
            add_node(
                "rag-ingest",
                "component",
                "ai_ml",
                "Document Ingestion & Processing",
                "Upload, parse, split, and normalise source documents while keeping source references.",
                0,
                -100,
                -40,
                validations=["Supported document formats are parsed into retrievable chunks"],
            )
            add_node(
                "rag-embedding",
                "component",
                "ai_ml",
                "Embedding & Indexing",
                "Create vector embeddings for chunks and write them to the vector index.",
                60,
                -100,
                -40,
                validations=["Every indexed chunk stores source document and location metadata"],
            )
            add_node(
                "rag-vector",
                "component",
                "ai_ml",
                "Vector Store & Retrieval",
                "Store embeddings and retrieve relevant chunks with similarity search and reranking.",
                120,
                -70,
                -40,
                validations=["Retrieval returns bounded results with source references"],
            )
            add_node(
                "rag-llm",
                "component",
                "ai_ml",
                "Grounded LLM Generation",
                "Answer queries using retrieved context only, with citations and clear fallback.",
                120,
                -120,
                -60,
                validations=["Answers cite sources and refuse when context is insufficient"],
            )
            add_node(
                "rag-eval",
                "component",
                "testing",
                "RAG Evaluation & Guardrails",
                "Evaluation set, groundedness checks, and regression scoring for retrieval and answers.",
                60,
                -140,
                20,
                validations=["Evaluation reports retrieval hits and grounded answer accuracy"],
            )
            add_edge("rag-embedding", "rag-ingest", "depends_on")
            add_edge("rag-vector", "rag-embedding", "depends_on")
            add_edge("rag-llm", "rag-vector", "depends_on")
            add_edge("rag-eval", "rag-llm", "satisfies")
            if "be-services" in keys:
                add_edge("be-services", "rag-vector", "depends_on")
                add_edge("be-services", "rag-llm", "depends_on")
            if "db-schema" in keys:
                add_edge("rag-vector", "db-schema", "depends_on")
            if "fe-pages" in keys:
                add_edge("fe-pages", "rag-llm", "depends_on")

        # Computer vision / deep learning pipeline
        if classification.wants_cv:
            add_node(
                "cv-dataset",
                "component",
                "ai_ml",
                "Dataset Management",
                "Ingest, label, version, and split image datasets with provenance.",
                -20,
                -100,
                -40,
                metadata={"framework": "PyTorch"},
            )
            add_node(
                "cv-preprocess",
                "component",
                "ai_ml",
                "Image Preprocessing",
                "Decode, resize, augment, and normalise images before training or inference.",
                40,
                -100,
                -40,
            )
            add_node(
                "cv-model",
                "component",
                "ai_ml",
                "Vision Model Architecture",
                "Select and configure the CNN or transformer vision model for the task.",
                100,
                -80,
                -40,
                metadata={"framework": "PyTorch"},
            )
            add_node(
                "cv-training",
                "component",
                "ai_ml",
                "Training & Fine-Tuning Pipeline",
                "Run reproducible training jobs with checkpoints and metric logging.",
                100,
                -130,
                -20,
            )
            add_node(
                "cv-evaluation",
                "component",
                "ai_ml",
                "Model Evaluation",
                "Evaluate accuracy, precision/recall, and error slices on held-out data.",
                40,
                -150,
                20,
            )
            add_node(
                "cv-inference",
                "component",
                "ai_ml",
                "Vision Inference Service",
                "Serve trained model predictions with input validation and error handling.",
                150,
                -20,
                0,
            )
            add_edge("cv-preprocess", "cv-dataset", "depends_on")
            add_edge("cv-training", "cv-preprocess", "depends_on")
            add_edge("cv-training", "cv-model", "depends_on")
            add_edge("cv-evaluation", "cv-training", "satisfies")
            add_edge("cv-inference", "cv-model", "depends_on")
            if "be-services" in keys:
                add_edge("be-services", "cv-inference", "depends_on")
            if "db-schema" in keys:
                add_edge("cv-dataset", "db-schema", "depends_on")
                add_edge("cv-inference", "db-schema", "depends_on")

        # General ML pipeline (tabular / classical)
        if classification.wants_ml and not classification.wants_cv:
            add_node(
                "ml-ingest",
                "component",
                "ai_ml",
                "Data Ingestion & Feature Engineering",
                "Load datasets, validate columns, and build features for training.",
                0,
                -100,
                -40,
            )
            add_node(
                "ml-training",
                "component",
                "ai_ml",
                "Model Training & Selection",
                "Train candidate models, compare validation metrics, and select the best.",
                70,
                -110,
                -40,
                metadata={"frameworks": ["scikit-learn", "XGBoost"]},
            )
            add_node(
                "ml-inference",
                "component",
                "ai_ml",
                "Model Inference & Evaluation",
                "Serve persisted models and report evaluation metrics honestly.",
                120,
                -70,
                -20,
            )
            add_node(
                "ml-registry",
                "component",
                "ai_ml",
                "Model Registry",
                "Track model versions, feature schema, metrics, and artifact locations.",
                70,
                -150,
                20,
            )
            add_edge("ml-training", "ml-ingest", "depends_on")
            add_edge("ml-inference", "ml-training", "depends_on")
            add_edge("ml-inference", "ml-registry", "depends_on")
            if "be-services" in keys:
                add_edge("be-services", "ml-inference", "depends_on")
            if "db-schema" in keys:
                add_edge("ml-training", "db-schema", "depends_on")

        # Generic AI application nodes (no specialised pipeline category)
        if (
            classification.wants_ai_ml
            and not classification.wants_rag
            and not classification.wants_cv
            and not classification.wants_ml
            and "ai_ml_pipeline" not in excluded
        ):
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

        # IoT pipeline
        if classification.wants_iot:
            add_node(
                "iot-device",
                "component",
                "iot",
                "Device Firmware & Sensors",
                "Embedded firmware that publishes sensor readings over MQTT.",
                -40,
                -100,
                -40,
                metadata={"protocol": "MQTT"},
            )
            add_node(
                "iot-gateway",
                "component",
                "integrations",
                "MQTT Gateway",
                "Authenticated broker and topic routing for device connections.",
                20,
                -100,
                -30,
            )
            add_node(
                "iot-ingest",
                "component",
                "backend",
                "Telemetry Ingestion",
                "Validate, normalise, and persist device telemetry and device state.",
                80,
                -90,
                -20,
            )
            add_node(
                "iot-store",
                "data_entity",
                "database",
                "Time-Series Telemetry Store",
                "Time-series storage with retention policies for sensor readings.",
                140,
                -70,
                -10,
            )
            add_node(
                "iot-rules",
                "component",
                "backend",
                "Alert Rules Engine",
                "Evaluate thresholds and raise alerts when telemetry crosses limits.",
                140,
                -120,
                10,
            )
            add_edge("iot-gateway", "iot-device", "depends_on")
            add_edge("iot-ingest", "iot-gateway", "depends_on")
            add_edge("iot-ingest", "iot-store", "depends_on")
            add_edge("iot-rules", "iot-ingest", "depends_on")
            if "be-services" in keys:
                add_edge("be-services", "iot-ingest", "depends_on")
            if "fe-pages" in keys:
                add_edge("fe-pages", "iot-rules", "depends_on")

        # Real-time collaborative application
        if classification.wants_realtime:
            add_node(
                "rt-gateway",
                "component",
                "backend",
                "WebSocket Gateway",
                "Authenticated persistent connections with room/channel routing.",
                40,
                80,
                -10,
                metadata={"protocol": "WebSocket"},
            )
            add_node(
                "rt-presence",
                "component",
                "backend",
                "Presence & Session State",
                "Track active users, cursors, and ephemeral session state.",
                100,
                70,
                -20,
            )
            add_node(
                "rt-sync",
                "component",
                "backend",
                "Shared State Synchronisation",
                "Apply ordered document updates and resolve concurrent edits.",
                100,
                120,
                -10,
            )
            add_node(
                "rt-store",
                "data_entity",
                "database",
                "Board & Event History",
                "Persist boards, snapshots, and ordered operation history.",
                150,
                100,
                0,
            )
            add_edge("rt-gateway", "rt-presence", "depends_on")
            add_edge("rt-sync", "rt-gateway", "depends_on")
            add_edge("rt-sync", "rt-store", "depends_on")
            if "fe-pages" in keys:
                add_node(
                    "rt-client",
                    "ui_view",
                    "frontend",
                    "Collaborative Workspace UI",
                    "Shared canvas with live cursors, presence indicators, and reconnection handling.",
                    -120,
                    -80,
                    40,
                )
                add_edge("rt-client", "fe-components", "depends_on")
                add_edge("rt-client", "rt-gateway", "depends_on")
            if "be-services" in keys:
                add_edge("be-services", "rt-sync", "depends_on")

        # Data-intensive pipeline
        if classification.wants_data_intensive:
            add_node(
                "data-ingest",
                "component",
                "data",
                "Batch & Stream Ingestion",
                "Ingest records from files or event streams with schema validation.",
                -40,
                -100,
                -40,
            )
            add_node(
                "data-transform",
                "component",
                "data",
                "Transformation & Modelling",
                "Clean, transform, and model datasets for analytics consumption.",
                40,
                -110,
                -30,
            )
            add_node(
                "data-orchestrator",
                "component",
                "data",
                "Pipeline Orchestration",
                "Schedule and monitor pipeline runs with retries and dependency ordering.",
                40,
                -160,
                0,
            )
            add_node(
                "data-warehouse",
                "data_entity",
                "database",
                "Analytics Warehouse",
                "Serve analytical queries over curated datasets with partitioning.",
                120,
                -90,
                -10,
            )
            add_node(
                "data-quality",
                "component",
                "testing",
                "Data Quality Checks",
                "Validate freshness, completeness, and schema drift on each run.",
                120,
                -140,
                20,
            )
            add_edge("data-transform", "data-ingest", "depends_on")
            add_edge("data-orchestrator", "data-transform", "depends_on")
            add_edge("data-warehouse", "data-transform", "depends_on")
            add_edge("data-quality", "data-transform", "satisfies")
            if "be-services" in keys:
                add_edge("be-services", "data-warehouse", "depends_on")
            if "fe-pages" in keys:
                add_edge("fe-pages", "data-warehouse", "depends_on")

        # Feature-driven supporting nodes
        if has_feature("notification") and "backend_services" not in excluded:
            add_node(
                "be-notifications",
                "component",
                "backend",
                "Notification Service",
                "Deliver in-app or email notifications through queued, retry-safe handlers.",
                80,
                90,
                10,
            )
            if "be-services" in keys:
                add_edge("be-services", "be-notifications", "depends_on")
            if "real-time notification" in " ".join(classification.features).lower():
                add_node(
                    "rt-gateway",
                    "component",
                    "backend",
                    "WebSocket Gateway",
                    "Authenticated real-time notification channel with reconnection support.",
                    40,
                    80,
                    -10,
                    metadata={"protocol": "WebSocket"},
                )
                add_edge("be-notifications", "rt-gateway", "depends_on")

        if has_feature("multi-organisation") and "backend_services" not in excluded:
            add_node(
                "be-tenancy",
                "component",
                "backend",
                "Multi-Organisation Tenancy",
                "Resolve the active organisation and enforce tenant isolation on every query.",
                0,
                30,
                40,
            )
            if "be-services" in keys:
                add_edge("be-services", "be-tenancy", "depends_on")
            if "db-schema" in keys:
                add_edge("be-tenancy", "db-schema", "depends_on")
            if "auth-core" in keys:
                add_edge("auth-core", "be-tenancy", "depends_on")

        sensitive_data = any(
            token in c.lower()
            for c in classification.technical_constraints
            for token in ("sensitive", "regulated", "protected")
        )
        if (
            has_feature("privacy")
            or sensitive_data
            or any("audit" in c.lower() for c in classification.technical_constraints)
        ) and "backend_services" not in excluded:
            add_node(
                "sec-audit",
                "security_control",
                "security",
                "Audit Logging & Compliance",
                "Record immutable audit events for sensitive actions and data access.",
                40,
                110,
                -30,
            )
            if "be-api" in keys:
                add_edge("be-api", "sec-audit", "secures")

        if any("Payment" in feature for feature in classification.features):
            add_node(
                "ext-payments",
                "component",
                "integrations",
                "Payment Provider Integration",
                "Hosted checkout and webhook signature verification keep card data off the server.",
                160,
                60,
                -40,
            )
            if "be-services" in keys:
                add_edge("be-services", "ext-payments", "depends_on")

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
                if n.key in {
                    "fe-pages",
                    "be-api",
                    "db-schema",
                    "ml-inference",
                    "rag-eval",
                    "cv-evaluation",
                    "iot-ingest",
                    "rt-sync",
                    "data-quality",
                }:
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
            if ex == "ai_ml_pipeline":
                continue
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
