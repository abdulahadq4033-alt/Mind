"""Deterministic project plan builder: overview, requirements, roadmap, tasks, workspace."""

from __future__ import annotations

import re
import uuid
from typing import Any

from mind.domain.project_plan import (
    AmbiguityReport,
    ApiEndpoint,
    ApiPlan,
    ArchitecturePlan,
    Assumption,
    ComplexityEstimate,
    DatabaseColumn,
    DatabaseEntity,
    DatabasePlan,
    EngineeringTask,
    FunctionalRequirement,
    GenerationMetadata,
    ModelDefinition,
    NonFunctionalRequirement,
    OpenQuestion,
    PlanEdge,
    PlanNode,
    PlanOverview,
    PlanValidationIssue,
    PlanValidationReport,
    ProjectPlan,
    ReplanImpact,
    RiskItem,
    RoadmapPhase,
    TechDecision,
    TechStackPlan,
    UserRole,
    WorkspaceDefinition,
    WorkspaceFact,
    WorkspaceInitialDataDefinition,
    WorkspaceModuleDefinition,
    WorkspaceSectionDefinition,
    WorkspaceServiceDefinition,
)
from mind.services.architecture_engine import (
    ArchitectureGeneratorService,
    ArchitectureValidatorService,
    GeneratedNodeSpec,
)
from mind.services.project_classifier import ProjectClassification, ProjectClassifierService
from mind.services.tech_stack import TechStackRecommenderService

_ALLOWED_WORKSPACE_TYPES = {
    "architecture",
    "database",
    "apis",
    "auth",
    "security",
    "infrastructure",
    "documentation",
    "ai",
    "frontend",
    "testing",
    "integrations",
    "monitoring",
    "custom",
}


def _match(text: str, pattern: str) -> bool:
    return re.search(pattern, text, re.IGNORECASE) is not None


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:40] or "item"


def _col(
    name: str,
    col_type: str,
    *,
    nullable: bool = True,
    primary_key: bool = False,
    unique: bool = False,
    note: str = "",
) -> DatabaseColumn:
    return DatabaseColumn(
        name=name,
        type=col_type,
        nullable=nullable,
        primary_key=primary_key,
        unique=unique,
        note=note,
    )


def _id_col() -> DatabaseColumn:
    return _col("id", "uuid", nullable=False, primary_key=True)


def _created_col() -> DatabaseColumn:
    return _col("created_at", "timestamptz", nullable=False)


def _fact(key: str, value: str) -> WorkspaceFact:
    return WorkspaceFact(key=key, value=value)


def _section(
    title: str, body: str = "", items: list[str] | None = None
) -> WorkspaceSectionDefinition:
    return WorkspaceSectionDefinition(
        id=_slug(title),
        title=title,
        body=body,
        items=items or [],
    )


def _service(name: str, purpose: str, technology: str) -> WorkspaceServiceDefinition:
    return WorkspaceServiceDefinition(name=name, purpose=purpose, technology=technology)


class ProjectPlanBuilderService:
    """Builds and validates a complete ProjectPlan without calling an LLM."""

    def __init__(self) -> None:
        self._classifier = ProjectClassifierService()
        self._architect = ArchitectureGeneratorService()
        self._validator = ArchitectureValidatorService()
        self._stack = TechStackRecommenderService()

    def build_plan(
        self,
        *,
        description: str,
        name: str | None = None,
        classification: ProjectClassification | None = None,
        tech_stack: TechStackPlan | None = None,
        repository_references: list[dict[str, object]] | None = None,
        generation_metadata: GenerationMetadata | None = None,
    ) -> ProjectPlan:
        """Generate, validate, and return a full project plan."""
        clean_description = description.strip()
        project_name = (name or "").strip() or self._derive_name(clean_description)
        c = classification or self._classifier.classify(clean_description, name=project_name)
        raw_arch = self._architect.generate(c, project_name=project_name)
        revised, arch_validation = self._validator.validate_and_revise(raw_arch, c)
        stack = tech_stack or self._stack.recommend(c, clean_description)
        plan = self._assemble(
            description=clean_description,
            project_name=project_name,
            classification=c,
            raw_arch=revised,
            arch_issues=arch_validation.issues,
            tech_stack=stack,
            repository_references=repository_references or [],
            generation_metadata=generation_metadata,
        )
        report = self.validate(plan, c)
        plan.validation = report
        return plan

    def _derive_name(self, description: str) -> str:
        words = re.findall(r"[A-Za-z0-9]+", description)
        stop = {"i", "want", "to", "build", "create", "a", "an", "the", "using", "with", "for"}
        useful = [w for w in words if w.lower() not in stop][:4]
        if not useful:
            return "New Project"
        return " ".join(useful).title()[:60]

    def _assemble(
        self,
        *,
        description: str,
        project_name: str,
        classification: ProjectClassification,
        raw_arch: dict[str, Any],
        arch_issues: list[str],
        tech_stack: TechStackPlan,
        repository_references: list[dict[str, object]],
        generation_metadata: GenerationMetadata | None,
    ) -> ProjectPlan:
        c = classification
        category = c.project_category
        nodes_spec: list[GeneratedNodeSpec] = list(raw_arch.get("nodes", []))
        raw_edges: list[dict[str, str]] = list(raw_arch.get("edges", []))
        node_keys = {n.key for n in nodes_spec}
        edges = [
            PlanEdge(source=e["source"], target=e["target"], type=e.get("type", "depends_on"))
            for e in raw_edges
            if e["source"] in node_keys and e["target"] in node_keys
        ]
        deps_by_key: dict[str, list[str]] = {k: [] for k in node_keys}
        for edge in edges:
            deps_by_key[edge.source].append(edge.target)
        plan_nodes = [
            PlanNode(
                key=n.key,
                node_type=n.node_type,
                category=n.category,
                title=n.title,
                description=n.description,
                position_3d=dict(n.position_3d),
                dimensions_3d=dict(n.dimensions_3d),
                dependencies=sorted(set(deps_by_key.get(n.key, []))),
                recommended_tools=list(n.recommended_tools),
                validation_requirements=list(n.validation_requirements),
                metadata=dict(n.metadata),
            )
            for n in nodes_spec
        ]
        summary = self._architecture_summary(category, project_name, len(plan_nodes))
        architecture = ArchitecturePlan(summary=summary, nodes=plan_nodes, edges=edges)

        overview = self._overview(description, project_name, c)
        func_reqs = self._functional_requirements(description, c)
        nfr = self._non_functional_requirements(description, c)
        roles = self._roles(c)
        constraints = list(c.technical_constraints) or [
            "No explicit hosting or budget constraints were provided; confirm before deployment."
        ]
        complexity = self._complexity(c, plan_nodes, func_reqs)
        arch_reqs = self._architecture_requirements(c, plan_nodes, len(func_reqs))
        database = self._database_plan(description, c)
        api = self._api_plan(description, c)
        roadmap = self._roadmap(c)
        tasks = self._tasks(c, plan_nodes, edges, roadmap)
        decisions = self._decisions(tech_stack)
        risks = self._risks(description, c)
        open_questions = [
            OpenQuestion(
                question=q,
                why_it_matters="The answer changes requirements, architecture, or deployment choices.",
                default_assumption=(c.assumptions[0] if c.assumptions else None),
            )
            for q in c.open_questions[:3]
        ]
        assumptions = [
            Assumption(text=a, reason="Disclosed default assumption") for a in c.assumptions
        ]
        ambiguity = AmbiguityReport(
            missing_information=list(c.open_questions[:3]),
            follow_up_questions=open_questions,
            assumptions=assumptions,
        )
        workspace = self._workspace_definition(
            project_name=project_name,
            description=description,
            c=c,
            plan_nodes=plan_nodes,
            edges=edges,
            summary=summary,
            func_reqs=func_reqs,
            nfr=nfr,
            roles=roles,
            database=database,
            api=api,
            tech_stack=tech_stack,
            roadmap=roadmap,
            tasks=tasks,
            decisions=decisions,
            risks=risks,
            assumptions=assumptions,
            open_questions=open_questions,
            arch_reqs=arch_reqs,
        )
        metadata = generation_metadata or GenerationMetadata()
        plan = ProjectPlan(
            id=f"plan-{uuid.uuid4().hex[:12]}",
            name=project_name,
            description=description,
            category=category,
            application_type=c.application_type,
            intent=c.intent,
            overview=overview,
            functional_requirements=func_reqs,
            non_functional_requirements=nfr,
            features=list(c.features),
            user_roles=roles,
            constraints=constraints,
            complexity=complexity,
            architecture_requirements=arch_reqs,
            architecture=architecture,
            database=database,
            api=api,
            tech_stack=tech_stack,
            roadmap=roadmap,
            tasks=tasks,
            decisions=decisions,
            risks=risks,
            assumptions=assumptions,
            open_questions=open_questions,
            ambiguity=ambiguity,
            workspace_definition=workspace,
            validation=PlanValidationReport(
                valid=True,
                issues=[
                    PlanValidationIssue(
                        code="architecture.pruned",
                        severity="info",
                        message=issue,
                        field="architecture",
                    )
                    for issue in arch_issues
                ],
                checks_run=["architecture"],
            ),
            generation_metadata=metadata,
            classification=c.to_dict(),
            repository_references=repository_references,
            replanning={},
        )
        return plan

    # ------------------------------------------------------------------ #
    # Overview and requirements
    # ------------------------------------------------------------------ #
    def _overview(
        self, description: str, project_name: str, c: ProjectClassification
    ) -> PlanOverview:
        objective = description.strip()
        objective = re.sub(
            r"^(i want to|i'd like to|we want to|we need to|this is a|create|build)\s+",
            "",
            objective,
            flags=re.IGNORECASE,
        ).strip()
        objective = objective[0].upper() + objective[1:] if objective else project_name
        if len(objective) > 320:
            objective = objective[:317].rstrip() + "..."
        problems = {
            "rag_application": "Users need fast, grounded answers from large document collections without manual searching and without losing trust in sources.",
            "computer_vision_application": "Manual visual inspection and image analysis do not scale and give inconsistent results.",
            "iot_application": "Operational teams lack timely visibility into distributed device telemetry and threshold breaches.",
            "realtime_application": "Distributed users need to collaborate on shared state in real time without conflicting edits.",
            "data_intensive_application": "Growing datasets need reliable, repeatable ingestion and transformation instead of ad-hoc scripts.",
            "ai_ml_application": "Teams need repeatable model training, evaluation, and inference instead of one-off notebooks.",
            "frontend_application": "Visitors need a clear, fast way to explore work and make contact.",
            "mern_application": "Users need an authenticated task workflow that stays consistent across devices.",
            "database_application": "Engineers need a visual, validated way to design schemas and export DDL.",
            "automation_tool": "Repetitive multi-step workflows need reliable trigger-action automation.",
            "mobile_application": "Users need the core workflow on mobile devices.",
            "desktop_application": "Users need a local desktop tool without a server dependency.",
            "developer_tool": "Developers need a focused tool that fits existing workflows.",
            "api_service": "Clients need a reliable, validated API for the core capability.",
            "backend_application": "Clients need backend services that persist data reliably.",
            "fullstack_application": "Users need a reliable application to manage their workflow and data.",
        }
        outcomes = {
            "rag_application": "A working retrieval application with grounded, cited answers and measurable evaluation quality.",
            "computer_vision_application": "A reproducible vision pipeline with dataset versioning, evaluated models, and validated inference.",
            "iot_application": "A device fleet that publishes authenticated telemetry, stores time-series data, and raises alerts.",
            "realtime_application": "Multiple users editing shared state live without lost updates, with persistence and reconnect support.",
            "data_intensive_application": "Repeatable data pipelines that produce validated, queryable analytics datasets.",
            "ai_ml_application": "A reproducible model lifecycle with recorded metrics, versioned models, and real inference endpoints.",
            "frontend_application": "A fast, accessible frontend that presents content and captures enquiries.",
            "mern_application": "A secure MERN application with authenticated task management.",
            "database_application": "An interactive schema designer that validates relationships and exports DDL.",
            "automation_tool": "A workflow tool that executes trigger-action steps reliably.",
            "mobile_application": "A mobile client connected to a tested backend.",
            "desktop_application": "A packaged desktop tool with local storage.",
            "developer_tool": "A tested developer tool with clear CLI or integration behaviour.",
            "api_service": "A documented, tested API service with validation and error handling.",
            "backend_application": "A tested backend service with persistence and clear contracts.",
            "fullstack_application": "A tested full-stack application with authentication, persistence, and clear API contracts.",
        }
        role_names = list(c.user_roles) or ["End user"]
        return PlanOverview(
            objective=objective,
            problem=problems.get(c.project_category, problems["fullstack_application"]),
            target_users=role_names,
            core_functionality=list(c.features),
            expected_outcome=outcomes.get(c.project_category, outcomes["fullstack_application"]),
        )

    def _functional_requirements(
        self, description: str, c: ProjectClassification
    ) -> list[FunctionalRequirement]:
        seeds: list[dict[str, Any]] = []
        seen: set[str] = set()

        def add(
            title: str,
            desc: str,
            criteria: list[str],
            *,
            feature: str | None = None,
            priority: str = "P1",
            hint: str = "",
        ) -> None:
            key = title.strip().lower()
            if key in seen:
                return
            seen.add(key)
            source = "confirmed" if hint and _match(description, hint) else "recommended"
            if feature and feature.lower() in description.lower():
                source = "confirmed"
            seeds.append(
                {
                    "title": title,
                    "description": desc,
                    "criteria": criteria,
                    "feature": feature,
                    "priority": priority,
                    "source": source,
                }
            )

        feature_rules: list[tuple[str, str, str, list[str], str]] = [
            (
                "User authentication and account management",
                "User registration, sign-in, and session management",
                "Users can register, sign in, sign out, and keep a protected session.",
                [
                    "Passwords are hashed with a strong KDF",
                    "Protected routes reject missing or invalid sessions",
                    "Sessions expire and can be revoked",
                ],
                "auth|login|sign[- ]?in|register|account",
            ),
            (
                "Multi-organisation tenancy and data isolation",
                "Organisation-scoped data isolation",
                "Every record and query is scoped to the user's organisation and role.",
                [
                    "Every query filters by organisation",
                    "Members only access organisations they belong to",
                    "Roles can be assigned per organisation",
                ],
                "organi[sz]ation|multi[- ]?tenant|team",
            ),
            (
                "Payments and subscription billing",
                "Payments and subscription billing",
                "Accept payments through a hosted provider and track subscription state.",
                [
                    "Checkout uses hosted payment fields",
                    "Webhooks verify signatures",
                    "Subscription changes are persisted",
                ],
                "payment|stripe|billing|subscription",
            ),
            (
                "Document upload and information extraction",
                "Document upload, parsing, and information extraction",
                "Accept documents, extract text and structure, and preserve source references.",
                [
                    "File types and sizes are validated before storage",
                    "Extracted text keeps document and section references",
                    "Extraction failures are recorded with a status",
                ],
                "upload|document|extract|ingest",
            ),
            (
                "Semantic search with retrieval-augmented answers",
                "Semantic search and grounded answers",
                "Retrieve relevant document chunks and answer questions only from retrieved context with citations.",
                [
                    "Queries return ranked relevant chunks",
                    "Answers include source citations",
                    "Answers state clearly when context is insufficient",
                ],
                "semantic search|rag|retrieval|retrieve answers|citations",
            ),
            (
                "Search and filtering",
                "Search and filtering",
                "Users can find records with text search and structured filters.",
                [
                    "Search results update from server queries",
                    "Filters combine predictably",
                    "Empty results show a clear state",
                ],
                "search|filter",
            ),
            (
                "Notifications and alerts",
                "Notifications and alerts",
                "Notify users of important events through in-app or email channels.",
                [
                    "Notifications are created for triggering events",
                    "Delivery failures are retried or logged",
                    "Users can mark notifications read",
                ],
                "notification|alert|reminder",
            ),
            (
                "Real-time notifications",
                "Real-time notification delivery",
                "Deliver notifications to connected users immediately and catch up missed events.",
                [
                    "Connected clients receive events without refresh",
                    "Reconnecting clients fetch missed events",
                    "Delivery respects user permissions",
                ],
                "real[- ]?time notification",
            ),
            (
                "Real-time collaborative editing and live updates",
                "Real-time collaborative editing",
                "Multiple users edit shared state live with presence and conflict-free merging.",
                [
                    "Two connected users see each other's updates",
                    "Concurrent edits merge without data loss",
                    "Presence shows active collaborators",
                ],
                "real[- ]?time|live cursor|collaborat|multiplayer|whiteboard",
            ),
            (
                "Dashboard and reporting",
                "Dashboard and reporting",
                "Show meaningful engineering or business metrics from real data.",
                [
                    "Widgets read from persisted data",
                    "Loading and error states are visible",
                    "Empty states explain missing data",
                ],
                "dashboard|analytics|report",
            ),
            (
                "Admin and moderation tools",
                "Administration and moderation",
                "Provide privileged tools for user and content management.",
                [
                    "Admin routes require elevated role",
                    "Moderation actions are logged",
                    "Changes are visible immediately",
                ],
                "admin|moderation",
            ),
            (
                "Responsive mobile experience",
                "Responsive and mobile-ready interface",
                "Primary workflows work on small screens and touch input.",
                [
                    "Key pages work at 390px width",
                    "Touch targets meet minimum size",
                    "No horizontal scrolling",
                ],
                "mobile|responsive",
            ),
            (
                "Public or partner API access",
                "Public or partner API access",
                "Expose versioned API endpoints with authentication and rate limits.",
                [
                    "Endpoints are documented with OpenAPI",
                    "API keys are validated",
                    "Errors use a consistent shape",
                ],
                "api|webhook|integration",
            ),
            (
                "Scheduling and calendar flows",
                "Scheduling and calendar flows",
                "Create, view, and update scheduled events with conflict checks.",
                [
                    "Events persist with timezone information",
                    "Conflicts are rejected or surfaced",
                    "Past events are handled clearly",
                ],
                "schedule|booking|calendar",
            ),
            (
                "Model training and evaluation",
                "Model training and evaluation",
                "Train models on validated datasets and record evaluation metrics.",
                [
                    "Training uses a fixed dataset split",
                    "Evaluation metrics are persisted",
                    "Only evaluated models can be promoted",
                ],
                "train|training|machine learning|model",
            ),
            (
                "Image preprocessing and computer vision inference",
                "Computer vision preprocessing, training, and inference",
                "Preprocess images, train or fine-tune a vision model, and serve validated predictions.",
                [
                    "Dataset splits are reproducible",
                    "Training metrics are recorded per run",
                    "Inference returns a label and score for valid images",
                ],
                "computer vision|image|object detection|vision|opencv",
            ),
            (
                "Device telemetry ingestion and monitoring",
                "Device telemetry ingestion and monitoring",
                "Collect authenticated telemetry from devices, store it, and alert on thresholds.",
                [
                    "Devices publish authenticated telemetry",
                    "Readings are stored with timestamps",
                    "Threshold breaches raise alerts",
                ],
                "iot|sensor|mqtt|device|telemetry",
            ),
            (
                "Data ingestion and transformation pipeline",
                "Data ingestion and transformation",
                "Ingest batch or stream data, validate it, and produce curated analytics datasets.",
                [
                    "Pipeline runs are repeatable and idempotent",
                    "Schema checks fail invalid batches",
                    "Curated outputs are queryable",
                ],
                "etl|data pipeline|spark|kafka|warehouse|data lake",
            ),
            (
                "Locally hosted language model inference",
                "Locally hosted language model inference",
                "Call a local model endpoint and report failures honestly.",
                [
                    "Model calls use configured local endpoint",
                    "Provider failures are handled with a clear message",
                    "Secrets and raw sensitive prompts are not logged",
                ],
                "local(?:ly)?|on[- ]prem|ollama|language model",
            ),
            (
                "Document storage and retrieval",
                "Document storage and retrieval",
                "Store uploaded files safely and retrieve them with access control.",
                [
                    "Files are stored outside the database with metadata rows",
                    "Downloads enforce ownership",
                    "Deletion removes file and metadata",
                ],
                "storage|store documents|upload",
            ),
            (
                "Task management and status tracking",
                "Task management and status tracking",
                "Create, update, filter, and move tasks across statuses.",
                [
                    "Tasks are scoped to the owner",
                    "Status transitions are validated",
                    "Filtering returns matching tasks",
                ],
                "task|kanban|todo",
            ),
            (
                "Product catalogue and checkout",
                "Product catalogue and checkout",
                "Browse products, manage a cart, and place orders.",
                [
                    "Catalogue supports search and pagination",
                    "Orders persist line items and totals",
                    "Checkout validates stock",
                ],
                "e[- ]?commerce|storefront|cart|product",
            ),
            (
                "Portfolio showcase and enquiry flow",
                "Portfolio showcase and enquiry flow",
                "Present selected work clearly and let visitors send enquiries.",
                [
                    "Portfolio items render from structured data",
                    "Enquiry form validates fields",
                    "Enquiries are stored or emailed reliably",
                ],
                "portfolio|showcase|enquiry",
            ),
            (
                "Conversational question answering",
                "Conversational question answering",
                "Maintain conversation context and answer through the configured model pipeline.",
                [
                    "Conversations persist or reset explicitly",
                    "Answers state their source or limitation",
                    "Failures show a retry option",
                ],
                "chat|assistant|conversation|question answering",
            ),
        ]
        for feature, title, desc, criteria, hint in feature_rules:
            if feature in c.features:
                add(title, desc, criteria, feature=feature, hint=hint)

        # Category-mandatory requirements derived from actual requirements
        if c.wants_rag:
            add(
                "Grounded answer generation with citations",
                "Generate answers from retrieved chunks only and include document citations.",
                [
                    "Every answer cites its source chunks",
                    "Insufficient context triggers an explicit refusal",
                    "Answers are evaluated on a fixed question set",
                ],
                feature="Semantic search with retrieval-augmented answers",
                hint="rag|retrieval|citation|answer",
            )
        if c.wants_cv:
            add(
                "Dataset versioning and splits",
                "Version datasets and create reproducible train/validation/test splits.",
                [
                    "Each dataset version is immutable",
                    "Splits are recorded per training run",
                    "Labels are validated before training",
                ],
                priority="P0",
                hint="dataset|image|vision",
            )
            add(
                "Vision model evaluation and model versioning",
                "Evaluate trained models on held-out data and version promoted models.",
                [
                    "Metrics are persisted per run",
                    "Only evaluated models can be served",
                    "Model artifact path is recorded",
                ],
                hint="evaluation|model",
            )
        if c.wants_ml and not c.wants_cv:
            add(
                "Dataset validation and feature extraction",
                "Validate input data and build features for training.",
                [
                    "Invalid rows are rejected with reasons",
                    "Feature schema is recorded",
                    "Training and inference share preprocessing",
                ],
                priority="P0",
                hint="dataset|data|feature",
            )
            add(
                "Model versioning and inference",
                "Persist model versions with metrics and serve predictions.",
                [
                    "Model versions record framework and metrics",
                    "Inference rejects malformed input",
                    "Predictions are persisted with model version",
                ],
                hint="prediction|inference|model",
            )
        if c.wants_iot:
            add(
                "Device registration and authentication",
                "Register devices and authenticate their telemetry connections.",
                [
                    "Each device has a unique credential",
                    "Revoked devices cannot publish",
                    "Device last-seen status is tracked",
                ],
                priority="P0",
                hint="device|iot|sensor",
            )
            add(
                "Device management and alert rules",
                "Manage devices and configure threshold alert rules.",
                [
                    "Rules can be enabled/disabled",
                    "Breaches create alerts",
                    "Alerts record the triggering value",
                ],
                hint="alert|monitor",
            )
        if c.wants_realtime:
            add(
                "Presence and reconnection handling",
                "Show active collaborators and recover missed updates after reconnect.",
                [
                    "Presence expires after disconnect",
                    "Reconnect loads latest snapshot and missed events",
                    "Connection state is visible",
                ],
                priority="P0",
                hint="presence|reconnect|live",
            )
        if c.wants_data_intensive:
            add(
                "Pipeline orchestration and data quality checks",
                "Schedule pipeline runs and validate schema and freshness at each stage.",
                [
                    "Failures retry according to policy",
                    "Quality checks fail incomplete batches",
                    "Run history is visible",
                ],
                hint="pipeline|orchestrat|quality|etl",
            )
        if c.project_category == "mern_application":
            add(
                "MERN authentication and user isolation",
                "Register and sign in users with JWT and scope tasks to owners.",
                [
                    "Protected routes reject invalid tokens",
                    "Tasks are scoped to the owner",
                    "Passwords are hashed",
                ],
                priority="P0",
                hint="auth|jwt|mern",
            )
        if c.project_category == "database_application":
            add(
                "Schema validation and SQL/DDL export",
                "Validate entity relationships and export PostgreSQL DDL.",
                [
                    "Invalid relationships are flagged",
                    "Exported DDL runs on PostgreSQL",
                    "Schemas persist between sessions",
                ],
                priority="P0",
                hint="schema|sql|ddl|erd",
            )
        if c.project_category in {"fullstack_application", "backend_application", "api_service"}:
            add(
                "Core CRUD API and error handling",
                "Expose validated REST endpoints for the core workflow with consistent errors.",
                [
                    "Invalid payloads return 422 with details",
                    "Not-found and forbidden cases use correct status codes",
                    "Endpoints are covered by integration tests",
                ],
                priority="P0",
                hint="api|backend|crud|endpoint",
            )
        if c.project_category == "frontend_application":
            add(
                "Responsive pages and reusable components",
                "Build the primary pages with reusable components and clear states.",
                [
                    "Primary route renders without errors",
                    "Layout works at 390px and desktop widths",
                    "Loading, empty, and error states exist",
                ],
                priority="P0",
                hint="portfolio|frontend|website|react",
            )
        if not seeds:
            add(
                f"{c.application_type} core workflow",
                f"The application must implement the core workflow described: {description[:180]}",
                [
                    "The core workflow completes end to end",
                    "Invalid input is rejected with a clear error",
                    "The workflow is covered by tests",
                ],
                priority="P0",
                hint=description[:20],
            )

        # Order: P0 first, then P1/P2, then assign IDs
        priority_rank = {"P0": 0, "P1": 1, "P2": 2}
        ordered = sorted(seeds, key=lambda s: priority_rank.get(s["priority"], 1))
        return [
            FunctionalRequirement(
                id=f"FR-{index:03d}",
                title=seed["title"],
                description=seed["description"],
                priority=seed["priority"],
                source=seed["source"],
                acceptance_criteria=seed["criteria"],
                feature=seed["feature"],
            )
            for index, seed in enumerate(ordered, start=1)
        ]

    def _non_functional_requirements(
        self, description: str, c: ProjectClassification
    ) -> list[NonFunctionalRequirement]:
        items: list[NonFunctionalRequirement] = []
        seen: set[str] = set()
        category_hints: dict[str, str] = {
            "Performance": r"fast|performance|low latency|sub[- ]?second|real[- ]?time",
            "Scalability": r"scale|scalability|high traffic|millions|thousands of users",
            "Security": r"secure|security|encrypt|authentication|authorization",
            "Reliability": r"reliable|reliability|uptime|fault|availability",
            "Privacy": r"hipaa|phi|patient|medical|gdpr|privacy|personal data",
            "Compliance": r"audit|compliance|traceab",
            "Accessibility": r"accessible|accessibility|a11y|wcag",
            "Availability": r"offline|weak connection|edge",
            "Maintainability": r"maintain|maintainability|modular|tested",
            "Deployment": r"deploy|docker|cloud|local",
        }
        rationale = {
            "Performance": "Slow responses hurt the primary workflow.",
            "Scalability": "The design should not need a rewrite as usage grows.",
            "Security": "Authentication and input validation protect users and data.",
            "Reliability": "Failures should be contained and recoverable.",
            "Privacy": "Sensitive data needs minimisation and protection.",
            "Compliance": "Sensitive actions need an audit trail.",
            "Accessibility": "Primary workflows should be usable by everyone.",
            "Availability": "Users may operate on unreliable networks.",
            "Maintainability": "Clear modules and tests reduce future change risk.",
            "Deployment": "Reproducible environments reduce setup and release errors.",
        }
        for raw in c.non_functional_requirements:
            if ":" in raw:
                cat, requirement = raw.split(":", 1)
                cat = cat.strip()
                requirement = requirement.strip()
            else:
                cat, requirement = "Maintainability", raw.strip()
            key = requirement.lower()
            if key in seen:
                continue
            seen.add(key)
            hint = category_hints.get(cat, "")
            source = "confirmed" if hint and _match(description, hint) else "assumed"
            priority = "P0" if cat in {"Security", "Privacy"} and c.wants_auth else "P1"
            items.append(
                NonFunctionalRequirement(
                    id=f"NFR-{len(items) + 1:03d}",
                    category=cat,
                    requirement=requirement,
                    rationale=rationale.get(cat, "Keeps the product reliable and maintainable."),
                    priority=priority,  # type: ignore[arg-type]
                    source=source,  # type: ignore[arg-type]
                )
            )
        if c.wants_auth and not any(item.category == "Security" for item in items):
            items.append(
                NonFunctionalRequirement(
                    id=f"NFR-{len(items) + 1:03d}",
                    category="Security",
                    requirement="Security: authenticate requests and enforce role or owner checks on every protected operation.",
                    rationale=rationale["Security"],
                    priority="P0",
                    source="assumed",
                )
            )
        if not items:
            items.append(
                NonFunctionalRequirement(
                    id="NFR-001",
                    category="Maintainability",
                    requirement="Maintainability: keep modules separated and covered by automated tests.",
                    rationale=rationale["Maintainability"],
                    priority="P1",
                    source="assumed",
                )
            )
        return items

    def _roles(self, c: ProjectClassification) -> list[UserRole]:
        roles: list[UserRole] = []
        for index, role_name in enumerate(c.user_roles):
            purpose = c.target_users[index] if index < len(c.target_users) else ""
            goals = [purpose] if purpose else ["Complete the primary workflow"]
            roles.append(
                UserRole(
                    name=role_name,
                    description=purpose or f"Expected {role_name.lower()} of the application.",
                    goals=goals,
                )
            )
        if not roles:
            roles.append(
                UserRole(
                    name="End user",
                    description="Uses the application's core workflow.",
                    goals=["Complete the primary workflow"],
                )
            )
        return roles

    def _complexity(
        self,
        c: ProjectClassification,
        nodes: list[PlanNode],
        requirements: list[FunctionalRequirement],
    ) -> ComplexityEstimate:
        score = len(nodes) + len(requirements) // 2
        flags: list[str] = []
        if c.is_hybrid:
            score += 2
            flags.append("multiple application domains")
        if c.wants_ai_ml:
            score += 2
            flags.append("AI/ML pipeline")
        if c.wants_rag:
            score += 1
            flags.append("retrieval and vector search")
        if c.wants_cv:
            score += 2
            flags.append("deep-learning training")
        if c.wants_iot:
            score += 2
            flags.append("device and telemetry integration")
        if c.wants_realtime:
            score += 2
            flags.append("real-time collaboration")
        if c.wants_data_intensive:
            score += 2
            flags.append("large-scale data processing")
        if c.wants_auth:
            score += 1
            flags.append("authentication and authorisation")
        if c.wants_database:
            score += 1
            flags.append("persistent data model")
        level = "low" if score < 9 else ("medium" if score < 16 else "high")
        reasons = [
            f"{len(nodes)} architecture components and {len(requirements)} functional requirements",
            *[f"Includes {flag}" for flag in flags],
        ]
        return ComplexityEstimate(level=level, score=score, reasons=reasons)  # type: ignore[arg-type]

    def _architecture_requirements(
        self, c: ProjectClassification, nodes: list[PlanNode], req_count: int
    ) -> list[str]:
        reqs: list[str] = []
        if c.wants_frontend:
            reqs.append(
                f"Render {sum(1 for n in nodes if n.category == 'frontend')} frontend modules with typed API integration and clear states."
            )
        if c.wants_backend:
            reqs.append(
                "Expose validated API endpoints through a service layer with one consistent error shape."
            )
        if c.wants_auth:
            reqs.append(
                "Enforce authentication and role/organisation checks on protected routes and queries."
            )
        if c.wants_database:
            reqs.append(
                "Persist domain entities with keys, foreign keys, indexes, and versioned migrations."
            )
        if c.wants_rag:
            reqs.append(
                "Ingest documents into chunks, embed and index them, retrieve with citations, and evaluate groundedness."
            )
        if c.wants_cv:
            reqs.append(
                "Version datasets, run reproducible training jobs, evaluate models, and serve validated predictions."
            )
        if c.wants_ml and not c.wants_cv:
            reqs.append(
                "Validate datasets, build features, train and evaluate models, and version artifacts in a registry."
            )
        if c.wants_iot:
            reqs.append(
                "Authenticate devices, ingest MQTT telemetry into time-series storage, and evaluate alert rules."
            )
        if c.wants_realtime:
            reqs.append(
                "Keep authenticated WebSocket connections, synchronise shared state conflict-free, and persist event history."
            )
        if c.wants_data_intensive:
            reqs.append(
                "Run repeatable ingestion, transformation, orchestration, and data-quality checks into an analytics store."
            )
        if c.wants_deploy:
            reqs.append(
                "Provide container configuration, environment templates, and CI checks for reproducible deployment."
            )
        reqs.append(
            f"Cover the {req_count} functional requirements with traceable engineering tasks and automated checks."
        )
        return reqs

    # ------------------------------------------------------------------ #
    # Architecture summary, database, API
    # ------------------------------------------------------------------ #
    @staticmethod
    def _architecture_summary(category: str, name: str, node_count: int) -> str:
        intros = {
            "rag_application": "A document-ingestion and retrieval pipeline with grounded LLM answers, citations, and evaluation.",
            "computer_vision_application": "A dataset-to-inference computer vision pipeline with versioned models and evaluation.",
            "iot_application": "A device-to-dashboard telemetry pipeline with MQTT ingestion, time-series storage, and alerts.",
            "realtime_application": "A realtime collaborative system with WebSocket transport, presence, shared-state sync, and history.",
            "data_intensive_application": "A batch and stream data pipeline with transformation, orchestration, warehouse, and quality checks.",
            "ai_ml_application": "A reproducible machine-learning lifecycle from validated data to versioned models and inference.",
            "frontend_application": "A focused frontend application with reusable components and clear user flows.",
            "mern_application": "A MERN full-stack architecture with authenticated Express APIs and MongoDB persistence.",
            "database_application": "An interactive schema designer with validation and DDL export.",
        }
        intro = intros.get(
            category,
            "A modular full-stack application with clear client, API, service, and data boundaries.",
        )
        return f"{name}: {intro} The generated graph has {node_count} nodes."

    def _database_plan(self, description: str, c: ProjectClassification) -> DatabasePlan:
        entities: list[DatabaseEntity] = []
        names: set[str] = set()
        relationships: list[str] = []
        notes: list[str] = []

        def add_entity(
            name: str,
            purpose: str,
            columns: list[DatabaseColumn],
            *,
            rels: list[str] | None = None,
            indexes: list[str] | None = None,
            constraints: list[str] | None = None,
        ) -> None:
            key = name.lower()
            if key in names:
                return
            names.add(key)
            if not any(col.primary_key for col in columns):
                columns = [_id_col(), *columns]
            entities.append(
                DatabaseEntity(
                    name=name,
                    purpose=purpose,
                    columns=columns,
                    relationships=rels or [],
                    indexes=indexes or [],
                    constraints=constraints or [],
                )
            )
            for rel in rels or []:
                if rel not in relationships:
                    relationships.append(rel)

        has_auth = c.wants_auth
        has_tenancy = any("multi-organisation" in f.lower() for f in c.features)
        if has_auth:
            user_cols = [
                _col("email", "varchar(320)", nullable=False, unique=True, note="Normalised email"),
                _col("password_hash", "varchar(255)", nullable=False),
                _col("name", "varchar(200)", nullable=False),
                _col("is_active", "boolean", nullable=False),
                _created_col(),
            ]
            if has_tenancy:
                user_cols.append(_col("last_organisation_id", "uuid", note="FK organisations.id"))
            add_entity(
                "users",
                "Registered user accounts and credentials.",
                user_cols,
                indexes=["unique(email)"],
                constraints=["email must be unique and normalised"],
            )
            if has_tenancy:
                add_entity(
                    "organisations",
                    "Tenant boundary for organisations.",
                    [
                        _col("name", "varchar(200)", nullable=False),
                        _col("slug", "varchar(80)", nullable=False, unique=True),
                        _created_col(),
                    ],
                )
                add_entity(
                    "memberships",
                    "User role membership inside an organisation.",
                    [
                        _col("user_id", "uuid", nullable=False, note="FK users.id"),
                        _col("organisation_id", "uuid", nullable=False, note="FK organisations.id"),
                        _col("role", "varchar(32)", nullable=False, note="owner/admin/member"),
                        _created_col(),
                    ],
                    rels=["organisations 1..* memberships", "users 1..* memberships"],
                    constraints=["unique(user_id, organisation_id)"],
                    indexes=["index(organisation_id)"],
                )
                notes.append(
                    "Add organisation_id to every tenant-owned table and filter all queries by it."
                )
            add_entity(
                "sessions",
                "Server-side sessions or refresh tokens.",
                [
                    _col("user_id", "uuid", nullable=False, note="FK users.id"),
                    _col("token_hash", "varchar(64)", nullable=False, unique=True),
                    _col("expires_at", "timestamptz", nullable=False),
                    _created_col(),
                ],
                rels=["users 1..* sessions"],
                indexes=["index(user_id)", "index(expires_at)"],
            )

        owner_col = _col("owner_id", "uuid", note="FK users.id (required when auth is enabled)")
        if c.wants_rag:
            add_entity(
                "documents",
                "Uploaded source documents and extraction status.",
                [
                    owner_col,
                    _col("title", "varchar(300)", nullable=False),
                    _col("filename", "varchar(260)", nullable=False),
                    _col("content_hash", "varchar(64)", nullable=False, unique=True),
                    _col("source_type", "varchar(32)", nullable=False, note="pdf/markdown/text"),
                    _col("storage_path", "text", nullable=False),
                    _col("ingestion_status", "varchar(32)", nullable=False),
                    _col("error_message", "text"),
                    _created_col(),
                    _col("updated_at", "timestamptz", nullable=False),
                ],
                indexes=["index(content_hash)", "index(owner_id)"],
                constraints=["content_hash prevents duplicate ingestion"],
            )
            chunk_cols = [
                _col("document_id", "uuid", nullable=False, note="FK documents.id"),
                _col("chunk_index", "integer", nullable=False),
                _col("content", "text", nullable=False),
                _col("page_start", "integer"),
                _col("page_end", "integer"),
                _col("token_count", "integer", nullable=False),
                _col("metadata", "jsonb", nullable=False, note="source headings and offsets"),
                _col(
                    "embedding",
                    "vector(embedding_dimension)",
                    note="pgvector column; dimension must match the embedding model",
                ),
            ]
            add_entity(
                "document_chunks",
                "Retrievable chunks with source references and embedding vectors.",
                chunk_cols,
                rels=["documents 1..* document_chunks"],
                indexes=["index(document_id, chunk_index)", "vector index on embedding (HNSW)"],
                constraints=["unique(document_id, chunk_index)"],
            )
            add_entity(
                "answer_feedback",
                "Optional evaluation records for retrieved answers and citations.",
                [
                    _col("question", "text", nullable=False),
                    _col("answer", "text", nullable=False),
                    _col("citations", "jsonb", nullable=False),
                    _col("rating", "varchar(16)", note="up/down/abstain"),
                    _created_col(),
                ],
            )
        if c.wants_cv:
            add_entity(
                "datasets",
                "Versioned image datasets with provenance.",
                [
                    _col("name", "varchar(160)", nullable=False),
                    _col("version", "varchar(40)", nullable=False),
                    _col("storage_path", "text", nullable=False),
                    _col("record_count", "integer", nullable=False),
                    _col("schema_metadata", "jsonb", nullable=False),
                    _created_col(),
                ],
                constraints=["unique(name, version)"],
            )
            add_entity(
                "dataset_images",
                "Image records with labels and train/validation/test split.",
                [
                    _col("dataset_id", "uuid", nullable=False, note="FK datasets.id"),
                    _col("file_path", "text", nullable=False),
                    _col("checksum", "varchar(64)", nullable=False),
                    _col("label", "varchar(200)"),
                    _col("split", "varchar(16)", nullable=False, note="train/validation/test"),
                    _col("width", "integer"),
                    _col("height", "integer"),
                ],
                rels=["datasets 1..* dataset_images"],
                indexes=["index(dataset_id, split)"],
            )
            add_entity(
                "training_runs",
                "Reproducible training configuration, status, and metrics.",
                [
                    _col("dataset_id", "uuid", nullable=False, note="FK datasets.id"),
                    _col("model_name", "varchar(160)", nullable=False),
                    _col("config", "jsonb", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _col("metrics", "jsonb", nullable=False),
                    _col("artifact_path", "text"),
                    _col("started_at", "timestamptz"),
                    _col("finished_at", "timestamptz"),
                    _created_col(),
                ],
                rels=["datasets 1..* training_runs"],
            )
            add_entity(
                "model_versions",
                "Promoted model artifacts and their evaluation metrics.",
                [
                    _col("name", "varchar(160)", nullable=False),
                    _col("version", "varchar(40)", nullable=False),
                    _col("framework", "varchar(64)", nullable=False),
                    _col("artifact_path", "text"),
                    _col("metrics", "jsonb", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _created_col(),
                ],
                constraints=["unique(name, version)"],
            )
            add_entity(
                "predictions",
                "Inference requests and model outputs.",
                [
                    _col("model_version_id", "uuid", nullable=False, note="FK model_versions.id"),
                    _col("input_ref", "text", nullable=False, note="storage path or checksum"),
                    _col("label", "varchar(200)", nullable=False),
                    _col("confidence", "double precision"),
                    _col("latency_ms", "integer"),
                    _created_col(),
                ],
                rels=["model_versions 1..* predictions"],
            )
        if c.wants_ml and not c.wants_cv:
            add_entity(
                "datasets",
                "Registered training datasets with schema and version.",
                [
                    _col("name", "varchar(160)", nullable=False),
                    _col("version", "varchar(40)", nullable=False),
                    _col("source", "text", nullable=False),
                    _col("record_count", "integer", nullable=False),
                    _col("schema_json", "jsonb", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _created_col(),
                ],
            )
            add_entity(
                "training_runs",
                "Model training experiments and recorded metrics.",
                [
                    _col("dataset_id", "uuid", nullable=False, note="FK datasets.id"),
                    _col("model_type", "varchar(120)", nullable=False),
                    _col("params", "jsonb", nullable=False),
                    _col("metrics", "jsonb", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _col("artifact_path", "text"),
                    _created_col(),
                ],
                rels=["datasets 1..* training_runs"],
            )
            add_entity(
                "model_versions",
                "Versioned models with feature schema and evaluation metrics.",
                [
                    _col("name", "varchar(120)", nullable=False),
                    _col("version", "varchar(64)", nullable=False),
                    _col("framework", "varchar(64)", nullable=False),
                    _col("feature_schema", "jsonb", nullable=False),
                    _col("metrics", "jsonb", nullable=False),
                    _col("artifact_path", "text"),
                    _col("status", "varchar(32)", nullable=False),
                    _created_col(),
                ],
            )
            add_entity(
                "predictions",
                "Inference inputs and outputs associated with a model version.",
                [
                    _col("model_version_id", "uuid", nullable=False, note="FK model_versions.id"),
                    _col("input", "jsonb", nullable=False),
                    _col("output", "jsonb", nullable=False),
                    _created_col(),
                ],
                rels=["model_versions 1..* predictions"],
            )
        if c.wants_iot:
            add_entity(
                "devices",
                "Registered devices and their connection status.",
                [
                    _col("name", "varchar(200)", nullable=False),
                    _col("device_key", "varchar(120)", nullable=False, unique=True),
                    _col("status", "varchar(32)", nullable=False),
                    _col("last_seen_at", "timestamptz"),
                    _col("metadata", "jsonb", nullable=False),
                    _created_col(),
                ],
            )
            add_entity(
                "telemetry_readings",
                "Time-series sensor readings (partitioned by recorded_at).",
                [
                    _col("device_id", "uuid", nullable=False, note="FK devices.id"),
                    _col("metric", "varchar(120)", nullable=False),
                    _col("value", "double precision", nullable=False),
                    _col("recorded_at", "timestamptz", nullable=False),
                    _col("metadata", "jsonb", nullable=False),
                ],
                rels=["devices 1..* telemetry_readings"],
                indexes=["index(device_id, recorded_at desc)", "time partition by recorded_at"],
                constraints=["retention policy required before production"],
            )
            add_entity(
                "alert_rules",
                "Threshold rules evaluated against incoming telemetry.",
                [
                    _col("device_id", "uuid", note="FK devices.id; null means all devices"),
                    _col("metric", "varchar(120)", nullable=False),
                    _col("operator", "varchar(8)", nullable=False, note="gt/gte/lt/lte"),
                    _col("threshold", "double precision", nullable=False),
                    _col("enabled", "boolean", nullable=False),
                    _created_col(),
                ],
                rels=["devices 0..* alert_rules"],
            )
            add_entity(
                "alerts",
                "Triggered alert records and resolution state.",
                [
                    _col("rule_id", "uuid", nullable=False, note="FK alert_rules.id"),
                    _col("device_id", "uuid", nullable=False, note="FK devices.id"),
                    _col("value", "double precision", nullable=False),
                    _col("triggered_at", "timestamptz", nullable=False),
                    _col("resolved_at", "timestamptz"),
                ],
                rels=["alert_rules 1..* alerts", "devices 1..* alerts"],
                indexes=["index(device_id, triggered_at desc)"],
            )
        if c.wants_realtime:
            add_entity(
                "boards",
                "Collaborative boards/documents with latest snapshot.",
                [
                    owner_col,
                    _col("title", "varchar(200)", nullable=False),
                    _col("snapshot", "jsonb", nullable=False),
                    _created_col(),
                    _col("updated_at", "timestamptz", nullable=False),
                ],
            )
            add_entity(
                "board_events",
                "Ordered operations applied to a board for history and replay.",
                [
                    _col("board_id", "uuid", nullable=False, note="FK boards.id"),
                    _col("actor_id", "uuid", note="FK users.id"),
                    _col("sequence", "bigint", nullable=False),
                    _col("operation", "jsonb", nullable=False),
                    _created_col(),
                ],
                rels=["boards 1..* board_events"],
                indexes=["unique(board_id, sequence)"],
                constraints=["sequence is assigned server-side per board"],
            )
            notes.append(
                "Presence and cursor state are ephemeral; keep them in memory for one server "
                "or in Redis when running multiple server instances."
            )
        if c.wants_data_intensive:
            add_entity(
                "ingestion_batches",
                "Batch records for each ingestion run.",
                [
                    _col("source", "varchar(200)", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _col("record_count", "integer", nullable=False),
                    _col("started_at", "timestamptz"),
                    _col("finished_at", "timestamptz"),
                    _created_col(),
                ],
            )
            add_entity(
                "raw_events",
                "Raw ingested events before transformation.",
                [
                    _col("batch_id", "uuid", nullable=False, note="FK ingestion_batches.id"),
                    _col("payload", "jsonb", nullable=False),
                    _col("received_at", "timestamptz", nullable=False),
                ],
                rels=["ingestion_batches 1..* raw_events"],
                indexes=["time partition by received_at"],
            )
            add_entity(
                "transformed_records",
                "Curated records produced by transformation jobs.",
                [
                    _col("source_event_id", "uuid", note="FK raw_events.id"),
                    _col("entity_key", "varchar(200)", nullable=False),
                    _col("attributes", "jsonb", nullable=False),
                    _col("processed_at", "timestamptz", nullable=False),
                ],
                rels=["raw_events 1..* transformed_records"],
                indexes=["index(entity_key)", "index(processed_at)"],
            )
            add_entity(
                "pipeline_runs",
                "Orchestrated pipeline run history and errors.",
                [
                    _col("pipeline_name", "varchar(200)", nullable=False),
                    _col("run_id", "varchar(120)", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _col("error_message", "text"),
                    _col("started_at", "timestamptz"),
                    _col("finished_at", "timestamptz"),
                    _created_col(),
                ],
            )
            add_entity(
                "data_quality_checks",
                "Validation outcomes attached to pipeline runs.",
                [
                    _col("pipeline_run_id", "uuid", nullable=False, note="FK pipeline_runs.id"),
                    _col("check_name", "varchar(160)", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _col("details", "jsonb", nullable=False),
                    _col("checked_at", "timestamptz", nullable=False),
                ],
                rels=["pipeline_runs 1..* data_quality_checks"],
            )

        feature_entity_rules: list[tuple[str, str, str, list[DatabaseColumn]]] = [
            (
                "Task management and status tracking",
                "tasks",
                "User-scoped tasks with status and priority.",
                [
                    owner_col,
                    _col("title", "varchar(300)", nullable=False),
                    _col("description", "text"),
                    _col("status", "varchar(32)", nullable=False, note="todo/in_progress/done"),
                    _col("priority", "varchar(16)", nullable=False),
                    _col("due_date", "date"),
                    _created_col(),
                    _col("updated_at", "timestamptz", nullable=False),
                ],
            ),
            (
                "Product catalogue and checkout",
                "products",
                "Sellable products with price and stock.",
                [
                    _col("name", "varchar(240)", nullable=False),
                    _col("description", "text"),
                    _col("price_cents", "integer", nullable=False),
                    _col("currency", "varchar(8)", nullable=False),
                    _col("stock", "integer", nullable=False),
                    _created_col(),
                ],
            ),
            (
                "Product catalogue and checkout",
                "orders",
                "Customer orders and payment status.",
                [
                    _col("customer_email", "varchar(320)", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _col("total_cents", "integer", nullable=False),
                    _col("provider_reference", "varchar(200)", note="payment provider id"),
                    _created_col(),
                ],
            ),
            (
                "Product catalogue and checkout",
                "order_items",
                "Line items belonging to an order.",
                [
                    _col("order_id", "uuid", nullable=False, note="FK orders.id"),
                    _col("product_id", "uuid", nullable=False, note="FK products.id"),
                    _col("quantity", "integer", nullable=False),
                    _col("unit_price_cents", "integer", nullable=False),
                ],
            ),
            (
                "Portfolio showcase and enquiry flow",
                "enquiries",
                "Visitor enquiries captured from the site.",
                [
                    _col("name", "varchar(200)", nullable=False),
                    _col("email", "varchar(320)", nullable=False),
                    _col("message", "text", nullable=False),
                    _col("status", "varchar(32)", nullable=False),
                    _created_col(),
                ],
            ),
            (
                "Notifications and alerts",
                "notifications",
                "In-app notifications and read state.",
                [
                    _col("user_id", "uuid", note="FK users.id"),
                    _col("type", "varchar(64)", nullable=False),
                    _col("payload", "jsonb", nullable=False),
                    _col("read_at", "timestamptz"),
                    _created_col(),
                ],
            ),
            (
                "Multi-organisation tenancy and data isolation",
                "organisations",
                "Tenant boundary for organisations.",
                [
                    _col("name", "varchar(200)", nullable=False),
                    _col("slug", "varchar(80)", nullable=False, unique=True),
                    _created_col(),
                ],
            ),
            (
                "Multi-organisation tenancy and data isolation",
                "memberships",
                "User role membership inside an organisation.",
                [
                    _col("user_id", "uuid", nullable=False, note="FK users.id"),
                    _col("organisation_id", "uuid", nullable=False, note="FK organisations.id"),
                    _col("role", "varchar(32)", nullable=False),
                    _created_col(),
                ],
            ),
        ]
        if c.wants_database:
            for feature, entity_name, purpose, cols in feature_entity_rules:
                if feature in c.features:
                    add_entity(entity_name, purpose, cols)
        if c.wants_auth and any(
            _match(description, p)
            for p in (r"audit", r"medical|patient|health|hipaa|gdpr|compliance")
        ):
            add_entity(
                "audit_logs",
                "Immutable audit trail for sensitive actions.",
                [
                    _col("actor_id", "uuid", note="FK users.id"),
                    _col("action", "varchar(120)", nullable=False),
                    _col("entity_type", "varchar(80)"),
                    _col("entity_id", "uuid"),
                    _col("metadata", "jsonb", nullable=False),
                    _created_col(),
                ],
                indexes=["index(actor_id, created_at)", "index(entity_type, entity_id)"],
            )
        if c.wants_database and not entities:
            add_entity(
                "records",
                "Generic core record table; rename to the project's main domain entity before implementation.",
                [
                    owner_col,
                    _col("title", "varchar(300)", nullable=False),
                    _col("data", "jsonb", nullable=False),
                    _created_col(),
                    _col("updated_at", "timestamptz", nullable=False),
                ],
                indexes=["index(owner_id)"],
            )
            notes.append(
                "The description did not name a specific domain entity; replace the generic "
                "'records' table with real project entities during refinement."
            )
        if c.wants_mern or "MongoDB" in c.required_stack:
            notes.append(
                "MongoDB is selected: implement these shapes as collections with Mongoose schemas."
            )
        return DatabasePlan(entities=entities, relationships=relationships, notes=notes)

    def _api_plan(self, description: str, c: ProjectClassification) -> ApiPlan:
        endpoints: list[ApiEndpoint] = []

        def add(
            method: str,
            path: str,
            purpose: str,
            auth: str = "Required",
            request_model: str | None = None,
            response_model: str | None = None,
        ) -> None:
            if any(e.method == method and e.path == path for e in endpoints):
                return
            endpoints.append(
                ApiEndpoint(
                    method=method,  # type: ignore[arg-type]
                    path=path,
                    purpose=purpose,
                    auth=auth,
                    request_model=request_model,
                    response_model=response_model,
                )
            )

        add("GET", "/health", "Liveness and readiness check.", "Public")
        if c.wants_auth:
            add("POST", "/api/v1/auth/register", "Register a user account.", "Public")
            add("POST", "/api/v1/auth/login", "Sign in and issue a session or tokens.", "Public")
            add("POST", "/api/v1/auth/logout", "Revoke the current session.", "Required")
            add("GET", "/api/v1/auth/me", "Return the current user and roles.", "Required")
        if c.wants_rag:
            add(
                "POST",
                "/api/v1/documents",
                "Upload a document and queue extraction/embedding.",
                "Required",
            )
            add("GET", "/api/v1/documents", "List documents with ingestion status.", "Required")
            add(
                "GET",
                "/api/v1/documents/{document_id}",
                "Get document metadata and extraction status.",
                "Required",
            )
            add(
                "DELETE",
                "/api/v1/documents/{document_id}",
                "Remove a document, its chunks, and vectors.",
                "Required",
            )
            add(
                "POST",
                "/api/v1/search",
                "Semantic search over document chunks.",
                "Required",
                "SearchRequest",
                "SearchResponse",
            )
            add(
                "POST",
                "/api/v1/answers",
                "Answer a question from retrieved context with citations.",
                "Required",
                "QuestionRequest",
                "AnswerResponse",
            )
        if c.wants_cv:
            add("POST", "/api/v1/datasets", "Create or register a dataset version.", "Required")
            add(
                "POST",
                "/api/v1/datasets/{dataset_id}/images",
                "Upload labelled images to a dataset.",
                "Required",
            )
            add("POST", "/api/v1/training-runs", "Start a training or fine-tuning run.", "Required")
            add(
                "GET",
                "/api/v1/training-runs/{run_id}",
                "Get training status and metrics.",
                "Required",
            )
            add(
                "POST",
                "/api/v1/inference/vision",
                "Run a vision prediction with the active model.",
                "Required",
            )
        if c.wants_ml and not c.wants_cv:
            add(
                "POST",
                "/api/v1/datasets",
                "Register a dataset and validate its schema.",
                "Required",
            )
            add(
                "POST",
                "/api/v1/training-runs",
                "Start training and evaluation for a model type.",
                "Required",
            )
            add("GET", "/api/v1/models", "List versioned models with metrics.", "Required")
            add("POST", "/api/v1/inference", "Run inference with a versioned model.", "Required")
        if c.wants_iot:
            add("POST", "/api/v1/devices", "Register a device and issue credentials.", "Required")
            add(
                "GET", "/api/v1/devices", "List devices with status and last-seen time.", "Required"
            )
            add(
                "POST",
                "/api/v1/telemetry",
                "Ingest telemetry reading (HTTP fallback to MQTT).",
                "Device credential",
            )
            add(
                "GET",
                "/api/v1/devices/{device_id}/telemetry",
                "Query device telemetry by time range.",
                "Required",
            )
            add("POST", "/api/v1/alert-rules", "Create a threshold alert rule.", "Required")
            add("GET", "/api/v1/alerts", "List triggered alerts and resolution state.", "Required")
        if c.wants_realtime:
            add("GET", "/api/v1/boards", "List collaborative boards.", "Required")
            add("POST", "/api/v1/boards", "Create a board.", "Required")
            add(
                "GET",
                "/api/v1/boards/{board_id}",
                "Get the latest board snapshot and event sequence.",
                "Required",
            )
            add(
                "GET",
                "/api/v1/ws/boards/{board_id}",
                "WebSocket upgrade endpoint for live collaboration.",
                "Required",
            )
        if c.wants_data_intensive:
            add("POST", "/api/v1/ingestion/batches", "Start a batch ingestion run.", "Required")
            add(
                "POST",
                "/api/v1/pipelines/{pipeline_name}/runs",
                "Trigger a pipeline run.",
                "Required",
            )
            add("GET", "/api/v1/pipeline-runs", "List pipeline runs and statuses.", "Required")
            add("POST", "/api/v1/analytics/query", "Run a bounded analytical query.", "Required")
        if c.project_category == "database_application":
            add("GET", "/api/v1/schemas", "List saved database schemas.", "Required")
            add("POST", "/api/v1/schemas", "Create or update a schema design.", "Required")
            add(
                "POST",
                "/api/v1/schemas/{schema_id}/validate",
                "Validate entities and relationships.",
                "Required",
            )
            add(
                "GET",
                "/api/v1/schemas/{schema_id}/ddl",
                "Export PostgreSQL DDL for a schema.",
                "Required",
            )
        if "Task management and status tracking" in c.features:
            add("GET", "/api/v1/tasks", "List and filter tasks for the current user.", "Required")
            add("POST", "/api/v1/tasks", "Create a task.", "Required")
            add("PATCH", "/api/v1/tasks/{task_id}", "Update task fields or status.", "Required")
            add(
                "DELETE",
                "/api/v1/tasks/{task_id}",
                "Delete a task owned by the current user.",
                "Required",
            )
        if "Product catalogue and checkout" in c.features:
            add("GET", "/api/v1/products", "List products.", "Public")
            add("POST", "/api/v1/orders", "Create an order and start checkout.", "Required")
        if "Portfolio showcase and enquiry flow" in c.features:
            add("POST", "/api/v1/enquiries", "Submit a visitor enquiry.", "Public")
        if "Notifications and alerts" in c.features or "Real-time notifications" in c.features:
            add(
                "GET",
                "/api/v1/notifications",
                "List notifications for the current user.",
                "Required",
            )
            add(
                "PATCH",
                "/api/v1/notifications/{notification_id}/read",
                "Mark a notification read.",
                "Required",
            )
        generic_resource = None
        if c.wants_database and not endpoints[1:]:
            generic_resource = "records"
        elif (
            c.wants_backend
            and c.project_category == "fullstack_application"
            and len(endpoints) <= 1
        ):
            generic_resource = "records"
        if generic_resource:
            add("GET", f"/api/v1/{generic_resource}", "List records.", "Required")
            add("POST", f"/api/v1/{generic_resource}", "Create a record.", "Required")
            add(
                "PATCH", f"/api/v1/{generic_resource}/{{record_id}}", "Update a record.", "Required"
            )
            add(
                "DELETE",
                f"/api/v1/{generic_resource}/{{record_id}}",
                "Delete a record.",
                "Required",
            )
        notes: list[str] = []
        if c.wants_realtime:
            notes.append(
                "WebSocket endpoint uses the same authentication as REST and broadcasts ordered events."
            )
        if any("graphql" in t.lower() for t in c.detected_technologies) or _match(
            description, r"\bgraphql\b"
        ):
            notes.append(
                "GraphQL was mentioned; keep REST endpoints or expose one /graphql endpoint with persisted queries."
            )
        if c.wants_auth:
            notes.append(
                "All /api/v1 routes except auth entry points and /health require authentication."
            )
        return ApiPlan(
            style="REST",
            endpoints=endpoints,
            notes=notes,
        )

    # ------------------------------------------------------------------ #
    # Roadmap, tasks, decisions, risks
    # ------------------------------------------------------------------ #
    def _roadmap(self, c: ProjectClassification) -> list[RoadmapPhase]:
        phases: list[RoadmapPhase] = []

        def add_phase(
            phase_id: str,
            name: str,
            objective: str,
            tasks: list[str],
            dependencies: list[str],
            deliverables: list[str],
            acceptance: list[str],
            risks: list[str],
        ) -> None:
            phases.append(
                RoadmapPhase(
                    id=phase_id,
                    name=name,
                    objective=objective,
                    tasks=tasks,
                    dependencies=dependencies,
                    deliverables=deliverables,
                    acceptance_criteria=acceptance,
                    risks=risks,
                )
            )

        foundation_tasks = [
            "Initialise repository structure and module boundaries",
            "Create environment variable templates without secrets",
            "Configure lint, type checks, and baseline tests",
        ]
        if c.wants_database:
            foundation_tasks.append("Create initial database migration and local schema")
        add_phase(
            "phase-1-foundation",
            "Foundation and Project Setup",
            "Create a reproducible project skeleton with checks and environment templates.",
            foundation_tasks,
            [],
            ["Runnable local environment", "Baseline checks", "Environment template"],
            ["Fresh checkout starts with the documented commands", "CI runs lint and tests"],
            ["Tooling drift if versions are not pinned"],
        )

        if c.wants_auth:
            add_phase(
                "phase-2-auth",
                "Authentication and Access Control",
                "Implement secure sign-in, session verification, and permission checks.",
                [
                    "Implement user registration, login, and password hashing",
                    "Add session or token verification middleware",
                    "Enforce owner and role checks on protected routes",
                ],
                ["phase-1-foundation"],
                ["Auth endpoints", "Access policy tests"],
                [
                    "Protected routes return 401 without a valid session",
                    "Users only access their own data",
                ],
                ["Session or token configuration mistakes", "Missing access checks on new routes"],
            )

        if c.wants_backend and c.wants_database:
            add_phase(
                "phase-3-core-api",
                "Domain Data Model and Core API",
                "Create the domain schema and expose validated core API endpoints.",
                [
                    "Implement migrations for the planned entities",
                    "Build service-layer operations with validation and error handling",
                    "Expose documented REST endpoints for the core workflow",
                ],
                ["phase-1-foundation"] + (["phase-2-auth"] if c.wants_auth else []),
                ["Database migrations", "Core REST API", "API integration tests"],
                ["Invalid payloads return 422", "Core workflow persists and reloads correctly"],
                ["Missing constraints or indexes on hot queries", "Inconsistent error shapes"],
            )

        if c.wants_rag:
            add_phase(
                "phase-rag",
                "Document Ingestion and Retrieval",
                "Build the ingestion-to-retrieval pipeline with citations.",
                [
                    "Implement document upload, validation, extraction, and chunking",
                    "Generate embeddings and index chunks in the vector store",
                    "Implement semantic search with metadata filters",
                ],
                ["phase-1-foundation"] + (["phase-3-core-api"] if c.wants_database else []),
                ["Ingestion pipeline", "Vector index", "Search endpoint"],
                [
                    "Supported files are parsed with source references",
                    "Search returns ranked chunks with citations metadata",
                ],
                ["Poor extraction on scanned PDFs", "Embedding dimension mismatch"],
            )
            add_phase(
                "phase-rag-answers",
                "Grounded Answer Generation and Evaluation",
                "Generate cited answers from retrieved context and measure quality.",
                [
                    "Implement grounded answer endpoint with insufficient-context fallback",
                    "Keep model provider behind an adapter with recorded fallback",
                    "Create a fixed evaluation question set and run retrieval/answer metrics",
                ],
                ["phase-rag"],
                ["Answer endpoint", "Evaluation report"],
                [
                    "Answers cite sources and refuse when context is insufficient",
                    "Evaluation runs on every change",
                ],
                ["Hallucinated answers when retrieval misses context"],
            )
        if c.wants_cv:
            add_phase(
                "phase-cv-data",
                "Dataset and Preprocessing Pipeline",
                "Ingest, version, and preprocess image datasets with reproducible splits.",
                [
                    "Implement dataset storage and version metadata",
                    "Implement image validation, preprocessing, and augmentation",
                    "Create reproducible train/validation/test splits",
                ],
                ["phase-1-foundation"],
                ["Dataset registry", "Preprocessing pipeline"],
                ["Dataset version is immutable", "Splits are reproducible and recorded"],
                ["Insufficient or biased training data"],
            )
            add_phase(
                "phase-cv-train",
                "Model Training, Evaluation, and Inference",
                "Train, evaluate, version, and serve the vision model.",
                [
                    "Configure a pretrained vision model for fine-tuning",
                    "Implement training runs with checkpointing and metric logging",
                    "Evaluate on held-out data and promote only evaluated versions",
                    "Serve inference with input validation and error handling",
                ],
                ["phase-cv-data"],
                ["Training pipeline", "Model registry entries", "Inference endpoint"],
                ["Metrics are recorded per run", "Inference returns validated predictions"],
                ["GPU availability and training cost", "Model drift after launch"],
            )
        if c.wants_ml and not c.wants_cv:
            add_phase(
                "phase-ml",
                "Machine Learning Lifecycle",
                "Move from validated data to evaluated, versioned, served models.",
                [
                    "Implement dataset validation and shared preprocessing",
                    "Train candidate models and persist evaluation metrics",
                    "Register model versions with feature schema and artifact path",
                    "Serve inference through the backend with error handling",
                ],
                ["phase-1-foundation"] + (["phase-3-core-api"] if c.wants_database else []),
                ["Training pipeline", "Model registry", "Inference endpoint"],
                ["Only evaluated models can be served", "Metrics and feature schema are persisted"],
                ["Data leakage between splits", "Model drift over time"],
            )
        if c.wants_iot:
            add_phase(
                "phase-iot-ingest",
                "Device Connectivity and Telemetry Ingestion",
                "Connect devices over MQTT and store time-series telemetry reliably.",
                [
                    "Configure authenticated MQTT broker and topic permissions",
                    "Implement firmware publish flow with reconnect and retry",
                    "Implement telemetry validation and time-series persistence",
                ],
                ["phase-1-foundation"],
                ["Broker configuration", "Firmware sample", "Telemetry ingestion"],
                [
                    "Device credentials are validated",
                    "Readings persist with timestamps and device id",
                ],
                ["Unstable device connectivity", "Telemetry volume growth"],
            )
            add_phase(
                "phase-iot-alerts",
                "Device Management and Alerting",
                "Manage devices and raise alerts on threshold breaches.",
                [
                    "Implement device registration and revocation",
                    "Implement alert rules and rule evaluation on telemetry",
                    "Expose device and alert APIs for the UI",
                ],
                ["phase-iot-ingest"],
                ["Device API", "Alert engine"],
                ["Threshold breaches create alerts with values", "Revoked devices cannot publish"],
                ["Alert storms from noisy sensors"],
            )
        if c.wants_realtime:
            add_phase(
                "phase-realtime",
                "Realtime Transport and Shared State",
                "Build the WebSocket transport, presence, and conflict-free sync.",
                [
                    "Implement authenticated WebSocket gateway and room routing",
                    "Implement presence and reconnect handling",
                    "Implement shared-state sync with snapshots and ordered events",
                ],
                ["phase-1-foundation"] + (["phase-2-auth"] if c.wants_auth else []),
                ["WebSocket gateway", "Shared-state sync", "Event persistence"],
                [
                    "Two clients see each other's updates",
                    "Reconnect restores latest state without loss",
                ],
                ["Concurrent edit conflicts", "WebSocket scaling across instances"],
            )
        if c.wants_data_intensive:
            add_phase(
                "phase-data",
                "Data Ingestion, Transformation, and Orchestration",
                "Build repeatable pipelines with quality checks and an analytics store.",
                [
                    "Implement batch and stream ingestion with schema validation",
                    "Implement transformation jobs and curated datasets",
                    "Configure orchestration, retries, and run history",
                    "Add data quality checks and warehouse queries",
                ],
                ["phase-1-foundation"],
                ["Ingestion pipeline", "Orchestrated runs", "Analytics tables"],
                [
                    "Pipeline runs are idempotent and observable",
                    "Quality checks fail incomplete batches",
                ],
                ["Schema drift breaking downstream jobs", "Compute and storage cost growth"],
            )
        if c.wants_frontend:
            deps = ["phase-1-foundation"]
            if any(p.id == "phase-3-core-api" for p in phases):
                deps.append("phase-3-core-api")
            elif any(p.id == "phase-realtime" for p in phases):
                deps.append("phase-realtime")
            add_phase(
                "phase-frontend",
                "Frontend Experience",
                "Build the primary UI flows with loading, empty, and error states.",
                [
                    "Build page layout and routing",
                    "Implement reusable components and state management",
                    "Integrate typed API client and handle failures",
                ],
                deps,
                ["Primary pages", "Reusable component library"],
                [
                    "Primary workflow works on desktop and 390px screens",
                    "Error and empty states are visible",
                ],
                ["API contract drift during backend changes"],
            )
        if c.wants_deploy or c.external_integrations:
            add_phase(
                "phase-integration",
                "Integrations and Deployment",
                "Connect external services and make deployment reproducible.",
                [
                    "Implement external integrations through server-side adapters",
                    "Create container configuration and environment templates",
                    "Add health checks and deployment runbook",
                ],
                ["phase-1-foundation"],
                ["Integration adapters", "Container config", "Deployment runbook"],
                ["Secrets stay in environment variables", "Health check reports service status"],
                ["Webhook signature or secret handling mistakes"],
            )
        add_phase(
            "phase-final",
            "Hardening, Testing, and Release",
            "Verify requirements end to end and release with clear checks.",
            [
                "Add integration tests for the main workflows",
                "Review security, permissions, and error handling",
                "Run production build and document release steps",
            ],
            [p.id for p in phases],
            ["Test report", "Release checklist"],
            ["All automated tests pass", "No secret keys are present in the repository"],
            ["Late regressions from untested paths"],
        )
        return phases

    def _tasks(
        self,
        c: ProjectClassification,
        nodes: list[PlanNode],
        edges: list[PlanEdge],
        roadmap: list[RoadmapPhase],
    ) -> list[EngineeringTask]:
        seed_map: dict[str, tuple[str, str, str, list[str], str, str]] = {
            "fe-pages": (
                "Build pages and routing",
                "Create the routed pages for the primary user flows.",
                "frontend",
                ["Routes render with loading, empty, and error states"],
                "P0",
                "medium",
            ),
            "fe-components": (
                "Build reusable UI component system",
                "Create shared components and design tokens used by the pages.",
                "frontend",
                ["Shared components are reused across pages", "Keyboard focus is visible"],
                "P1",
                "medium",
            ),
            "fe-kanban": (
                "Build Kanban board and search UI",
                "Implement status columns, task cards, search, and filtering.",
                "frontend",
                ["Tasks move between status columns", "Search and filters update the list"],
                "P1",
                "medium",
            ),
            "fe-erd-canvas": (
                "Build interactive ERD canvas",
                "Implement draggable entities, fields, and relationship editing.",
                "frontend",
                [
                    "Entities and relationships render and persist",
                    "Validation errors are shown clearly",
                ],
                "P0",
                "high",
            ),
            "rt-client": (
                "Build collaborative workspace UI",
                "Implement shared canvas, live cursors, and connection state UI.",
                "frontend",
                ["Presence and remote updates appear live", "Reconnect state is visible"],
                "P0",
                "high",
            ),
            "be-api": (
                "Implement REST API controllers and validation",
                "Create endpoints with request validation, auth checks, and consistent errors.",
                "backend",
                ["Endpoints match the API plan", "Invalid input returns 422"],
                "P0",
                "medium",
            ),
            "be-services": (
                "Implement domain services",
                "Build service-layer operations and transactions for the core workflow.",
                "backend",
                ["Domain rules are covered by unit tests", "Services enforce authorization scope"],
                "P0",
                "medium",
            ),
            "be-notifications": (
                "Implement notification delivery",
                "Create notifications and deliver them through retry-safe handlers.",
                "backend",
                ["Notifications are created and readable", "Failures are logged or retried"],
                "P1",
                "medium",
            ),
            "be-tenancy": (
                "Enforce multi-organisation isolation",
                "Resolve the active organisation and scope every query and role check.",
                "backend",
                ["Cross-organisation access is denied", "Membership roles are enforced"],
                "P0",
                "high",
            ),
            "auth-core": (
                "Implement authentication and session verification",
                "Register/login users, hash passwords, and protect routes.",
                "security",
                ["Protected routes reject invalid sessions", "Passwords use a strong KDF"],
                "P0",
                "medium",
            ),
            "db-schema": (
                "Create database schema and migrations",
                "Implement entities, keys, indexes, and migrations from the database plan.",
                "database",
                ["Migrations apply from a clean database", "Constraints and indexes exist"],
                "P0",
                "medium",
            ),
            "rag-ingest": (
                "Implement document ingestion and text extraction",
                "Validate uploads, extract text, chunk content, and preserve source references.",
                "ai",
                [
                    "Supported files parse into chunks with references",
                    "Failures record a clear status",
                ],
                "P0",
                "high",
            ),
            "rag-embedding": (
                "Implement embedding generation and indexing",
                "Generate embeddings and store them with chunk metadata.",
                "ai",
                ["Embeddings are stored for every chunk", "Re-indexing is idempotent"],
                "P0",
                "high",
            ),
            "rag-vector": (
                "Implement vector search and retrieval",
                "Query nearest chunks with metadata filters and optional reranking.",
                "ai",
                ["Search returns ranked chunks with document ids", "Empty results are handled"],
                "P0",
                "high",
            ),
            "rag-llm": (
                "Implement grounded answer generation with citations",
                "Generate answers from retrieved context and refuse when context is insufficient.",
                "ai",
                ["Every answer cites sources", "Insufficient context triggers refusal"],
                "P0",
                "high",
            ),
            "rag-eval": (
                "Build RAG evaluation checks",
                "Create a fixed question set and run retrieval/answer metrics.",
                "testing",
                [
                    "Evaluation reports retrieval and grounded metrics",
                    "Evaluation runs in CI or on demand",
                ],
                "P1",
                "medium",
            ),
            "cv-dataset": (
                "Implement dataset management and versioning",
                "Store dataset versions, labels, and reproducible splits.",
                "ai",
                ["Dataset versions are immutable", "Splits are recorded"],
                "P0",
                "high",
            ),
            "cv-preprocess": (
                "Implement image preprocessing pipeline",
                "Validate, resize, normalise, and augment images.",
                "ai",
                [
                    "Invalid images are rejected",
                    "Preprocessing is shared by training and inference",
                ],
                "P1",
                "medium",
            ),
            "cv-model": (
                "Configure vision model architecture",
                "Select and configure the pretrained vision model.",
                "ai",
                ["Model configuration is recorded", "Input/output shapes are documented"],
                "P1",
                "medium",
            ),
            "cv-training": (
                "Implement training and fine-tuning pipeline",
                "Run training jobs with checkpoints and metric logging.",
                "ai",
                ["Runs record config and metrics", "Checkpoints are saved"],
                "P0",
                "high",
            ),
            "cv-evaluation": (
                "Implement model evaluation",
                "Evaluate promoted candidates on held-out data.",
                "testing",
                ["Metrics are persisted per run", "Only evaluated models can be served"],
                "P1",
                "medium",
            ),
            "cv-inference": (
                "Implement vision inference endpoint",
                "Serve validated model predictions with error handling.",
                "ai",
                ["Valid images return label and score", "Invalid input returns 422"],
                "P0",
                "high",
            ),
            "ml-ingest": (
                "Implement data ingestion and feature engineering",
                "Validate datasets and build shared preprocessing/features.",
                "ai",
                ["Invalid rows are rejected with reasons", "Feature schema is recorded"],
                "P0",
                "high",
            ),
            "ml-training": (
                "Implement model training and selection",
                "Train candidate models and compare validation metrics.",
                "ai",
                ["Metrics are logged per model", "Best model selection is deterministic"],
                "P0",
                "high",
            ),
            "ml-inference": (
                "Implement model inference and evaluation",
                "Load versioned models and serve validated predictions.",
                "ai",
                ["Inference records model version", "Malformed input returns 422"],
                "P0",
                "high",
            ),
            "ml-registry": (
                "Implement model registry and versioning",
                "Persist model versions, feature schema, metrics, and artifact paths.",
                "ai",
                ["Model versions are listed with metrics", "Only ready models can be served"],
                "P1",
                "medium",
            ),
            "iot-device": (
                "Implement device firmware publishing",
                "Publish sensor readings over MQTT with reconnect and retry.",
                "iot",
                ["Sample firmware connects and publishes", "Reconnect works after network loss"],
                "P1",
                "high",
            ),
            "iot-gateway": (
                "Configure authenticated MQTT gateway",
                "Set up broker authentication and topic permissions.",
                "iot",
                ["Unauthenticated clients are rejected", "Topic permissions isolate devices"],
                "P0",
                "medium",
            ),
            "iot-ingest": (
                "Implement telemetry ingestion service",
                "Validate and persist incoming device telemetry.",
                "backend",
                [
                    "Readings are stored with device and timestamp",
                    "Malformed payloads are rejected",
                ],
                "P0",
                "medium",
            ),
            "iot-store": (
                "Configure time-series telemetry storage",
                "Create partitioned time-series tables with retention.",
                "database",
                ["Time-range queries use indexes", "Retention policy is documented"],
                "P1",
                "medium",
            ),
            "iot-rules": (
                "Implement alert rule evaluation",
                "Evaluate thresholds on telemetry and create alerts.",
                "backend",
                ["Breaches create alerts with values", "Disabled rules are skipped"],
                "P1",
                "medium",
            ),
            "rt-gateway": (
                "Implement WebSocket gateway",
                "Authenticate connections and route room events.",
                "backend",
                [
                    "Authenticated sockets join only allowed rooms",
                    "Disconnect cleans up connection state",
                ],
                "P0",
                "high",
            ),
            "rt-presence": (
                "Implement presence and session state",
                "Track active users and cursors with expiry.",
                "backend",
                ["Presence expires after disconnect", "Cursors broadcast to room members"],
                "P1",
                "medium",
            ),
            "rt-sync": (
                "Implement shared-state synchronisation",
                "Apply ordered updates and merge concurrent edits.",
                "backend",
                ["Concurrent edits merge without loss", "Server sequence is monotonic"],
                "P0",
                "high",
            ),
            "rt-store": (
                "Persist board snapshots and events",
                "Store snapshots and ordered operations for replay.",
                "database",
                ["Snapshots reload correctly", "Event history replays to the same state"],
                "P0",
                "medium",
            ),
            "data-ingest": (
                "Implement batch and stream ingestion",
                "Ingest records with schema validation and idempotency.",
                "data",
                ["Duplicate batches are idempotent", "Invalid batches fail with reasons"],
                "P0",
                "high",
            ),
            "data-transform": (
                "Implement transformation and modelling jobs",
                "Transform raw events into curated records.",
                "data",
                ["Transformations are repeatable", "Outputs match the target schema"],
                "P0",
                "high",
            ),
            "data-orchestrator": (
                "Configure pipeline orchestration",
                "Schedule runs with dependencies, retries, and history.",
                "data",
                ["Failed runs retry according to policy", "Run history is visible"],
                "P1",
                "medium",
            ),
            "data-warehouse": (
                "Configure analytics warehouse tables",
                "Create curated tables partitioned for analytics.",
                "database",
                ["Curated tables answer target queries", "Partitioning is configured"],
                "P1",
                "medium",
            ),
            "data-quality": (
                "Implement data quality checks",
                "Validate freshness, completeness, and schema on each run.",
                "testing",
                ["Quality failures block bad batches", "Check results are persisted"],
                "P1",
                "medium",
            ),
            "sec-audit": (
                "Implement audit logging and data protection",
                "Record sensitive actions and protect data in transit and at rest.",
                "security",
                ["Sensitive actions write audit events", "Audit logs avoid secrets"],
                "P0",
                "medium",
            ),
            "ext-payments": (
                "Integrate payment provider",
                "Create hosted checkout and verify webhook signatures.",
                "backend",
                ["Webhook signatures are verified", "Subscription state is persisted"],
                "P1",
                "high",
            ),
            "infra-deploy": (
                "Create container and deployment configuration",
                "Write container build, compose file, and environment template.",
                "infrastructure",
                ["One command starts the stack locally", "No secrets are committed"],
                "P1",
                "medium",
            ),
            "qa-tests": (
                "Add automated test suite and quality gates",
                "Cover unit, integration, and category-specific evaluation checks.",
                "testing",
                ["Test commands are documented", "CI fails on failing tests"],
                "P0",
                "medium",
            ),
        }
        tasks: list[EngineeringTask] = []
        task_by_node: dict[str, str] = {}
        ordered_nodes = list(nodes)
        if not any(n.key == "qa-tests" for n in ordered_nodes):
            # Footer task is handled separately below.
            pass
        # Add foundation docs task first.
        tasks.append(
            EngineeringTask(
                id="TASK-001",
                title="Create project README and environment template",
                description="Document local setup, architecture entry points, and required environment variables without secrets.",
                category="documentation",
                dependencies=[],
                priority="P1",
                complexity="low",
                expected_output="README and .env.example committed",
                completion_criteria=[
                    "Fresh checkout follows documented setup",
                    "Only example values are committed",
                ],
                phase_id="phase-1-foundation",
            )
        )
        next_num = 2
        for node in ordered_nodes:
            key = node.key
            entry = seed_map.get(key)
            if entry is None:
                title = f"Implement {node.title}"
                desc = node.description
                category = node.category
                criteria = list(node.validation_requirements) or [
                    "Component behaviour is covered by tests"
                ]
                priority = "P1"
                complexity = "medium"
            else:
                title, desc, category, criteria, priority, complexity = entry
            task_id = f"TASK-{next_num:03d}"
            next_num += 1
            task_by_node[key] = task_id
            phase_id = self._phase_for_category(category, c)
            tasks.append(
                EngineeringTask(
                    id=task_id,
                    title=title,
                    description=desc,
                    category=category,
                    dependencies=[],
                    priority=priority,  # type: ignore[arg-type]
                    complexity=complexity,  # type: ignore[arg-type]
                    expected_output=f"Working {node.title.lower()} with completed checks",
                    completion_criteria=criteria,
                    phase_id=phase_id,
                )
            )
        # Dependency mapping from architecture edges (source depends on target)
        by_id = {t.id: t for t in tasks}
        for edge in edges:
            src_task = task_by_node.get(edge.source)
            tgt_task = task_by_node.get(edge.target)
            if src_task and tgt_task and src_task != tgt_task:
                task = by_id[src_task]
                if tgt_task not in task.dependencies:
                    task.dependencies.append(tgt_task)
        # Leaf tasks: depend on them for the final verification task.
        all_task_ids = [t.id for t in tasks]
        depended_on = {dep for t in tasks for dep in t.dependencies}
        leaves = [tid for tid in all_task_ids if tid not in depended_on]
        final_id = f"TASK-{next_num:03d}"
        tasks.append(
            EngineeringTask(
                id=final_id,
                title="Run end-to-end verification and fix failures",
                description="Execute the full test and verification flow, fix regressions, and document results.",
                category="testing",
                dependencies=leaves or all_task_ids[-1:],
                priority="P0",
                complexity="medium",
                expected_output="Verification report with commands and results",
                completion_criteria=[
                    "All checks pass or failures are documented",
                    "Requirements are traceable to tasks",
                ],
                phase_id="phase-final",
            )
        )
        self._remove_task_cycles(tasks)
        return tasks

    @staticmethod
    def _phase_for_category(category: str, c: ProjectClassification) -> str:
        if category == "frontend":
            return "phase-frontend"
        if category == "security":
            return "phase-2-auth" if c.wants_auth else "phase-final"
        if category == "database":
            if c.wants_iot:
                return "phase-iot-ingest"
            if c.wants_realtime:
                return "phase-realtime"
            if c.wants_data_intensive:
                return "phase-data"
            if c.wants_rag:
                return "phase-rag"
            return "phase-3-core-api" if c.wants_backend else "phase-1-foundation"
        if category == "ai_ml" or category == "ai":
            if c.wants_rag:
                return "phase-rag-answers" if c.wants_rag else "phase-rag"
            if c.wants_cv:
                return "phase-cv-train"
            if c.wants_ml:
                return "phase-ml"
            return "phase-cv-train" if c.wants_cv else "phase-3-core-api"
        if category == "iot":
            return "phase-iot-ingest"
        if category == "data":
            return "phase-data"
        if category == "backend":
            if c.wants_realtime:
                return "phase-realtime"
            if c.wants_iot:
                return "phase-iot-alerts"
            if c.wants_data_intensive:
                return "phase-data"
            if c.wants_rag:
                return "phase-rag"
            if c.wants_cv:
                return "phase-cv-train"
            if c.wants_ml:
                return "phase-ml"
            return "phase-3-core-api" if c.wants_database else "phase-1-foundation"
        if category == "infrastructure":
            return "phase-integration" if c.wants_deploy else "phase-1-foundation"
        if category == "testing":
            return "phase-final"
        return "phase-1-foundation"

    @staticmethod
    def _remove_task_cycles(tasks: list[EngineeringTask]) -> None:
        """Drop dependency edges that would create a cycle (deterministic guard)."""
        by_id = {t.id: t for t in tasks}
        for task in tasks:
            task.dependencies = [d for d in task.dependencies if d in by_id and d != task.id]

        state: dict[str, int] = {}

        def visit(task_id: str, trail: list[str]) -> None:
            state[task_id] = 1
            task = by_id[task_id]
            kept: list[str] = []
            for dep in task.dependencies:
                if state.get(dep) == 1:
                    continue  # cycle edge
                if state.get(dep) is None:
                    visit(dep, [*trail, task_id])
                kept.append(dep)
            task.dependencies = kept
            state[task_id] = 2

        for tid in list(by_id):
            if state.get(tid) is None:
                visit(tid, [])

    def decisions_from_stack(self, stack: TechStackPlan) -> list[TechDecision]:
        """Public helper to rebuild decision records after stack changes."""
        return self._decisions(stack)

    def _decisions(self, stack: TechStackPlan) -> list[TechDecision]:
        decisions: list[TechDecision] = []
        active = [r for r in stack.recommendations if r.status not in ("rejected", "replaced")]
        priority_categories = {
            "frontend",
            "backend",
            "database",
            "vector_database",
            "ai_ml",
            "auth_security",
            "infrastructure",
            "integrations",
        }
        used_ai = 0
        for rec in active:
            if rec.category not in priority_categories:
                continue
            if rec.category == "ai_ml":
                if used_ai >= 2:
                    continue
                used_ai += 1
            decisions.append(
                TechDecision(
                    id=f"DEC-{len(decisions) + 1:03d}",
                    title=f"{rec.category.replace('_', ' ').title()} choice: {rec.name}",
                    category=rec.category,
                    decision=f"Use {rec.name} for {rec.role.lower()}.",
                    rationale=rec.why,
                    alternatives_considered=[a.name for a in rec.alternatives],
                    status="accepted" if rec.status == "accepted" else "proposed",
                )
            )
        return decisions

    def _risks(self, description: str, c: ProjectClassification) -> list[RiskItem]:
        risks: list[tuple[str, str, str, str, str]] = []

        def add(
            title: str,
            desc: str,
            mitigation: str,
            severity: str = "warning",
            category: str = "technical",
        ) -> None:
            risks.append((title, desc, mitigation, severity, category))

        if c.wants_rag:
            add(
                "Grounded answers may still hallucinate",
                "If retrieval misses relevant chunks, the model could answer from weak context.",
                "Require citations, add an insufficient-context refusal, and evaluate faithfulness on a fixed question set.",
                "error",
                "ai",
            )
            add(
                "Poor document extraction reduces retrieval quality",
                "Scanned PDFs, tables, and unusual formats may extract badly.",
                "Validate file types, record extraction failures, and review chunk quality on sample documents.",
                "warning",
                "data",
            )
            add(
                "Embedding model changes invalidate the index",
                "Changing embedding models changes vector dimensions and similarity.",
                "Version the embedding model and rebuild the vector index when it changes.",
                "warning",
                "ai",
            )
        if c.wants_cv:
            add(
                "Training data quality limits model quality",
                "Small, unbalanced, or biased datasets produce unreliable vision models.",
                "Version datasets, document labelling rules, evaluate per class, and review error slices.",
                "error",
                "ai",
            )
            add(
                "Training cost and GPU availability",
                "Fine-tuning vision models can be slow or unavailable without GPU hardware.",
                "Start with a pretrained model, limit experiments, and record compute requirements in the plan.",
                "warning",
                "infrastructure",
            )
        if c.wants_ml and not c.wants_cv:
            add(
                "Data leakage between train and test splits",
                "Leakage makes evaluation metrics look better than real performance.",
                "Split data before preprocessing and record split definitions per run.",
                "error",
                "ai",
            )
            add(
                "Model drift after deployment",
                "Input data distribution can change and degrade predictions.",
                "Record model version with predictions and monitor evaluation metrics over time.",
                "warning",
                "ai",
            )
        if c.wants_iot:
            add(
                "Device connectivity and credential security",
                "Devices can drop connections or be spoofed if credentials leak.",
                "Use per-device credentials, MQTT TLS, and revocation; retry publishes with backoff.",
                "error",
                "security",
            )
            add(
                "Telemetry volume grows quickly",
                "High-frequency sensors create large time-series tables.",
                "Partition by time, set retention policies, and downsample older data.",
                "warning",
                "data",
            )
        if c.wants_realtime:
            add(
                "Concurrent edits may conflict or be lost",
                "Multiple users changing shared state can overwrite each other.",
                "Use CRDT or ordered operations with server sequence and persist snapshots.",
                "error",
                "technical",
            )
            add(
                "WebSocket scaling across instances",
                "Sticky sessions or pub/sub are needed when running multiple servers.",
                "Start single-instance and add shared pub/sub only when scaling out.",
                "warning",
                "infrastructure",
            )
        if c.wants_data_intensive:
            add(
                "Schema drift breaks pipeline stages",
                "Upstream data changes can break transformations and reports.",
                "Validate schemas at every boundary and fail fast with clear errors.",
                "error",
                "data",
            )
            add(
                "Pipeline compute and storage cost",
                "Large datasets and frequent runs increase resource usage.",
                "Schedule runs deliberately, partition data, and monitor job cost/latency.",
                "warning",
                "infrastructure",
            )
        if c.wants_auth:
            add(
                "Missing access checks on new routes",
                "New endpoints may expose data if ownership or role checks are omitted.",
                "Centralise authorization checks and add tests for forbidden access.",
                "error",
                "security",
            )
        if _match(description, r"hipaa|phi|medical|patient|health|gdpr|personal data"):
            add(
                "Sensitive data privacy and compliance",
                "Health or personal data needs strict handling, auditing, and retention rules.",
                "Minimise stored data, encrypt in transit and at rest, log sensitive access, and review compliance requirements.",
                "error",
                "security",
            )
        add(
            "Scope growth outpaces validation",
            "Unreviewed requirements can expand the architecture without tests.",
            "Keep changes tied to plan versions, review impact, and update tasks and tests together.",
            "warning",
            "product",
        )
        add(
            "Environment and dependency drift",
            "Different machines may run different versions and break builds.",
            "Pin dependencies, document setup, and run checks in CI.",
            "info",
            "process",
        )
        return [
            RiskItem(
                id=f"RISK-{index:03d}",
                title=title,
                description=desc,
                severity=sev,  # type: ignore[arg-type]
                category=category,
                mitigation=mitigation,
            )
            for index, (title, desc, mitigation, sev, category) in enumerate(risks, start=1)
        ]

    # ------------------------------------------------------------------ #
    # Workspace definition
    # ------------------------------------------------------------------ #
    def _workspace_definition(
        self,
        *,
        project_name: str,
        description: str,
        c: ProjectClassification,
        plan_nodes: list[PlanNode],
        edges: list[PlanEdge],
        summary: str,
        func_reqs: list[FunctionalRequirement],
        nfr: list[NonFunctionalRequirement],
        roles: list[UserRole],
        database: DatabasePlan,
        api: ApiPlan,
        tech_stack: TechStackPlan,
        roadmap: list[RoadmapPhase],
        tasks: list[EngineeringTask],
        decisions: list[TechDecision],
        risks: list[RiskItem],
        assumptions: list[Assumption],
        open_questions: list[OpenQuestion],
        arch_reqs: list[str],
    ) -> WorkspaceDefinition:
        modules: list[WorkspaceModuleDefinition] = []
        module_ids: set[str] = set()

        def add_module(
            *,
            module_id: str,
            name: str,
            module_type: str,
            description: str,
            facts: list[WorkspaceFact] | None = None,
            sections: list[WorkspaceSectionDefinition] | None = None,
            services: list[WorkspaceServiceDefinition] | None = None,
            tasks_list: list[str] | None = None,
            required_components: list[str] | None = None,
            dependencies: list[str] | None = None,
            relationships: list[str] | None = None,
            configuration: list[WorkspaceFact] | None = None,
            agent_responsibilities: list[str] | None = None,
            relevant_tools: list[str] | None = None,
        ) -> str:
            base = _slug(module_id)
            mid = base
            n = 2
            while mid in module_ids:
                mid = f"{base}-{n}"
                n += 1
            module_ids.add(mid)
            if module_type not in _ALLOWED_WORKSPACE_TYPES:
                module_type = "custom"
            modules.append(
                WorkspaceModuleDefinition(
                    id=mid,
                    name=name,
                    type=module_type,
                    description=description,
                    initialData=WorkspaceInitialDataDefinition(
                        facts=facts or [],
                        sections=sections or [],
                        services=services or [],
                        tasks=tasks_list or [],
                    ),
                    requiredComponents=required_components or [],
                    dependencies=dependencies or [],
                    relationships=relationships or [],
                    configuration=configuration or [],
                    agent_responsibilities=agent_responsibilities or [],
                    relevant_tools=relevant_tools or [],
                )
            )
            return mid

        active_recs = [
            r for r in tech_stack.recommendations if r.status not in ("rejected", "replaced")
        ]
        rec_by_cat: dict[str, list[Any]] = {}
        for rec in active_recs:
            rec_by_cat.setdefault(rec.category, []).append(rec)

        def rec_names(category: str) -> list[str]:
            return [r.name for r in rec_by_cat.get(category, [])]

        # Architecture module (always first)
        arch_id = add_module(
            module_id="architecture",
            name="Architecture",
            module_type="architecture",
            description=f"System architecture, relationships, and approved plan for {project_name}.",
            facts=[
                _fact("Category", c.application_type),
                _fact("Architecture summary", summary),
                _fact("Graph nodes", str(len(plan_nodes))),
                _fact("Source of truth", "Approved plan version and Project Context Graph"),
            ],
            sections=[
                _section("System overview", summary),
                _section(
                    "Components",
                    "Architecture components generated from the actual requirements.",
                    [f"{n.title} — {n.description}" for n in plan_nodes],
                ),
                _section("Architecture requirements", "", arch_reqs),
                _section(
                    "Relationships",
                    "Directed dependencies between generated components.",
                    [f"{e.source} → {e.target} ({e.type})" for e in edges],
                ),
            ],
            tasks_list=["Review component boundaries and dependencies before implementation"],
            required_components=[n.title for n in plan_nodes[:8]],
            agent_responsibilities=[
                "Read the approved architecture and plan before making changes",
                "Propose architecture changes through reviewed change proposals",
            ],
            relevant_tools=["mind.get_project_context", "mind.get_project_plan"],
        )

        # Database module
        if database.entities or c.wants_database:
            db_name = "Database Architecture"
            if c.wants_iot:
                db_name = "Time-Series Telemetry Store"
            elif c.wants_data_intensive:
                db_name = "Analytics Warehouse"
            elif c.wants_rag:
                db_name = "Document & Vector Storage"
            elif c.wants_mern:
                db_name = "MongoDB Collections & Mongoose Models"
            db_sections = [
                _section(
                    "Entities",
                    "Planned tables, columns, keys, and indexes.",
                    [
                        f"{e.name} ({', '.join(col.name for col in e.columns[:8])}) — {e.purpose}"
                        for e in database.entities
                    ],
                ),
            ]
            if database.relationships:
                db_sections.append(_section("Relationships", "", database.relationships))
            if database.notes:
                db_sections.append(_section("Notes", "", database.notes))
            add_module(
                module_id="database",
                name=db_name,
                module_type="database",
                description="Persistent data model, relationships, indexes, and migrations.",
                facts=[
                    _fact("Primary store", ", ".join(rec_names("database")) or "Not selected"),
                    _fact(
                        "Vector store", ", ".join(rec_names("vector_database")) or "Not required"
                    ),
                    _fact("Entities", str(len(database.entities))),
                ],
                sections=db_sections,
                services=[
                    _service(
                        rec.name,
                        rec.purpose,
                        rec.name,
                    )
                    for rec in rec_by_cat.get("database", [])
                ],
                tasks_list=[f"Create migration for {e.name}" for e in database.entities[:5]],
                required_components=[e.name for e in database.entities[:10]],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Read the approved schema before adding columns or tables",
                    "Propose schema changes through the project plan and migrations",
                ],
                relevant_tools=["mind.get_project_context", "mind.get_project_plan"],
            )

        # APIs module
        if api.endpoints and c.wants_backend:
            add_module(
                module_id="apis",
                name="REST & WebSocket APIs" if c.wants_realtime else "API Contracts",
                module_type="apis",
                description="Versioned HTTP endpoints, validation, and error contracts.",
                facts=[
                    _fact("Style", api.style),
                    _fact("Endpoints", str(len(api.endpoints))),
                    _fact(
                        "Auth",
                        "Required on protected routes" if c.wants_auth else "Public or internal",
                    ),
                ],
                sections=[
                    _section(
                        "Endpoints",
                        "Planned API surface derived from the requirements.",
                        [f"{e.method} {e.path} — {e.purpose} ({e.auth})" for e in api.endpoints],
                    ),
                    _section("Notes", "", api.notes) if api.notes else _section("Notes", "", []),
                ],
                tasks_list=[
                    "Implement and test planned endpoints",
                    "Keep API contract tests aligned with the plan",
                ],
                required_components=[f"{e.method} {e.path}" for e in api.endpoints[:10]],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Keep endpoint contracts consistent with the approved plan",
                    "Validate inputs and return consistent error shapes",
                ],
                relevant_tools=["mind.get_project_context", "mind.get_project_plan"],
            )

        # Auth module
        if c.wants_auth:
            auth_recs = rec_by_cat.get("auth_security", [])
            add_module(
                module_id="auth",
                name="Authentication & Access Control",
                module_type="auth",
                description="Sign-in, sessions, roles, and organisation-scoped permissions.",
                facts=[
                    _fact(
                        "Auth method",
                        ", ".join(r.name for r in auth_recs[:1]) or "Session authentication",
                    ),
                    _fact("Authorisation", "Role and owner checks on every protected operation"),
                ],
                sections=[
                    _section(
                        "User roles",
                        "Roles identified from the project description.",
                        [f"{role.name}: {role.description}" for role in roles],
                    ),
                    _section(
                        "Access rules",
                        "Permission boundaries to test.",
                        [
                            "Protected routes require a valid session",
                            "Users only access resources they own or share through their organisation",
                            "Privileged actions require an elevated role",
                        ],
                    ),
                    _section(
                        "Auth requirements",
                        "",
                        list(c.auth_requirements),
                    ),
                ],
                services=[_service(r.name, r.purpose, r.name) for r in auth_recs],
                tasks_list=["Test 401/403 behaviour for each role", "Add rate limiting to sign-in"],
                required_components=[
                    "Registration",
                    "Sign-in",
                    "Session verification",
                    "Role checks",
                ],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Enforce authorisation on the server, never only in the UI"
                ],
                relevant_tools=["mind.get_project_context", "mind.get_project_plan"],
            )

        # Security module (when auth or sensitive data)
        if c.wants_auth or _match(
            description, r"hipaa|phi|medical|patient|health|gdpr|security|audit"
        ):
            sec_recs = [
                r for r in rec_by_cat.get("auth_security", []) if r.role != "Authentication"
            ]
            add_module(
                module_id="security",
                name="Security & Privacy",
                module_type="security",
                description="Data protection, audit logging, secrets, and input validation.",
                facts=[
                    _fact(
                        "Sensitive data",
                        "Yes — protect, minimise, and audit access"
                        if _match(description, r"medical|patient|health|hipaa|gdpr|personal")
                        else "Standard application data",
                    ),
                    _fact("Secrets", "Environment variables only; never commit secrets"),
                ],
                sections=[
                    _section(
                        "Controls",
                        "Required security controls.",
                        [f"{r.name}: {r.why}" for r in sec_recs]
                        or ["Validate all input on the server", "Protect secrets and sessions"],
                    ),
                    _section(
                        "Checklist",
                        "Review before every release.",
                        [
                            "No secrets in the repository or client bundle",
                            "Server-side validation on every write route",
                            "Errors do not leak internal details",
                            "Sensitive actions are logged with actor and time",
                        ],
                    ),
                ],
                tasks_list=["Review role and ownership checks", "Run a secret scan before release"],
                required_components=["Input validation", "Audit logging", "Secret handling"],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Never weaken validation or access controls to make a test pass"
                ],
                relevant_tools=["mind.get_project_context", "mind.check_architecture_impact"],
            )

        # AI / RAG / ML / CV modules
        if c.wants_rag:
            ai_recs = rec_by_cat.get("ai_ml", []) + rec_by_cat.get("vector_database", [])
            doc_id = add_module(
                module_id="document-processing",
                name="Document Ingestion & Processing",
                module_type="custom",
                description="Upload, validate, parse, chunk, and track source documents.",
                facts=[
                    _fact("Supported input types", "PDF, Markdown, plain text"),
                    _fact("Provenance", "Document id, page/section, and chunk index preserved"),
                    _fact(
                        "Storage",
                        ", ".join(rec_names("object_storage"))
                        or "Database/object storage per plan",
                    ),
                ],
                sections=[
                    _section(
                        "Ingestion pipeline",
                        "Convert source documents into retrievable chunks.",
                        [
                            "Validate file type, size, and duplicate content hash",
                            "Extract text and headings while preserving source references",
                            "Chunk with overlap and store chunk metadata",
                            "Record extraction failures with a clear status",
                        ],
                    ),
                    _section(
                        "Project-specific processing",
                        "Adapt extraction to the project's document types.",
                        [
                            "Keep document-type-specific parsing rules behind one interface",
                            "Store document version and ingestion status",
                        ],
                    ),
                ],
                tasks_list=[
                    "Build upload endpoint and extraction pipeline",
                    "Test extraction on sample documents",
                ],
                required_components=[
                    "Upload API",
                    "Text extraction",
                    "Chunking",
                    "Source references",
                ],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Preserve source references and provenance for every chunk"
                ],
                relevant_tools=["mind.get_project_plan", "mind.get_node_context"],
            )
            add_module(
                module_id="ai-rag",
                name="Embeddings, Vector Search & RAG",
                module_type="ai",
                description="Embedding models, vector index, retrieval, reranking, and grounded generation.",
                facts=[
                    _fact(
                        "LLM runtime",
                        ", ".join(
                            r.name
                            for r in ai_recs
                            if "llm" in r.role.lower() or "language model" in r.role.lower()
                        )
                        or "Configured provider",
                    ),
                    _fact(
                        "Embedding model",
                        ", ".join(r.name for r in ai_recs if "embedding" in r.role.lower())
                        or "Configured embedding model",
                    ),
                    _fact(
                        "Vector search",
                        ", ".join(rec_names("vector_database")) or "Configured vector store",
                    ),
                    _fact("Grounding", "Answers must cite retrieved chunks"),
                ],
                sections=[
                    _section(
                        "Retrieval architecture",
                        "Semantic search over chunk embeddings with reranking.",
                        [
                            "Embed chunks and queries with the same model",
                            "Retrieve top-k chunks with metadata filters",
                            "Rerank candidates before answer generation",
                        ],
                    ),
                    _section(
                        "Generation and guardrails",
                        "Keep answers grounded and predictable.",
                        [
                            "Answer only from retrieved context",
                            "Include document citations in each answer",
                            "State clearly when context is insufficient",
                            "Keep provider calls behind an adapter with recorded fallback",
                        ],
                    ),
                    _section(
                        "Model configuration",
                        "Model definitions are recommended but not configured after generation.",
                        [f"{r.name} ({r.role}) — recommended" for r in ai_recs[:6]],
                    ),
                ],
                services=[_service(r.name, r.purpose, r.name) for r in ai_recs],
                tasks_list=[
                    "Implement embedding and indexing pipeline",
                    "Implement retrieval with citations",
                    "Create a fixed evaluation question set",
                ],
                required_components=[
                    "Embedding model",
                    "Vector index",
                    "Retriever",
                    "Grounded generator",
                ],
                dependencies=[doc_id],
                agent_responsibilities=[
                    "Use the approved embedding and LLM providers",
                    "Do not change embedding models without re-indexing guidance",
                ],
                relevant_tools=["mind.get_project_plan", "mind.get_node_context"],
            )
        elif c.wants_cv:
            ai_recs = rec_by_cat.get("ai_ml", [])
            add_module(
                module_id="ai-vision",
                name="Computer Vision Pipeline",
                module_type="ai",
                description="Dataset management, image preprocessing, model architecture, training, evaluation, and inference.",
                facts=[
                    _fact("Framework", ", ".join(r.name for r in ai_recs[:3]) or "PyTorch"),
                    _fact("Model status", "No model weights configured yet"),
                    _fact("Evaluation", "Metrics persisted per training run"),
                ],
                sections=[
                    _section(
                        "Pipeline stages",
                        "",
                        [
                            "Dataset ingestion, labelling, and versioned splits",
                            "Image preprocessing and augmentation",
                            "Model selection and architecture configuration",
                            "Training and fine-tuning with checkpoints",
                            "Evaluation on held-out data",
                            "Inference service with input validation",
                        ],
                    ),
                    _section(
                        "Model configuration",
                        "Recommended models are not trained or configured yet.",
                        [f"{r.name} ({r.role}) — recommended" for r in ai_recs[:6]],
                    ),
                ],
                services=[_service(r.name, r.purpose, r.name) for r in ai_recs],
                tasks_list=[
                    "Build dataset versioning",
                    "Implement training run logging",
                    "Implement vision inference endpoint",
                ],
                required_components=[
                    "Dataset store",
                    "Preprocessing",
                    "Training pipeline",
                    "Evaluation",
                    "Inference",
                ],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Record dataset version and metrics for every training run"
                ],
                relevant_tools=["mind.get_project_plan", "mind.get_node_context"],
            )
        elif c.wants_ml:
            ai_recs = rec_by_cat.get("ai_ml", [])
            add_module(
                module_id="ai-ml",
                name="Machine Learning Lifecycle",
                module_type="ai",
                description="Dataset validation, feature extraction, training, evaluation, model registry, and inference.",
                facts=[
                    _fact("Framework", ", ".join(r.name for r in ai_recs[:3]) or "scikit-learn"),
                    _fact("Model status", "No trained model configured yet"),
                ],
                sections=[
                    _section(
                        "Lifecycle stages",
                        "",
                        [
                            "Dataset ingestion and schema validation",
                            "Feature extraction and shared preprocessing",
                            "Model selection and training",
                            "Validation and evaluation metrics",
                            "Model versioning and registry",
                            "Inference with error handling",
                        ],
                    ),
                    _section(
                        "Model configuration",
                        "Recommended models are not trained or configured yet.",
                        [f"{r.name} ({r.role}) — recommended" for r in ai_recs[:6]],
                    ),
                ],
                services=[_service(r.name, r.purpose, r.name) for r in ai_recs],
                tasks_list=[
                    "Build dataset validation",
                    "Implement training and metrics",
                    "Add model registry",
                ],
                required_components=[
                    "Dataset validation",
                    "Feature extraction",
                    "Training",
                    "Evaluation",
                    "Model registry",
                    "Inference",
                ],
                dependencies=[arch_id],
                agent_responsibilities=["Never fabricate metrics or model availability"],
                relevant_tools=["mind.get_project_plan", "mind.get_node_context"],
            )
        elif c.wants_ai_ml:
            add_module(
                module_id="ai",
                name="AI Intelligence",
                module_type="ai",
                description="Data ingestion, model inference, guardrails, and evaluation.",
                facts=[_fact("Model status", "No model configured yet")],
                sections=[
                    _section(
                        "Capabilities",
                        "",
                        [
                            "Data ingestion and preprocessing",
                            "Model inference adapters",
                            "Guardrails",
                            "Evaluation",
                        ],
                    )
                ],
                tasks_list=["Create a small evaluation set", "Configure provider adapters"],
                dependencies=[arch_id],
                agent_responsibilities=["Report real model status and failures accurately"],
                relevant_tools=["mind.get_project_plan"],
            )

        # Frontend module
        if c.wants_frontend:
            fe_nodes = [n for n in plan_nodes if n.category == "frontend"]
            add_module(
                module_id="frontend",
                name="Collaborative Frontend" if c.wants_realtime else "Frontend Experience",
                module_type="frontend",
                description="Pages, reusable components, state, and interaction states.",
                facts=[
                    _fact("Frontend stack", ", ".join(rec_names("frontend")[:3]) or "React"),
                    _fact(
                        "Styling",
                        ", ".join(
                            r.name
                            for r in rec_by_cat.get("frontend", [])
                            if "tailwind" in r.name.lower()
                        )
                        or "Tailwind CSS",
                    ),
                ],
                sections=[
                    _section(
                        "Frontend modules",
                        "Views derived from the architecture.",
                        [f"{n.title} — {n.description}" for n in fe_nodes]
                        or ["Primary pages", "Shared components"],
                    ),
                    _section(
                        "States",
                        "Every view needs complete states.",
                        [
                            "Loading state",
                            "Empty state",
                            "Error state with retry",
                            "Keyboard focus and accessible labels",
                        ],
                    ),
                ],
                services=[
                    _service(r.name, r.purpose, r.name) for r in rec_by_cat.get("frontend", [])
                ],
                tasks_list=[
                    "Build page layout",
                    "Implement shared components",
                    "Connect API client and error states",
                ],
                required_components=[n.title for n in fe_nodes[:8]] or ["Pages", "Components"],
                dependencies=[arch_id],
                agent_responsibilities=["Keep UI states accurate to backend responses"],
                relevant_tools=["mind.get_project_context"],
            )

        # Category-specific operational modules
        if c.wants_iot:
            add_module(
                module_id="device-fleet",
                name="Device Fleet & MQTT",
                module_type="integrations",
                description="Device firmware, MQTT broker, provisioning, and telemetry ingestion.",
                facts=[
                    _fact(
                        "Broker",
                        ", ".join(
                            r.name
                            for r in rec_by_cat.get("integrations", [])
                            if "mosquitto" in r.name.lower() or "mqtt" in r.name.lower()
                        )
                        or "MQTT broker",
                    ),
                    _fact("Protocol", "MQTT over TLS with per-device credentials"),
                ],
                sections=[
                    _section(
                        "Device connectivity",
                        "",
                        [
                            "Provision device credentials",
                            "Publish telemetry over MQTT",
                            "Retry with backoff and reconnect",
                        ],
                    ),
                ],
                services=[
                    _service(r.name, r.purpose, r.name) for r in rec_by_cat.get("integrations", [])
                ],
                tasks_list=["Configure broker authentication", "Create device firmware sample"],
                required_components=["MQTT broker", "Device firmware", "Telemetry ingestion"],
                dependencies=[arch_id],
                agent_responsibilities=["Never commit device credentials or certificates"],
                relevant_tools=["mind.get_project_plan"],
            )
            add_module(
                module_id="monitoring",
                name="Device Monitoring & Alerts",
                module_type="monitoring",
                description="Alert rules, triggered alerts, and operational signals.",
                facts=[
                    _fact("Signals", "Device last-seen status, alert breaches, ingestion errors")
                ],
                sections=[
                    _section(
                        "Alerting",
                        "",
                        [
                            "Threshold alerts create records with values",
                            "Alert storms are rate-limited",
                            "Resolved alerts keep history",
                        ],
                    ),
                ],
                tasks_list=["Implement alert rule evaluation", "Add an alert test"],
                dependencies=[arch_id],
                agent_responsibilities=["Do not hide failed telemetry ingestion"],
                relevant_tools=["mind.get_project_plan"],
            )
        if c.wants_realtime:
            add_module(
                module_id="realtime-engine",
                name="Realtime Collaboration Engine",
                module_type="custom",
                description="WebSocket transport, presence, shared-state sync, and reconnect handling.",
                facts=[
                    _fact(
                        "Transport",
                        ", ".join(
                            r.name
                            for r in rec_by_cat.get("backend", [])
                            if "websocket" in r.name.lower() or "socket.io" in r.name.lower()
                        )
                        or "WebSocket",
                    ),
                    _fact("Sync model", "Conflict-free CRDT or ordered operations"),
                ],
                sections=[
                    _section(
                        "Realtime behaviours",
                        "",
                        [
                            "Authenticate WebSocket connections",
                            "Broadcast presence and cursor updates",
                            "Persist ordered events and snapshots",
                            "Recover missed events after reconnect",
                        ],
                    ),
                ],
                tasks_list=["Implement WebSocket gateway", "Test concurrent edits"],
                required_components=[
                    "WebSocket gateway",
                    "Presence",
                    "Shared-state sync",
                    "Event history",
                ],
                dependencies=[arch_id],
                agent_responsibilities=[
                    "Preserve event ordering and user permissions on broadcast"
                ],
                relevant_tools=["mind.get_project_plan"],
            )
        if c.wants_data_intensive:
            add_module(
                module_id="data-pipeline",
                name="Data Ingestion & Transformation",
                module_type="custom",
                description="Batch and stream ingestion, transformation jobs, and quality checks.",
                facts=[
                    _fact(
                        "Processing",
                        ", ".join(
                            r.name for r in rec_by_cat.get("ai_ml", []) if "spark" in r.name.lower()
                        )
                        or "Batch pipeline",
                    ),
                    _fact(
                        "Orchestration",
                        ", ".join(
                            r.name
                            for r in rec_by_cat.get("infrastructure", [])
                            if "airflow" in r.name.lower()
                        )
                        or "Scheduled runs",
                    ),
                ],
                sections=[
                    _section(
                        "Pipeline stages",
                        "",
                        [
                            "Ingest batches or events with schema validation",
                            "Transform raw data into curated records",
                            "Run schema and quality checks",
                            "Write curated outputs to the analytics store",
                        ],
                    ),
                ],
                tasks_list=[
                    "Implement ingestion job",
                    "Implement transformation job",
                    "Add data quality checks",
                ],
                required_components=[
                    "Ingestion",
                    "Transformation",
                    "Orchestration",
                    "Data quality",
                ],
                dependencies=[arch_id],
                agent_responsibilities=["Keep pipeline runs idempotent and observable"],
                relevant_tools=["mind.get_project_plan"],
            )

        # Integrations module when needed
        integration_recs = rec_by_cat.get("integrations", [])
        if (
            c.external_integrations
            or integration_recs
            or "Payments and subscription billing" in c.features
        ):
            add_module(
                module_id="integrations",
                name="External Integrations",
                module_type="integrations",
                description="Provider adapters, webhook handlers, and credential configuration.",
                facts=[
                    _fact(
                        "Providers",
                        ", ".join(c.external_integrations)
                        or ", ".join(r.name for r in integration_recs)
                        or "Configured in implementation",
                    ),
                    _fact("Secrets", "Server-side environment variables only"),
                ],
                sections=[
                    _section(
                        "Integration checklist",
                        "",
                        [
                            "Store provider keys outside the repository",
                            "Verify inbound webhook signatures",
                            "Make handlers idempotent",
                            "Log provider request ids for support",
                        ],
                    ),
                ],
                services=[_service(r.name, r.purpose, r.name) for r in integration_recs],
                tasks_list=["Add provider adapter", "Test webhook verification"],
                required_components=["Provider adapters", "Webhook handler", "Secret storage"],
                dependencies=[arch_id],
                agent_responsibilities=["Never print or commit provider secrets"],
                relevant_tools=["mind.get_project_plan"],
            )

        # Infrastructure module
        if (
            c.wants_deploy
            or c.preferred_hosting != "unspecified"
            or c.project_category
            in {
                "rag_application",
                "computer_vision_application",
                "iot_application",
                "realtime_application",
                "data_intensive_application",
            }
        ):
            infra_recs = rec_by_cat.get("infrastructure", [])
            add_module(
                module_id="infrastructure",
                name="Infrastructure & Deployment",
                module_type="infrastructure",
                description="Runtime services, containers, environment variables, and release checks.",
                facts=[
                    _fact(
                        "Runtime",
                        ", ".join(r.name for r in infra_recs[:2]) or "Local Docker Compose",
                    ),
                    _fact("Hosting preference", c.preferred_hosting),
                ],
                sections=[
                    _section(
                        "Runtime services",
                        "",
                        [
                            f"{n.title} — {n.description}"
                            for n in plan_nodes
                            if n.category in {"infrastructure", "ai_ml", "database"}
                        ][:10]
                        or ["Application runtime", "Database"],
                    ),
                    _section(
                        "Environment variables (placeholders only)",
                        "Set real values locally; never commit secrets.",
                        [
                            "DATABASE_URL",
                            "APP_BASE_URL",
                            "SESSION_SECRET",
                            *(["GROQ_API_KEY or OLLAMA_BASE_URL"] if c.wants_ai_ml else []),
                            *(
                                ["STORAGE_PATH or S3 credentials"]
                                if any("storage" in f.lower() for f in c.features)
                                else []
                            ),
                            *(["MQTT_URL and device credentials"] if c.wants_iot else []),
                        ],
                    ),
                    _section(
                        "Deployment checklist",
                        "",
                        [
                            "Run migrations before release",
                            "Run health check after deploy",
                            "Confirm secrets are not committed",
                        ],
                    ),
                ],
                services=[_service(r.name, r.purpose, r.name) for r in infra_recs],
                configuration=[
                    _fact("Container runtime", "Docker Compose"),
                    _fact("CI checks", "lint, typecheck, tests"),
                ],
                tasks_list=[
                    "Create container build and compose file",
                    "Document environment variables",
                ],
                required_components=["Container config", "Environment template", "Health check"],
                dependencies=[arch_id],
                agent_responsibilities=["Keep environment templates free of secret values"],
                relevant_tools=["mind.get_project_plan"],
            )

        # Testing module (always)
        eval_tasks = ["Run unit and integration tests"]
        if c.wants_ai_ml:
            eval_tasks.append("Run model or retrieval evaluation tests")
        if c.wants_iot:
            eval_tasks.append("Run device/telemetry integration tests")
        if c.wants_realtime:
            eval_tasks.append("Run concurrent-user tests")
        add_module(
            module_id="testing",
            name="Evaluation & Guardrails" if c.wants_rag else "Testing & Quality",
            module_type="testing",
            description="Automated checks, acceptance criteria, and category-specific evaluation.",
            facts=[
                _fact("Test layers", ", ".join(c.testing_requirements)),
                _fact("Acceptance", f"{len(func_reqs)} functional requirements"),
            ],
            sections=[
                _section(
                    "Checks",
                    "Cover the primary workflow and failure paths.",
                    eval_tasks
                    + [
                        "Test permission boundaries",
                        "Test validation errors keep user input safe",
                        "Test retries and failure handling",
                    ],
                ),
                _section(
                    "Acceptance criteria",
                    "Key criteria from the functional requirements.",
                    [
                        criterion
                        for req in func_reqs[:8]
                        for criterion in req.acceptance_criteria[:1]
                    ],
                ),
            ],
            tasks_list=[
                "Add one end-to-end test for the main workflow",
                "Document how to run tests locally",
            ],
            required_components=c.testing_requirements,
            dependencies=[arch_id],
            agent_responsibilities=[
                "Report real test commands and results; never claim unrun tests passed"
            ],
            relevant_tools=["mind.get_project_plan", "mind.get_node_context"],
        )

        # Monitoring module for AI/realtime/data/complex apps
        if (
            c.wants_rag
            or c.wants_realtime
            or c.wants_data_intensive
            or c.complexity in {"medium", "high"}
        ):
            add_module(
                module_id="monitoring",
                name="Monitoring & Observability",
                module_type="monitoring",
                description="Structured logs, traces, metrics, and failure alerts.",
                facts=[
                    _fact(
                        "Observability",
                        ", ".join(
                            r.name
                            for r in rec_by_cat.get("infrastructure", [])
                            if "opentelemetry" in r.name.lower()
                        )
                        or "Structured logs",
                    ),
                ],
                sections=[
                    _section(
                        "Signals to track",
                        "",
                        [
                            "Request latency and error rate",
                            "Background job and pipeline failures",
                            *(
                                ["Retrieval latency and groundedness metrics"]
                                if c.wants_rag
                                else []
                            ),
                            *(["Connected sockets and reconnect rate"] if c.wants_realtime else []),
                            *(["Device offline rate and ingestion lag"] if c.wants_iot else []),
                        ],
                    ),
                    _section(
                        "Alerts",
                        "",
                        [
                            "Alert on sustained error rate increases",
                            "Alert on failed background jobs or pipeline runs",
                        ],
                    ),
                ],
                tasks_list=[
                    "Add structured request logging",
                    "Add a health check dashboard or alert",
                ],
                required_components=["Structured logs", "Error reporting", "Health check"],
                dependencies=[arch_id],
                agent_responsibilities=["Keep telemetry free of secrets and raw sensitive data"],
                relevant_tools=["mind.get_project_plan"],
            )

        # Documentation module (always)
        doc_sections = [
            _section("Project overview", f"{project_name}: {description[:800]}"),
            _section(
                "Functional requirements",
                "Requirements extracted from the description.",
                [f"{r.id} [{r.priority}] {r.title}: {r.description}" for r in func_reqs],
            ),
            _section(
                "Non-functional requirements",
                "",
                [f"{r.id} [{r.category}] {r.requirement}" for r in nfr],
            ),
            _section(
                "Technical decisions",
                "Decisions recorded from the recommended tech stack.",
                [f"{d.id}: {d.decision} Rationale: {d.rationale}" for d in decisions[:8]],
            ),
            _section(
                "Roadmap",
                "Implementation phases.",
                [f"{p.id}: {p.name} — {p.objective}" for p in roadmap],
            ),
            _section(
                "Risks and assumptions",
                "",
                [f"Risk: {r.title} — {r.mitigation}" for r in risks[:8]]
                + [f"Assumption: {a.text}" for a in assumptions[:6]],
            ),
            _section(
                "Open questions",
                "",
                [f"{q.question} ({q.why_it_matters})" for q in open_questions],
            ),
        ]
        add_module(
            module_id="documentation",
            name="Documentation",
            module_type="documentation",
            description="Living system brief, requirements, decisions, risks, and open questions.",
            facts=[
                _fact("Audience", "Builders and future maintainers"),
                _fact("Sections", str(len(doc_sections))),
            ],
            sections=doc_sections,
            tasks_list=[
                "Update the brief after each architecture change",
                "Answer open questions before implementation",
            ],
            required_components=["System brief", "Requirements", "Decisions", "Risks"],
            dependencies=[arch_id],
            agent_responsibilities=["Keep documentation aligned with the approved plan version"],
            relevant_tools=["mind.get_project_plan"],
        )

        # Model definitions: recommended only, never claim configured
        models: list[ModelDefinition] = []
        if c.wants_rag:
            emb = next((r for r in active_recs if "embedding" in r.role.lower()), None)
            llm = next(
                (
                    r
                    for r in active_recs
                    if "llm" in r.role.lower() or "language model" in r.role.lower()
                ),
                None,
            )
            models.append(
                ModelDefinition(
                    name=emb.name if emb else "Embedding model",
                    task_type="embedding",
                    framework=emb.name if emb else "sentence-transformers",
                    purpose="Embed document chunks and queries for semantic search.",
                    status="not_configured",
                    note="Recommended in this plan; configure and register before inference.",
                )
            )
            models.append(
                ModelDefinition(
                    name=llm.name if llm else "Language model",
                    task_type="text_generation",
                    framework=llm.name if llm else "provider adapter",
                    purpose="Generate grounded answers from retrieved context with citations.",
                    status="not_configured",
                    note="Recommended in this plan; configure provider credentials or local endpoint.",
                )
            )
        elif c.wants_cv:
            models.append(
                ModelDefinition(
                    name="Vision model (to be selected)",
                    task_type="image_classification",
                    framework="PyTorch",
                    purpose="Classify or detect objects in project images.",
                    status="not_configured",
                    note="No trained model or weights are configured yet.",
                )
            )
        elif c.wants_ml:
            models.append(
                ModelDefinition(
                    name="Prediction model (to be trained)",
                    task_type="prediction",
                    framework="scikit-learn",
                    purpose="Train and evaluate the project's prediction task.",
                    status="not_configured",
                    note="No trained model is registered yet.",
                )
            )

        navigation = [m.name for m in modules]
        documentation_sections = [s.title for s in doc_sections]
        integration_requirements = list(c.external_integrations)
        if c.wants_auth:
            integration_requirements.append(
                "Authentication secret/session configuration in environment variables"
            )
        if c.wants_ai_ml:
            integration_requirements.append(
                "Model provider credentials or local endpoint configuration"
            )
        if c.wants_iot:
            integration_requirements.append("MQTT broker URL and per-device credentials")
        agent_responsibilities = [
            "Use the approved plan and technology stack; do not invent conflicting technologies",
            "Check architecture impact before proposing changes",
            "Request human approval for consequential architecture changes",
            "Report real test commands and results",
        ]
        if c.wants_rag:
            agent_responsibilities.append(
                "Preserve source references and citations in every retrieval change"
            )
        if c.wants_ai_ml:
            agent_responsibilities.append("Never fabricate model metrics or availability")

        return WorkspaceDefinition(
            name=f"{project_name} Workspace",
            category=c.project_category,
            description=f"Project-specific workspace generated for {project_name}.",
            navigation=navigation,
            modules=modules,
            graph_node_keys=[n.key for n in plan_nodes],
            documentation_sections=documentation_sections,
            model_definitions=models,
            agent_responsibilities=agent_responsibilities,
            tasks=[t.title for t in tasks[:16]],
            integration_requirements=integration_requirements,
        )

    # ------------------------------------------------------------------ #
    # Validation
    # ------------------------------------------------------------------ #
    def validate(
        self, plan: ProjectPlan, classification: ProjectClassification
    ) -> PlanValidationReport:
        """Deterministically validate architecture, tech stack, tasks, and workspace."""
        issues: list[PlanValidationIssue] = []
        checks: list[str] = []

        def add(code: str, severity: str, message: str, field: str | None = None) -> None:
            issues.append(
                PlanValidationIssue(
                    code=code,
                    severity=severity,  # type: ignore[arg-type]
                    message=message,
                    field=field,
                )
            )

        checks.append("architecture.components")
        nodes = plan.architecture.nodes
        node_by_key = {n.key: n for n in nodes}
        node_types = {n.node_type for n in nodes}
        if not nodes:
            add("architecture.empty", "error", "Architecture has no components.", "architecture")

        def has_node(*keys: str) -> bool:
            return any(k in node_by_key for k in keys)

        if classification.wants_frontend and not ({"ui_view", "component"} & node_types):
            add(
                "architecture.frontend_missing",
                "error",
                "Frontend requirement has no UI nodes.",
                "architecture",
            )
        if (
            classification.wants_backend
            and "api_contract" not in node_types
            and "component" not in node_types
        ):
            add(
                "architecture.backend_missing",
                "error",
                "Backend requirement has no backend nodes.",
                "architecture",
            )
        if classification.wants_auth and "auth_rule" not in node_types:
            add(
                "architecture.auth_missing",
                "error",
                "Authentication requirement has no auth node.",
                "architecture",
            )
        if classification.wants_database and "data_entity" not in node_types:
            add(
                "architecture.database_missing",
                "error",
                "Persistence requirement has no data entity node.",
                "architecture",
            )
        if classification.wants_rag and not has_node("rag-ingest", "rag-vector", "rag-llm"):
            add(
                "architecture.rag_missing",
                "error",
                "RAG pipeline nodes are missing.",
                "architecture",
            )
        if classification.wants_cv and not has_node("cv-dataset", "cv-training", "cv-inference"):
            add(
                "architecture.cv_missing",
                "error",
                "Computer vision pipeline nodes are missing.",
                "architecture",
            )
        if classification.wants_iot and not has_node("iot-gateway", "iot-ingest", "iot-store"):
            add(
                "architecture.iot_missing",
                "error",
                "IoT pipeline nodes are missing.",
                "architecture",
            )
        if classification.wants_realtime and not has_node("rt-gateway", "rt-sync"):
            add(
                "architecture.realtime_missing",
                "error",
                "Realtime nodes are missing.",
                "architecture",
            )
        if classification.wants_data_intensive and not has_node(
            "data-ingest", "data-transform", "data-warehouse"
        ):
            add(
                "architecture.data_missing",
                "error",
                "Data pipeline nodes are missing.",
                "architecture",
            )

        checks.append("architecture.edges")
        for edge in plan.architecture.edges:
            if edge.source not in node_by_key or edge.target not in node_by_key:
                add(
                    "architecture.invalid_edge",
                    "error",
                    f"Edge {edge.source} → {edge.target} references a missing node.",
                    "architecture",
                )
        titles = [n.title.lower() for n in nodes]
        if len(titles) != len(set(titles)):
            add(
                "architecture.duplicate_responsibility",
                "warning",
                "Two architecture nodes share the same title.",
                "architecture",
            )

        checks.append("tech_stack.compatibility")
        stack_report = TechStackRecommenderService().validate(
            plan.tech_stack.recommendations, classification
        )
        for issue in stack_report.issues:
            add("tech_stack.incompatible", "error", issue, "tech_stack")
        if not plan.tech_stack.recommendations:
            add(
                "tech_stack.empty",
                "error",
                "No technology recommendations were generated.",
                "tech_stack",
            )

        checks.append("database.entities")
        if classification.wants_database and not plan.database.entities:
            add(
                "database.missing_entities",
                "error",
                "Persistence is required but no database entities were planned.",
                "database",
            )
        for entity in plan.database.entities:
            if not any(col.primary_key for col in entity.columns):
                add(
                    "database.missing_primary_key",
                    "error",
                    f"Entity '{entity.name}' has no primary key.",
                    "database",
                )
            if not entity.columns:
                add(
                    "database.empty_entity",
                    "error",
                    f"Entity '{entity.name}' has no columns.",
                    "database",
                )
            for rel in entity.relationships:
                if ".." not in rel:
                    add(
                        "database.unclear_relationship",
                        "warning",
                        f"Relationship '{rel}' is not cardinality-qualified.",
                        "database",
                    )

        checks.append("security.requirements")
        if classification.wants_auth and not any(
            r.category == "auth_security" and r.status not in ("rejected", "replaced")
            for r in plan.tech_stack.recommendations
        ):
            add(
                "security.auth_tech_missing",
                "error",
                "Authentication is required but no auth technology is active.",
                "tech_stack",
            )
        if classification.wants_auth and not any(
            n.category == "security" or n.node_type == "auth_rule" for n in nodes
        ):
            add(
                "security.control_missing",
                "error",
                "Authentication requirement has no security node.",
                "architecture",
            )

        checks.append("tasks.dependencies")
        task_ids = {t.id for t in plan.tasks}
        if not plan.tasks:
            add("tasks.empty", "error", "No engineering tasks were generated.", "tasks")
        if classification.wants_backend and not any(t.category == "backend" for t in plan.tasks):
            add(
                "tasks.backend_missing",
                "error",
                "No backend engineering task was generated.",
                "tasks",
            )
        for task in plan.tasks:
            if not task.completion_criteria:
                add(
                    "tasks.missing_completion_criteria",
                    "error",
                    f"Task {task.id} has no completion criteria.",
                    "tasks",
                )
            if not task.expected_output:
                add(
                    "tasks.missing_output",
                    "error",
                    f"Task {task.id} has no expected output.",
                    "tasks",
                )
            for dep in task.dependencies:
                if dep not in task_ids:
                    add(
                        "tasks.unknown_dependency",
                        "error",
                        f"Task {task.id} depends on unknown task {dep}.",
                        "tasks",
                    )
                if dep == task.id:
                    add(
                        "tasks.self_dependency",
                        "error",
                        f"Task {task.id} depends on itself.",
                        "tasks",
                    )
        if self._has_cycle({t.id: list(t.dependencies) for t in plan.tasks}):
            add("tasks.cycle", "error", "Engineering task dependencies contain a cycle.", "tasks")

        checks.append("roadmap.dependencies")
        phase_ids = {p.id for p in plan.roadmap}
        if not plan.roadmap:
            add("roadmap.empty", "error", "Implementation roadmap is empty.", "roadmap")
        for phase in plan.roadmap:
            for dep in phase.dependencies:
                if dep not in phase_ids:
                    add(
                        "roadmap.unknown_dependency",
                        "error",
                        f"Phase {phase.id} depends on unknown phase {dep}.",
                        "roadmap",
                    )
            if not phase.acceptance_criteria or not phase.deliverables:
                add(
                    "roadmap.incomplete_phase",
                    "warning",
                    f"Phase {phase.id} lacks deliverables or acceptance criteria.",
                    "roadmap",
                )

        checks.append("requirements.coverage")
        if not plan.functional_requirements:
            add(
                "requirements.empty",
                "error",
                "No functional requirements were extracted.",
                "requirements",
            )
        if not plan.non_functional_requirements:
            add(
                "requirements.nfr_empty",
                "warning",
                "No non-functional requirements were extracted.",
                "requirements",
            )
        if not plan.overview.objective or not plan.overview.problem:
            add("overview.incomplete", "error", "Project overview is incomplete.", "overview")

        checks.append("workspace.modules")
        ws = plan.workspace_definition
        if not ws.modules:
            add("workspace.empty", "error", "Workspace definition has no modules.", "workspace")
        module_ids = [m.id for m in ws.modules]
        if len(module_ids) != len(set(module_ids)):
            add(
                "workspace.duplicate_modules",
                "error",
                "Workspace modules have duplicate ids.",
                "workspace",
            )
        if "architecture" not in module_ids:
            add(
                "workspace.architecture_missing",
                "error",
                "Workspace needs an architecture module.",
                "workspace",
            )
        if "documentation" not in module_ids:
            add(
                "workspace.documentation_missing",
                "error",
                "Workspace needs a documentation module.",
                "workspace",
            )
        for module in ws.modules:
            if module.type not in _ALLOWED_WORKSPACE_TYPES:
                add(
                    "workspace.unknown_module_type",
                    "error",
                    f"Module '{module.id}' has an unsupported type.",
                    "workspace",
                )
            for dep in module.dependencies:
                if dep not in module_ids:
                    add(
                        "workspace.unknown_dependency",
                        "error",
                        f"Module '{module.id}' depends on unknown module '{dep}'.",
                        "workspace",
                    )
            if not module.description.strip():
                add(
                    "workspace.module_description",
                    "error",
                    f"Module '{module.id}' needs a description.",
                    "workspace",
                )
        for key in ws.graph_node_keys:
            if key not in node_by_key:
                add(
                    "workspace.invalid_graph_node",
                    "error",
                    f"Workspace references unknown graph node '{key}'.",
                    "workspace",
                )
        if ws.navigation != [m.name for m in ws.modules]:
            add(
                "workspace.navigation_mismatch",
                "error",
                "Workspace navigation does not match module order.",
                "workspace",
            )

        checks.append("ambiguity.disclosure")
        if plan.open_questions and not plan.assumptions:
            add(
                "ambiguity.undisclosed_assumptions",
                "warning",
                "Open questions exist without disclosed assumptions.",
                "ambiguity",
            )

        valid = not any(issue.severity == "error" for issue in issues)
        return PlanValidationReport(valid=valid, issues=issues, checks_run=checks)

    @staticmethod
    def _has_cycle(graph: dict[str, list[str]]) -> bool:
        state: dict[str, int] = {}

        def visit(node: str) -> bool:
            state[node] = 1
            for dep in graph.get(node, []):
                if state.get(dep) == 1:
                    return True
                if state.get(dep) is None and dep in graph and visit(dep):
                    return True
            state[node] = 2
            return False

        return any(state.get(n) is None and visit(n) for n in graph)

    # ------------------------------------------------------------------ #
    # Replanning diff
    # ------------------------------------------------------------------ #
    def diff_plans(self, previous: ProjectPlan, current: ProjectPlan) -> ReplanImpact:
        """Compute deterministic impact between two plan versions."""
        prev_nodes = {n.key: n for n in previous.architecture.nodes}
        curr_nodes = {n.key: n for n in current.architecture.nodes}
        prev_reqs = {r.title.lower(): r for r in previous.functional_requirements}
        curr_reqs = {r.title.lower(): r for r in current.functional_requirements}
        prev_entities = {e.name.lower(): e for e in previous.database.entities}
        curr_entities = {e.name.lower(): e for e in current.database.entities}
        prev_tasks = {t.title.lower(): t for t in previous.tasks}
        curr_tasks = {t.title.lower(): t for t in current.tasks}
        prev_modules = {m.id for m in previous.workspace_definition.modules}
        prev_tech = {
            r.name
            for r in previous.tech_stack.recommendations
            if r.status not in ("rejected", "replaced")
        }
        curr_tech = {
            r.name
            for r in current.tech_stack.recommendations
            if r.status not in ("rejected", "replaced")
        }
        added_nodes = [curr_nodes[k].title for k in curr_nodes if k not in prev_nodes]
        removed_nodes = [prev_nodes[k].title for k in prev_nodes if k not in curr_nodes]
        added_reqs = [curr_reqs[k].title for k in curr_reqs if k not in prev_reqs]
        removed_reqs = [prev_reqs[k].title for k in prev_reqs if k not in curr_reqs]
        added_entities = [curr_entities[k].name for k in curr_entities if k not in prev_entities]
        added_tasks = [curr_tasks[k].title for k in curr_tasks if k not in prev_tasks]
        tech_changes = []
        for name in sorted(curr_tech - prev_tech):
            tech_changes.append(f"Added: {name}")
        for name in sorted(prev_tech - curr_tech):
            tech_changes.append(f"Removed: {name}")
        added_modules = [
            m.name for m in current.workspace_definition.modules if m.id not in prev_modules
        ]
        changed = any(
            [
                added_nodes,
                removed_nodes,
                added_reqs,
                removed_reqs,
                added_entities,
                added_tasks,
                tech_changes,
                added_modules,
            ]
        )
        summary = (
            "Replanning changed the architecture, requirements, tasks, or stack."
            if changed
            else "Replanning produced no structural changes."
        )
        return ReplanImpact(
            added_nodes=added_nodes,
            removed_nodes=removed_nodes,
            added_requirements=added_reqs,
            removed_requirements=removed_reqs,
            added_entities=added_entities,
            added_tasks=added_tasks,
            tech_changes=tech_changes,
            added_modules=added_modules,
            summary=summary,
        )
