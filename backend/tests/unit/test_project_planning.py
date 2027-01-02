"""Unit tests for NLP project planning, tech stack recommendation, workspace, and replanning."""

from __future__ import annotations

import json
from typing import Any

from mind.config import Settings
from mind.domain.project_plan import StackDecisionInput
from mind.inference.port import ProviderResponse, ProviderTarget
from mind.inference.routing import StaticRouter
from mind.services.project_classifier import ProjectClassifierService
from mind.services.project_plan_builder import ProjectPlanBuilderService
from mind.services.project_plan_service import ProjectPlanService
from mind.services.tech_stack import TechStackRecommenderService

CASES: list[dict[str, Any]] = [
    {
        "key": "fullstack",
        "category": "fullstack_application",
        "description": (
            "Build a full-stack task management web application with email login, "
            "user accounts, and a PostgreSQL database."
        ),
        "expected_nodes": {"be-api", "be-services", "fe-pages", "auth-core", "db-schema"},
        "expected_entities": {"users", "tasks"},
        "expected_modules": {"architecture", "apis", "auth", "frontend", "documentation"},
    },
    {
        "key": "rag",
        "category": "rag_application",
        "description": (
            "I want to build a medical document intelligence platform that allows hospitals "
            "to upload medical documents, extract information, perform semantic searches, and "
            "retrieve answers using RAG. It should support authentication, multiple users, "
            "document storage and locally hosted language models."
        ),
        "expected_nodes": {"rag-ingest", "rag-embedding", "rag-vector", "rag-llm", "auth-core"},
        "expected_entities": {"documents", "document_chunks", "users"},
        "expected_modules": {"document-processing", "ai-rag", "database", "auth", "testing"},
    },
    {
        "key": "ml",
        "category": "ai_ml_application",
        "description": (
            "Build a machine learning application that validates a training dataset, trains a "
            "classification model, and serves predictions through an API."
        ),
        "expected_nodes": {"ml-ingest", "ml-training", "ml-inference", "ml-registry"},
        "expected_entities": {"datasets", "training_runs", "model_versions"},
        "expected_modules": {"ai-ml", "database", "testing"},
    },
    {
        "key": "cv",
        "category": "computer_vision_application",
        "description": (
            "Build a deep-learning computer vision application for image classification that "
            "manages datasets, preprocesses images, trains a model, evaluates it, and serves "
            "inference."
        ),
        "expected_nodes": {
            "cv-dataset",
            "cv-preprocess",
            "cv-training",
            "cv-evaluation",
            "cv-inference",
        },
        "expected_entities": {"datasets", "dataset_images", "training_runs", "model_versions"},
        "expected_modules": {"ai-vision", "database", "testing"},
    },
    {
        "key": "iot",
        "category": "iot_application",
        "description": (
            "Build an IoT sensor monitoring application that collects telemetry over MQTT from "
            "devices, stores time-series readings, and raises threshold alerts."
        ),
        "expected_nodes": {"iot-device", "iot-gateway", "iot-ingest", "iot-store", "iot-rules"},
        "expected_entities": {"devices", "telemetry_readings", "alert_rules", "alerts"},
        "expected_modules": {"device-fleet", "database", "monitoring"},
    },
    {
        "key": "realtime",
        "category": "realtime_application",
        "description": (
            "Build a realtime collaborative whiteboard where a remote team can draw shapes, "
            "add sticky notes, and see live cursors on shared boards."
        ),
        "expected_nodes": {"rt-gateway", "rt-presence", "rt-sync", "rt-store"},
        "expected_entities": {"boards", "board_events"},
        "expected_modules": {"realtime-engine", "database", "frontend"},
    },
    {
        "key": "data",
        "category": "data_intensive_application",
        "description": (
            "Build a data-intensive ETL pipeline that ingests millions of records with Spark "
            "and Kafka into a data warehouse and runs analytics queries."
        ),
        "expected_nodes": {"data-ingest", "data-transform", "data-orchestrator", "data-warehouse"},
        "expected_entities": {"raw_events", "transformed_records", "pipeline_runs"},
        "expected_modules": {"data-pipeline", "database", "infrastructure"},
    },
]


def _build(description: str, name: str | None = None) -> Any:
    return ProjectPlanBuilderService().build_plan(description=description, name=name)


def test_seven_project_categories_generate_valid_project_specific_plans() -> None:
    """Every category produces requirements, architecture, stack, tasks, and workspace."""
    module_sets: dict[str, list[str]] = {}
    for case in CASES:
        plan = _build(case["description"], name=case["key"].title())
        assert plan.category == case["category"], case["key"]
        assert plan.validation.valid, (
            case["key"],
            [i.message for i in plan.validation.issues if i.severity == "error"],
        )
        nodes = {n.key for n in plan.architecture.nodes}
        assert case["expected_nodes"].issubset(nodes), (case["key"], nodes)
        entities = {e.name for e in plan.database.entities}
        assert case["expected_entities"].issubset(entities), (case["key"], entities)
        modules = {m.id for m in plan.workspace_definition.modules}
        assert case["expected_modules"].issubset(modules), (case["key"], modules)
        module_sets[case["key"]] = [m.id for m in plan.workspace_definition.modules]

        # Requirements must be project-specific, not empty boilerplate.
        assert len(plan.functional_requirements) >= 2
        assert all(r.acceptance_criteria for r in plan.functional_requirements)
        assert plan.overview.objective
        assert plan.overview.problem
        assert plan.user_roles
        assert plan.non_functional_requirements
        assert plan.roadmap and all(p.acceptance_criteria for p in plan.roadmap)

        # Tasks have valid dependencies, outputs, and completion criteria.
        task_ids = {t.id for t in plan.tasks}
        assert plan.tasks
        for task in plan.tasks:
            assert task.expected_output
            assert task.completion_criteria
            assert all(dep in task_ids for dep in task.dependencies)
        assert plan.tech_stack.recommendations
        assert plan.tech_stack.compatibility.compatible, (
            case["key"],
            plan.tech_stack.compatibility.issues,
        )
        assert plan.workspace_definition.navigation == [
            m.name for m in plan.workspace_definition.modules
        ]
    # Workspace structures must differ between project categories.
    assert len({tuple(v) for v in module_sets.values()}) >= 5


def test_rag_plan_contains_document_retrieval_and_local_model_choices() -> None:
    """RAG plan must include ingestion, retrieval, embeddings, vector search, and local LLM."""
    plan = _build(CASES[1]["description"], name="Medical Docs")
    feature_text = " ".join(plan.features).lower()
    requirement_text = " ".join(
        f"{r.title} {r.description} {' '.join(r.acceptance_criteria)}"
        for r in plan.functional_requirements
    ).lower()
    assert "semantic search" in feature_text
    assert "document upload" in requirement_text
    assert "citation" in requirement_text
    assert "locally hosted" in requirement_text or "local" in requirement_text

    names = {r.name.lower() for r in plan.tech_stack.recommendations}
    assert "pgvector" in names
    assert any("sentence-transformers" in n for n in names)
    assert "ollama" in names
    assert "postgresql" in names
    assert "llamaindex" in names
    assert "qdrant" not in names
    assert {"high", "medium", "low"} >= {r.confidence for r in plan.tech_stack.recommendations}
    for rec in plan.tech_stack.recommendations:
        assert rec.why
        assert rec.purpose
        assert rec.hosting_cost_implications
        assert rec.alternatives or rec.confidence

    models = plan.workspace_definition.model_definitions
    assert len(models) >= 2
    assert all(m.status in {"not_configured", "recommended"} for m in models)
    assert any(m.task_type == "embedding" for m in models)
    assert any(m.task_type == "text_generation" for m in models)
    assert any("multiple users" in f.lower() or "auth" in f.lower() for f in plan.features)


def test_tech_stack_differs_between_categories() -> None:
    """Stack recommendations must be based on requirements rather than one fixed template."""
    stacks: dict[str, set[str]] = {}
    for case in CASES:
        plan = _build(case["description"], name=case["key"].title())
        stacks[case["key"]] = {
            r.name.lower()
            for r in plan.tech_stack.recommendations
            if r.status not in ("rejected", "replaced")
        }
    assert "pytorch" in stacks["cv"]
    assert "opencv" in stacks["cv"]
    assert "pytorch" not in stacks["ml"]
    assert "scikit-learn" in stacks["ml"]
    assert "mosquitto" in stacks["iot"] or any("mosquitto" in s for s in stacks["iot"])
    assert any("timescale" in s for s in stacks["iot"])
    assert any("websocket" in s or "socket.io" in s for s in stacks["realtime"])
    assert "yjs (crdt)" in stacks["realtime"]
    assert any("spark" in s for s in stacks["data"])
    assert any("kafka" in s for s in stacks["data"])
    assert any("clickhouse" in s or "duckdb" in s for s in stacks["data"])
    assert "pgvector" in stacks["rag"]
    assert "pgvector" not in stacks["fullstack"]
    assert "ollama" in stacks["rag"]
    assert "ollama" not in stacks["fullstack"]


def test_frontend_only_plan_excludes_backend_database_and_infra() -> None:
    """Frontend-only ideas must not get backend, database, auth, or infrastructure nodes."""
    plan = _build("Build a simple frontend-only portfolio website using React.", name="Portfolio")
    assert plan.category == "frontend_application"
    node_types = {n.node_type for n in plan.architecture.nodes}
    assert not ({"data_entity", "api_contract", "auth_rule", "infrastructure"} & node_types)
    assert plan.database.entities == []
    names = {r.name.lower() for r in plan.tech_stack.recommendations}
    assert "react + vite" in names
    assert not any("postgresql" in n or "mongodb" in n for n in names)
    assert plan.validation.valid


def test_tech_stack_decisions_recompute_compatibility() -> None:
    """Accept, reject, and replace decisions update statuses and compatibility checks."""
    classifier = ProjectClassifierService()
    description = CASES[0]["description"]
    classification = classifier.classify(description, name="Tasks")
    stack = TechStackRecommenderService().recommend(classification, description)
    backend_rec = next(r for r in stack.recommendations if r.role == "Backend framework")
    replacement = backend_rec.alternatives[0].name
    updated = TechStackRecommenderService().apply_decisions(
        stack,
        [
            StackDecisionInput(
                category="backend",
                name=backend_rec.name,
                decision="replace",
                replacement_name=replacement,
                reason="Team preference",
            )
        ],
        classification,
    )
    assert updated.compatibility.compatible, updated.compatibility.issues
    replaced = next(r for r in updated.recommendations if r.replaced_from == backend_rec.name)
    assert replaced.status == "accepted"
    assert replaced.name == replacement
    old = next(r for r in updated.recommendations if r.name == backend_rec.name)
    assert old.status == "replaced"
    assert old.replacement_name == replacement

    db_rec = next(r for r in updated.recommendations if r.category == "database")
    rejected = TechStackRecommenderService().apply_decisions(
        updated,
        [StackDecisionInput(category="database", name=db_rec.name, decision="reject")],
        classification,
    )
    assert rejected.compatibility.compatible is False
    assert any("database" in issue.lower() for issue in rejected.compatibility.issues)


def test_replanning_adds_requirements_nodes_entities_and_tasks() -> None:
    """Adding new requirements produces an impact diff and keeps the plan valid."""
    previous = _build(CASES[0]["description"], name="TaskFlow")
    change = "Add real-time notifications and support multiple organisations."
    current = _build(
        f"{CASES[0]['description']}\n\nAdditional requirements: {change}", name="TaskFlow"
    )
    assert current.validation.valid, [
        i.message for i in current.validation.issues if i.severity == "error"
    ]
    impact = ProjectPlanBuilderService().diff_plans(previous, current)
    assert impact.added_requirements
    assert impact.added_entities
    assert impact.added_tasks
    assert impact.added_nodes
    assert impact.summary
    entity_names = {e.name for e in current.database.entities}
    assert {"notifications", "organisations", "memberships"}.issubset(entity_names)
    node_keys = {n.key for n in current.architecture.nodes}
    assert "be-notifications" in node_keys
    assert "be-tenancy" in node_keys
    features = " ".join(current.features).lower()
    assert "real-time notification" in features
    assert "multi-organisation" in features


def test_ambiguity_detection_discloses_assumptions_and_questions() -> None:
    """Short or incomplete input produces follow-up questions and assumptions."""
    classifier = ProjectClassifierService()
    short = classifier.classify("Build an app")
    assert short.open_questions
    assert short.assumptions
    rag = classifier.classify(CASES[1]["description"], name="Medical Docs")
    assert any("local" in c.lower() or "on-prem" in c.lower() for c in rag.technical_constraints)
    assert any("open-source" in a.lower() or "free" in a.lower() for a in rag.assumptions)


class _FailingProvider:
    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        from mind.domain.errors import ProviderError

        raise ProviderError("Simulated provider outage.", code="provider_unavailable")


class _ValidModelProvider:
    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        payload = {
            "objective": "Refined objective from model",
            "problem": "Refined problem statement",
            "expected_outcome": "Refined outcome",
            "additional_functional_requirements": ["Export reports as CSV"],
            "additional_user_roles": ["Auditor"],
            "additional_risks": ["Report export may expose sensitive fields"],
            "additional_tasks": ["Implement CSV report export with permission checks"],
        }
        return ProviderResponse(
            content=json.dumps(payload), model=model, input_tokens=30, output_tokens=20
        )


def _router(provider: Any) -> StaticRouter:
    return StaticRouter(settings=Settings(), providers={ProviderTarget.GROQ: provider})


def test_model_enrichment_records_fallback_on_provider_failure() -> None:
    """A configured provider failure must be recorded, never silently switched."""
    service = ProjectPlanService(None, router=_router(_FailingProvider()))  # type: ignore[arg-type]
    plan, _classification, _research = service._build_plan(
        description=CASES[0]["description"],
        name="Tasks",
        enable_live_github=False,
        use_model=True,
    )
    assert plan.generation_metadata.engine == "deterministic"
    assert plan.generation_metadata.fallback_reason
    assert "provider" in plan.generation_metadata.fallback_reason.lower()
    assert plan.validation.valid


def test_model_enrichment_merges_validated_output() -> None:
    """Validated model output refines the deterministic plan and marks the engine."""
    service = ProjectPlanService(None, router=_router(_ValidModelProvider()))  # type: ignore[arg-type]
    plan, _classification, _research = service._build_plan(
        description=CASES[0]["description"],
        name="Tasks",
        enable_live_github=False,
        use_model=True,
    )
    assert plan.generation_metadata.engine == "model"
    assert plan.generation_metadata.model
    assert plan.overview.objective == "Refined objective from model"
    assert any(r.title == "Export reports as CSV" for r in plan.functional_requirements)
    assert any(r.name == "Auditor" for r in plan.user_roles)
    assert any(r.title.startswith("Report export") for r in plan.risks)
    assert any(t.title.startswith("Implement CSV report export") for t in plan.tasks)
    assert plan.validation.valid
