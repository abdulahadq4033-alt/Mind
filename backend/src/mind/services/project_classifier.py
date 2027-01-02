"""NLP project classification: requirements, roles, constraints, and ambiguity."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class ProjectClassification:
    """Structured classification of a natural-language project description."""

    project_category: str
    application_type: str
    required_stack: list[str] = field(default_factory=list)
    frontend_requirements: list[str] = field(default_factory=list)
    backend_requirements: list[str] = field(default_factory=list)
    database_requirements: list[str] = field(default_factory=list)
    ai_ml_requirements: list[str] = field(default_factory=list)
    auth_requirements: list[str] = field(default_factory=list)
    external_integrations: list[str] = field(default_factory=list)
    deployment_requirements: list[str] = field(default_factory=list)
    testing_requirements: list[str] = field(default_factory=list)
    complexity: str = "medium"
    dependencies: list[str] = field(default_factory=list)
    excluded_components: list[str] = field(default_factory=list)
    is_hybrid: bool = False
    # Follow-up NLP outputs (backward compatible additions)
    intent: str = "build_application"
    target_users: list[str] = field(default_factory=list)
    user_roles: list[str] = field(default_factory=list)
    features: list[str] = field(default_factory=list)
    non_functional_requirements: list[str] = field(default_factory=list)
    technical_constraints: list[str] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    open_questions: list[str] = field(default_factory=list)
    detected_technologies: list[str] = field(default_factory=list)
    preferred_hosting: str = "unspecified"
    prefers_open_source: bool = False
    prefers_low_cost: bool = False
    wants_frontend: bool = False
    wants_backend: bool = False
    wants_auth: bool = False
    wants_database: bool = False
    wants_ai_ml: bool = False
    wants_rag: bool = False
    wants_ml: bool = False
    wants_cv: bool = False
    wants_iot: bool = False
    wants_realtime: bool = False
    wants_data_intensive: bool = False
    wants_deploy: bool = False
    wants_frontend_only: bool = False
    wants_backend_only: bool = False
    wants_mern: bool = False
    wants_mobile: bool = False
    wants_desktop: bool = False
    wants_devtool: bool = False
    wants_automation: bool = False

    def to_dict(self) -> dict[str, Any]:
        """Serialize classification to a JSON-friendly dictionary."""
        return asdict(self)


def _has(text: str, pattern: str) -> bool:
    return re.search(pattern, text, re.IGNORECASE) is not None


def _unique(values: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for value in values:
        clean = value.strip()
        key = clean.lower()
        if clean and key not in seen:
            seen.add(key)
            out.append(clean)
    return out


_FEATURE_RULES: list[tuple[str, str]] = [
    (
        r"\b(auth|authentication|login|sign[- ]?in|register|account|accounts)\b",
        "User authentication and account management",
    ),
    (
        r"\b(multi[- ]?(?:tenant|organi[sz]ation)|organi[sz]ations?|teams?|workspaces?)\b",
        "Multi-organisation tenancy and data isolation",
    ),
    (
        r"\b(payment|checkout|stripe|billing|subscription|invoice)\b",
        "Payments and subscription billing",
    ),
    (
        r"\b(upload|uploads|uploading|ingest|ingestion|document processing|extract information|extraction)\b",
        "Document upload and information extraction",
    ),
    (
        r"\b(semantic search|semantic searches|rag|retrieval[- ]augmented|vector search|retriev\w* answers?|citations?|grounded)\b",
        "Semantic search with retrieval-augmented answers",
    ),
    (r"\b(search|filter|filtering|browse|browsing)\b", "Search and filtering"),
    (r"\breal[- ]?time notification", "Real-time notifications"),
    (
        r"\b(notification|notifications|alert|alerts|email|reminder|reminders)\b",
        "Notifications and alerts",
    ),
    (
        r"\b(real[- ]?time collaborative|realtime collaborative|live cursors?|multiplayer|live whiteboard|collaborative whiteboard|live editing|websocket)\b",
        "Real-time collaborative editing and live updates",
    ),
    (r"\b(dashboard|analytics|report|reports|metrics|insights)\b", "Dashboard and reporting"),
    (r"\b(admin|moderation|back ?office)\b", "Admin and moderation tools"),
    (r"\b(mobile|ios|android|phone)\b", "Responsive mobile experience"),
    (
        r"\b(api|apis|webhook|webhooks|integration|integrations|third[- ]party)\b",
        "Public or partner API access",
    ),
    (r"\b(schedule|booking|calendar|appointment)\b", "Scheduling and calendar flows"),
    (
        r"\b(model training|train\w* (?:a |the )?model|machine learning|ml model|scikit|xgboost|prediction|predictive)\b",
        "Model training and evaluation",
    ),
    (
        r"\b(image classification|object detection|image segmentation|computer vision|opencv|yolo|cnn|vision model)\b",
        "Image preprocessing and computer vision inference",
    ),
    (
        r"\b(iot|sensor|sensors|mqtt|firmware|device telemetry|telemetry|actuator)\b",
        "Device telemetry ingestion and monitoring",
    ),
    (
        r"\b(data pipeline|etl|spark|kafka|data warehouse|airflow|dbt|data lake)\b",
        "Data ingestion and transformation pipeline",
    ),
    (
        r"\b(locally hosted language models?|local models?|local llms?|on[- ]prem(?:ises)? (?:language )?models?|ollama)\b",
        "Locally hosted language model inference",
    ),
    (
        r"\b(document storage|store documents|file storage|object storage|storage)\b",
        "Document storage and retrieval",
    ),
    (
        r"\b(task management|task manager|kanban|todo|to-do)\b",
        "Task management and status tracking",
    ),
    (
        r"\b(e[- ]?commerce|storefront|shopping cart|product catalogue|catalog)\b",
        "Product catalogue and checkout",
    ),
    (r"\b(portfolio|showcase)\b", "Portfolio showcase and enquiry flow"),
    (
        r"\b(chat|chatbot|assistant|conversation|question answering|q&a)\b",
        "Conversational question answering",
    ),
]

_ROLE_RULES: list[tuple[str, str, str]] = [
    (
        r"\b(hospital|hospitals|clinic|clinics|healthcare provider|medical institution)\b",
        "Hospital staff",
        "Uploads and manages medical documents",
    ),
    (
        r"\b(doctor|doctors|clinician|clinicians|physician|nurse|medical professional|medical staff)\b",
        "Clinician",
        "Searches documents and asks clinical questions",
    ),
    (r"\b(patient|patients)\b", "Patient", "Views or manages personal health information"),
    (
        r"\b(admin|administrator|platform operator|back ?office)\b",
        "Administrator",
        "Manages users, permissions, and platform settings",
    ),
    (
        r"\b(student|students|learner|learners)\b",
        "Student",
        "Uses the application for learning or coursework",
    ),
    (
        r"\b(teacher|teachers|instructor|educator)\b",
        "Teacher",
        "Creates and manages learning content",
    ),
    (
        r"\b(customer|customers|buyer|shopper|client|clients)\b",
        "Customer",
        "Browses products and completes purchases or enquiries",
    ),
    (
        r"\b(team|teams|member|members|collaborator|collaborators)\b",
        "Team member",
        "Collaborates with others in shared workspaces",
    ),
    (
        r"\b(developer|developers|engineer|engineers)\b",
        "Developer",
        "Uses or integrates the application",
    ),
    (
        r"\b(operator|operators|technician|technicians)\b",
        "Operator",
        "Monitors and operates devices or the system",
    ),
]

_TECH_PATTERNS: list[tuple[str, str]] = [
    (r"\breact native\b", "React Native"),
    (r"\bnext\.?js\b", "Next.js"),
    (r"\breact\b", "React"),
    (r"\bvue(?:\.?js)?\b", "Vue"),
    (r"\bangular\b", "Angular"),
    (r"\bsvelte(?:kit)?\b", "Svelte"),
    (r"\btypescript\b", "TypeScript"),
    (r"\bjavascript\b", "JavaScript"),
    (r"\bnest\.?js\b", "NestJS"),
    (r"\bexpress\b", "Express.js"),
    (r"\bnode\.?js\b", "Node.js"),
    (r"\bfastapi\b", "FastAPI"),
    (r"\bdjango\b", "Django"),
    (r"\bflask\b", "Flask"),
    (r"\bpostgres(?:ql)?\b", "PostgreSQL"),
    (r"\bmongo(?:db)?\b", "MongoDB"),
    (r"\bmysql\b", "MySQL"),
    (r"\bsqlite\b", "SQLite"),
    (r"\bpgvector\b", "pgvector"),
    (r"\bqdrant\b", "Qdrant"),
    (r"\bpinecone\b", "Pinecone"),
    (r"\bredis\b", "Redis"),
    (r"\bdocker\b", "Docker"),
    (r"\bkubernetes\b|\bk8s\b", "Kubernetes"),
    (r"\baws\b|amazon web services", "AWS"),
    (r"\bgcp\b|google cloud", "GCP"),
    (r"\bazure\b", "Azure"),
    (r"\bpytorch\b", "PyTorch"),
    (r"\btensorflow\b", "TensorFlow"),
    (r"\bscikit[- ]?learn\b", "scikit-learn"),
    (r"\bxgboost\b", "XGBoost"),
    (r"\bhugging ?face\b|transformers", "Hugging Face Transformers"),
    (r"\bollama\b", "Ollama"),
    (r"\bllama\.cpp\b", "llama.cpp"),
    (r"\bgroq\b", "Groq"),
    (r"\bopenai\b", "OpenAI API"),
    (r"\blangchain\b", "LangChain"),
    (r"\bllamaindex\b", "LlamaIndex"),
    (r"\bmqtt\b", "MQTT"),
    (r"\bspark\b", "Apache Spark"),
    (r"\bkafka\b", "Apache Kafka"),
    (r"\bduckdb\b", "DuckDB"),
    (r"\bsupabase\b", "Supabase"),
    (r"\bfirebase\b", "Firebase"),
    (r"\bstripe\b", "Stripe"),
]


class ProjectClassifierService:
    """Analyzes a natural-language description without forcing fixed templates."""

    def classify(self, description: str, *, name: str | None = None) -> ProjectClassification:
        """Classify project requirements, stack, user roles, and explicit exclusions."""
        text = f"{name or ''} {description}".strip()
        lower = text.lower()

        wants_auth = _has(
            lower,
            r"\b(auth|authentication|login|sign[- ]in|register|jwt|oauth|rbac|session|permissions?)\b",
        )
        wants_rag = _has(
            lower,
            r"\b(rag|retrieval[- ]augmented|vector search|semantic search(?:es)?|embeddings?|"
            r"pgvector|grounded answers?|document question answering|retrieve answers?)\b",
        )
        wants_cv = _has(
            lower,
            r"\b(computer vision|image classification|object detection|image segmentation|"
            r"visual recognition|\bocr\b|video analysis|medical imaging|face recognition|"
            r"pose estimation|\bcnn\b|\byolo\b|opencv|vision model)\b",
        )
        wants_iot = _has(
            lower,
            r"\b(iot|internet of things|sensors?|mqtt|embedded|firmware|arduino|"
            r"raspberry pi|smart home|telemetry|edge device|esp32)\b",
        )
        wants_realtime = _has(
            lower,
            r"\b(real[- ]?time collaborative|realtime collaborative|live cursors?|multiplayer|"
            r"websocket|live whiteboard|collaborative whiteboard|shared whiteboard|"
            r"live editing|real[- ]?time collaboration|presence|live updates?)\b",
        )
        wants_data_intensive = _has(
            lower,
            r"\b(data warehouse|etl|data pipeline|spark|kafka|big data|analytics pipeline|"
            r"\bdbt\b|airflow|data lake|millions of (?:records|events|rows)|data-intensive)\b",
        )
        wants_ml = _has(
            lower,
            r"\b(machine learning|ml model|deep learning|model training|train(?:ing)? (?:a |the )?model|"
            r"classifier|classification model|predictive|prediction|scikit[- ]?learn|xgboost|"
            r"random forest|regression model|recommendation model|fine[- ]?tun(?:e|ing)|"
            r"neural network)\b",
        )
        wants_automation = (
            _has(
                lower,
                r"\b(automation|workflow builder|n8n|cron|scheduler|pipeline|webhook runner)\b",
            )
            and not wants_data_intensive
        )
        wants_mobile = _has(lower, r"\b(mobile app|ios|android|react native|flutter)\b")
        wants_desktop = _has(lower, r"\b(desktop app|electron|tauri|pyqt|tkinter)\b")
        wants_devtool = _has(
            lower, r"\b(cli|developer tool|sdk|linter|ide extension|mcp server|compiler)\b"
        )
        wants_data_eng = wants_data_intensive
        wants_frontend_only = _has(
            lower, r"\b(frontend[- ]only|static site|landing page|portfolio|brochure)\b"
        ) and not _has(
            lower,
            r"\b(backend|database|mongodb|postgres|mysql|express|api server|auth|storage|persist)\b",
        )
        wants_mern = _has(lower, r"\bmern\b") or (
            _has(lower, r"\bmongo(db)?\b")
            and _has(lower, r"\bexpress\b")
            and _has(lower, r"\breact\b")
        )
        wants_db_tool = _has(
            lower,
            r"\b(database schema|schema design|erd|entity[- ]relationship|db diagram|"
            r"sql designer|drawdb)\b",
        )
        wants_ai_ml = (
            wants_rag
            or wants_cv
            or wants_ml
            or _has(
                lower,
                r"\b(ai|ml|machine learning|deep learning|training|inference|model|llm|"
                r"pytorch|tensorflow|scikit|language model)\b",
            )
        )
        wants_backend_only = _has(
            lower, r"\b(backend[- ]only|api service|microservice|rest api|graphql api)\b"
        ) and not _has(
            lower,
            r"\b(react|next\.?js|vue|svelte|frontend|ui|portfolio|dashboard|platform|portal)\b",
        )
        wants_db = (
            wants_mern
            or wants_db_tool
            or wants_rag
            or wants_cv
            or wants_iot
            or wants_realtime
            or wants_data_intensive
            or _has(
                lower,
                r"\b(database|postgres|postgresql|mongodb|mysql|sqlite|prisma|sqlalchemy|"
                r"mongoose|persistence|storage|store documents|datasets?)\b",
            )
        )
        wants_frontend = (
            wants_frontend_only
            or wants_mern
            or wants_db_tool
            or _has(
                lower,
                r"\b(react|next\.?js|vue|angular|svelte|tailwind|frontend|ui|kanban|"
                r"dashboard|portfolio|website|web app|webapp|web application|full[- ]?stack|"
                r"platform|portal|assistant)\b",
            )
            or (
                (wants_rag or wants_ai_ml or wants_iot or wants_realtime) and not wants_backend_only
            )
        )
        wants_backend = (
            wants_mern
            or wants_backend_only
            or wants_auth
            or wants_db
            or wants_rag
            or wants_cv
            or wants_ml
            or wants_iot
            or wants_realtime
            or wants_data_eng
            or _has(
                lower,
                r"\b(backend|express|fastapi|django|flask|node\.?js|nest|api|server|crud|"
                r"endpoint|full[- ]?stack)\b",
            )
        ) and not wants_frontend_only
        wants_deploy = _has(
            lower, r"\b(docker|kubernetes|k8s|aws|gcp|azure|ci/cd|vercel|terraform|deploy)\b"
        )

        # Determine primary category & hybrid flag
        category = self._pick_category(
            wants_frontend_only=wants_frontend_only,
            wants_mern=wants_mern,
            wants_db_tool=wants_db_tool,
            wants_rag=wants_rag,
            wants_cv=wants_cv,
            wants_iot=wants_iot,
            wants_realtime=wants_realtime,
            wants_data_intensive=wants_data_intensive,
            wants_automation=wants_automation,
            wants_mobile=wants_mobile,
            wants_desktop=wants_desktop,
            wants_devtool=wants_devtool,
            wants_backend_only=wants_backend_only,
            wants_ai_ml=wants_ai_ml,
            wants_frontend=wants_frontend,
            wants_backend=wants_backend,
        )
        app_type = self._application_type(category)

        active_domains = sum(
            [
                bool(wants_frontend or wants_backend),
                bool(wants_ai_ml),
                bool(wants_db_tool),
                bool(wants_iot),
                bool(wants_realtime),
                bool(wants_data_eng),
                bool(wants_mobile or wants_desktop or wants_devtool or wants_automation),
            ]
        )
        is_hybrid = active_domains > 1

        stack = self._build_stack(
            lower=lower,
            wants_mern=wants_mern,
            wants_frontend=wants_frontend,
            wants_backend=wants_backend,
            wants_database=wants_db,
            wants_auth=wants_auth,
            wants_rag=wants_rag,
            wants_ml=wants_ml,
            wants_cv=wants_cv,
            wants_iot=wants_iot,
            wants_realtime=wants_realtime,
            wants_data_intensive=wants_data_intensive,
            wants_ai_ml=wants_ai_ml,
            wants_deploy=wants_deploy,
            wants_mobile=wants_mobile,
        )

        fe_reqs = self._frontend_requirements(
            lower=lower,
            wants_frontend=wants_frontend,
            wants_db_tool=wants_db_tool,
            wants_backend=wants_backend,
            wants_realtime=wants_realtime,
        )
        be_reqs = self._backend_requirements(
            lower=lower,
            wants_backend=wants_backend,
            wants_rag=wants_rag,
            wants_cv=wants_cv,
            wants_iot=wants_iot,
            wants_realtime=wants_realtime,
            wants_data_intensive=wants_data_intensive,
        )
        db_reqs = self._database_requirements(
            lower=lower,
            wants_db=wants_db,
            wants_mern=wants_mern,
            wants_db_tool=wants_db_tool,
            wants_iot=wants_iot,
            wants_data_intensive=wants_data_intensive,
            wants_rag=wants_rag,
        )
        ai_reqs = self._ai_requirements(
            wants_ai_ml=wants_ai_ml,
            wants_rag=wants_rag,
            wants_ml=wants_ml,
            wants_cv=wants_cv,
        )
        auth_reqs = self._auth_requirements(lower=lower, wants_auth=wants_auth)
        integrations = self._integrations(lower)
        deploy_reqs = ["Containerization & deployment configuration"] if wants_deploy else []
        test_reqs = ["Unit tests"]
        if wants_backend:
            test_reqs.append("API integration tests")
        if wants_frontend:
            test_reqs.append("Component & UI flow tests")
        if wants_ai_ml:
            test_reqs.append("Model or retrieval evaluation tests")
        if wants_iot:
            test_reqs.append("Device and telemetry integration tests")

        excluded = self._excluded(
            wants_frontend_only=wants_frontend_only,
            wants_db=wants_db,
            wants_auth=wants_auth,
            wants_deploy=wants_deploy,
            wants_ai_ml=wants_ai_ml,
            wants_backend=wants_backend,
        )

        features = self._features(lower, category, wants_frontend_only=wants_frontend_only)
        roles, target_users = self._roles(lower, wants_auth=wants_auth)
        nfrs = self._non_functional(lower, category)
        constraints = self._constraints(lower)
        detected_tech = [name for pattern, name in _TECH_PATTERNS if _has(lower, pattern)]
        assumptions, questions = self._ambiguity(
            description=description,
            roles=roles,
            wants_auth=wants_auth,
            wants_db=wants_db,
            wants_ai_ml=wants_ai_ml,
            wants_deploy=wants_deploy,
            features=features,
        )
        intent = (
            "extend_application"
            if _has(lower, r"\b(refactor|migrate|extend|improve|integrate|modernise|modernize)\b")
            else "build_application"
        )

        complexity = self._complexity(
            stack=stack,
            is_hybrid=is_hybrid,
            wants_frontend_only=wants_frontend_only,
            wants_ai_ml=wants_ai_ml,
            wants_realtime=wants_realtime,
            wants_iot=wants_iot,
            wants_data_intensive=wants_data_intensive,
            wants_auth=wants_auth,
        )

        preferred_hosting = "unspecified"
        if _has(lower, r"\b(local|locally|on[- ]prem|self[- ]hosted|offline)\b"):
            preferred_hosting = "local"
        elif _has(lower, r"\b(cloud|aws|gcp|azure|vercel|render|fly\.io|serverless)\b"):
            preferred_hosting = "cloud"
        prefers_open_source = _has(
            lower, r"\b(open[- ]source|free|self[- ]hosted|no vendor lock[- ]in)\b"
        )
        prefers_low_cost = _has(
            lower, r"\b(student|low[- ]cost|cheap|budget|free tier|no budget)\b"
        )

        return ProjectClassification(
            project_category=category,
            application_type=app_type,
            required_stack=stack,
            frontend_requirements=fe_reqs,
            backend_requirements=be_reqs,
            database_requirements=db_reqs,
            ai_ml_requirements=ai_reqs,
            auth_requirements=auth_reqs,
            external_integrations=integrations,
            deployment_requirements=deploy_reqs,
            testing_requirements=test_reqs,
            complexity=complexity,
            dependencies=stack,
            excluded_components=excluded,
            is_hybrid=is_hybrid,
            intent=intent,
            target_users=target_users,
            user_roles=roles,
            features=features,
            non_functional_requirements=nfrs,
            technical_constraints=constraints,
            assumptions=assumptions,
            open_questions=questions,
            detected_technologies=detected_tech,
            preferred_hosting=preferred_hosting,
            prefers_open_source=prefers_open_source,
            prefers_low_cost=prefers_low_cost,
            wants_frontend=wants_frontend,
            wants_backend=wants_backend,
            wants_auth=wants_auth,
            wants_database=wants_db,
            wants_ai_ml=wants_ai_ml,
            wants_rag=wants_rag,
            wants_ml=wants_ml,
            wants_cv=wants_cv,
            wants_iot=wants_iot,
            wants_realtime=wants_realtime,
            wants_data_intensive=wants_data_intensive,
            wants_deploy=wants_deploy,
            wants_frontend_only=wants_frontend_only,
            wants_backend_only=wants_backend_only,
            wants_mern=wants_mern,
            wants_mobile=wants_mobile,
            wants_desktop=wants_desktop,
            wants_devtool=wants_devtool,
            wants_automation=wants_automation,
        )

    def _pick_category(self, **flags: Any) -> str:
        if flags["wants_frontend_only"]:
            return "frontend_application"
        if flags["wants_mern"]:
            return "mern_application"
        if flags["wants_db_tool"]:
            return "database_application"
        if flags["wants_rag"]:
            return "rag_application"
        if flags["wants_cv"]:
            return "computer_vision_application"
        if flags["wants_iot"]:
            return "iot_application"
        if flags["wants_realtime"]:
            return "realtime_application"
        if flags["wants_data_intensive"]:
            return "data_intensive_application"
        if flags["wants_automation"]:
            return "automation_tool"
        if flags["wants_mobile"]:
            return "mobile_application"
        if flags["wants_desktop"]:
            return "desktop_application"
        if flags["wants_devtool"]:
            return "developer_tool"
        if flags["wants_backend_only"]:
            return "api_service"
        if flags["wants_ai_ml"]:
            return "ai_ml_application"
        if flags["wants_frontend"] and flags["wants_backend"]:
            return "fullstack_application"
        if flags["wants_backend"]:
            return "backend_application"
        if flags["wants_frontend"]:
            return "frontend_application"
        return "fullstack_application"

    @staticmethod
    def _application_type(category: str) -> str:
        return {
            "frontend_application": "Frontend Web Application",
            "mern_application": "MERN Full-Stack Application",
            "database_application": "Database Schema & Modeling Application",
            "rag_application": "RAG & Retrieval AI Application",
            "computer_vision_application": "Computer Vision / Deep Learning Application",
            "iot_application": "IoT Application",
            "realtime_application": "Real-Time Collaborative Application",
            "data_intensive_application": "Data-Intensive Application",
            "ai_ml_application": "AI / Machine Learning Application",
            "automation_tool": "Workflow Automation Tool",
            "mobile_application": "Mobile Application",
            "desktop_application": "Desktop Application",
            "developer_tool": "Developer Tool",
            "api_service": "Backend API Service",
            "backend_application": "Backend Application",
            "fullstack_application": "Full-Stack Web Application",
        }.get(category, "Software Application")

    def _build_stack(self, *, lower: str, **f: Any) -> list[str]:
        stack: list[str] = []
        if f["wants_mern"]:
            stack.extend(["MongoDB", "Express.js", "React", "Node.js"])
        else:
            if _has(lower, r"\bnext\.?js\b"):
                stack.append("Next.js")
            elif f["wants_mobile"]:
                stack.append("React Native")
            elif _has(lower, r"\breact\b") or f["wants_frontend"]:
                stack.append("React")
            if _has(lower, r"\btailwind\b") or f["wants_frontend"]:
                stack.append("Tailwind CSS")
            if f["wants_backend"] or f["wants_rag"] or f["wants_cv"] or f["wants_iot"]:
                if _has(lower, r"\bfastapi\b"):
                    stack.append("FastAPI")
                elif _has(lower, r"\bexpress\b"):
                    stack.append("Express.js")
                elif _has(lower, r"\bdjango\b"):
                    stack.append("Django")
                elif _has(lower, r"\bflask\b"):
                    stack.append("Flask")
                elif _has(lower, r"\bnode\b|\bjavascript\b|\btypescript\b"):
                    stack.append("Node.js / Express.js")
                elif f["wants_rag"] or f["wants_cv"] or f["wants_ml"]:
                    stack.append("FastAPI")
                else:
                    stack.append("FastAPI")
            if _has(lower, r"\bmongo(db)?\b"):
                stack.append("MongoDB")
            elif _has(lower, r"\bsqlite\b"):
                stack.append("SQLite")
            elif _has(lower, r"\bmysql\b"):
                stack.append("MySQL")
            elif f["wants_iot"]:
                stack.append("PostgreSQL")
                stack.append("Time-Series Database")
            elif f["wants_data_intensive"]:
                stack.append("DuckDB")
            elif f["wants_database"]:
                stack.append("PostgreSQL")
        if f["wants_rag"] or f["wants_cv"] or f["wants_ml"] or f["wants_ai_ml"]:
            stack.append("Python / LLM Inference")
        if f["wants_rag"]:
            if _has(lower, r"\bqdrant\b"):
                stack.append("Qdrant")
            elif _has(lower, r"\bpinecone\b"):
                stack.append("Pinecone")
            elif "PostgreSQL" in stack:
                stack.append("pgvector")
            else:
                stack.append("Vector Database")
            stack.append("Embeddings")
        if f["wants_cv"]:
            stack.extend(["PyTorch", "OpenCV"])
        if f["wants_ml"] and not f["wants_cv"]:
            stack.append("scikit-learn")
        if f["wants_iot"]:
            stack.append("MQTT")
        if f["wants_realtime"]:
            stack.append("WebSocket")
        if f["wants_data_intensive"]:
            if _has(lower, r"\bspark\b") or _has(lower, r"\bkafka\b"):
                stack.append("Apache Spark")
            stack.append("Data Warehouse")
        if f["wants_auth"]:
            stack.append("JWT" if _has(lower, r"\bjwt\b") else "Session Authentication")
        if f["wants_deploy"]:
            stack.append("Docker")
        if _has(lower, r"\btailwind\b") and "Tailwind CSS" not in stack:
            stack.append("Tailwind CSS")
        return _unique(stack)

    def _frontend_requirements(self, *, lower: str, **f: Any) -> list[str]:
        reqs: list[str] = []
        if f["wants_frontend"]:
            reqs.extend(["Pages & routing", "Reusable UI components", "Responsive design system"])
            if _has(lower, r"\bkanban\b|\btask management\b"):
                reqs.append("Kanban board with status columns")
            if _has(lower, r"\bsearch|filter\b"):
                reqs.append("Search and filtering UI")
            if _has(lower, r"\bportfolio|showcase|projects\b"):
                reqs.append("Project showcase and case studies")
            if f["wants_db_tool"]:
                reqs.extend(["Interactive entity-relationship canvas", "Table & field inspector"])
            if f["wants_backend"]:
                reqs.append("Typed API client integration")
            if f["wants_realtime"]:
                reqs.append("Live presence and shared state UI")
        return reqs

    def _backend_requirements(self, *, lower: str, **f: Any) -> list[str]:
        reqs: list[str] = []
        if f["wants_backend"]:
            reqs.extend(
                ["REST API endpoints", "Request validation & error handling", "Service layer"]
            )
            if _has(lower, r"\btask|todo|kanban\b"):
                reqs.append("Task CRUD & status transitions")
            if f["wants_rag"]:
                reqs.extend(
                    [
                        "Document ingestion and parsing pipeline",
                        "Embedding generation and vector indexing",
                        "Retrieval and grounded answer endpoints",
                    ]
                )
            if f["wants_cv"]:
                reqs.extend(["Dataset upload & preprocessing API", "Training job API"])
            if f["wants_iot"]:
                reqs.extend(["Device telemetry ingestion endpoint", "Alert rule evaluation"])
            if f["wants_realtime"]:
                reqs.extend(["WebSocket gateway", "Shared state synchronisation"])
            if f["wants_data_intensive"]:
                reqs.extend(["Batch/stream ingestion", "Transformation & orchestration jobs"])
        return reqs

    def _database_requirements(self, *, lower: str, **f: Any) -> list[str]:
        reqs: list[str] = []
        if f["wants_db"]:
            reqs.append("Schema & data models")
            if f["wants_mern"] or _has(lower, r"\bmongo\b"):
                reqs.append("MongoDB collections & Mongoose schemas")
            else:
                reqs.append("Relational tables & migrations")
            if f["wants_db_tool"]:
                reqs.extend(["Entity-relationship validation", "SQL/DDL export"])
            if f["wants_iot"]:
                reqs.append("Time-series storage for device telemetry")
            if f["wants_data_intensive"]:
                reqs.append("Analytics store for large datasets")
            if f["wants_rag"]:
                reqs.append("Vector embeddings and chunk metadata")
        return reqs

    def _ai_requirements(self, *, wants_ai_ml: bool, **f: Any) -> list[str]:
        reqs: list[str] = []
        if wants_ai_ml:
            reqs.extend(
                ["Data ingestion & preprocessing", "Model inference pipeline", "Evaluation"]
            )
            if f["wants_rag"]:
                reqs.extend(["Chunking & vector retrieval", "Grounded citation output"])
            if f["wants_cv"]:
                reqs.extend(["Image preprocessing & augmentation", "Training and validation loop"])
            if f["wants_ml"] and not f["wants_cv"]:
                reqs.extend(["Feature engineering", "Model selection & training"])
        return reqs

    def _auth_requirements(self, *, lower: str, wants_auth: bool) -> list[str]:
        if not wants_auth:
            return []
        reqs = [
            "User registration & login",
            "Token/session verification",
            "User-scoped authorization",
        ]
        if _has(lower, r"\b(rbac|roles?|organi[sz]ations?|multi[- ]?tenant|admin)\b"):
            reqs.append("Role-based access control")
        return reqs

    @staticmethod
    def _integrations(lower: str) -> list[str]:
        integrations: list[str] = []
        for pattern, label in [
            (r"\bgithub\b", "GitHub API"),
            (r"\bstripe\b", "Stripe Billing"),
            (r"\bsupabase\b", "Supabase"),
            (r"\bgroq\b", "Groq Inference"),
            (r"\bollama\b", "Ollama Local Inference"),
            (r"\bopenai\b|\bgpt\b", "OpenAI API"),
            (r"\bslack\b", "Slack"),
            (r"\btwilio\b", "Twilio"),
        ]:
            if _has(lower, pattern):
                integrations.append(label)
        return integrations

    @staticmethod
    def _excluded(
        *,
        wants_frontend_only: bool,
        wants_db: bool,
        wants_auth: bool,
        wants_deploy: bool,
        wants_ai_ml: bool,
        wants_backend: bool,
    ) -> list[str]:
        if wants_frontend_only:
            return [
                "backend_services",
                "database",
                "authentication",
                "cloud_infrastructure",
                "kubernetes",
                "ai_ml_pipeline",
            ]
        excluded: list[str] = []
        if not wants_db:
            excluded.append("database")
        if not wants_auth:
            excluded.append("authentication")
        if not wants_deploy:
            excluded.append("cloud_infrastructure")
        if not wants_ai_ml:
            excluded.append("ai_ml_pipeline")
        if not wants_backend:
            excluded.append("backend_services")
        return excluded

    def _features(self, lower: str, category: str, *, wants_frontend_only: bool) -> list[str]:
        features = [label for pattern, label in _FEATURE_RULES if _has(lower, pattern)]
        core_by_category = {
            "frontend_application": "Project showcase and enquiry flow",
            "mern_application": "Full-stack task workflow with authenticated persistence",
            "database_application": "Interactive database schema design and DDL generation",
            "rag_application": "Retrieval-augmented question answering with citations",
            "computer_vision_application": "Computer vision model training and inference",
            "iot_application": "IoT telemetry collection and alerting",
            "realtime_application": "Real-time multi-user synchronisation",
            "data_intensive_application": "Scalable data ingestion and transformation",
            "ai_ml_application": "Machine learning model training and inference",
            "automation_tool": "Workflow trigger-action automation",
            "mobile_application": "Mobile client experience",
            "desktop_application": "Desktop client experience",
            "developer_tool": "Developer tooling workflow",
            "api_service": "Backend API service",
            "backend_application": "Backend application workflow",
            "fullstack_application": "End-to-end web application workflow",
        }
        if category in core_by_category:
            features.append(core_by_category[category])
        if wants_frontend_only and not features:
            features.append("Responsive frontend experience")
        return _unique(features)

    @staticmethod
    def _roles(lower: str, *, wants_auth: bool) -> tuple[list[str], list[str]]:
        names: list[str] = []
        users: list[str] = []
        for pattern, name, purpose in _ROLE_RULES:
            if _has(lower, pattern):
                names.append(name)
                users.append(purpose)
        if not names:
            if wants_auth or _has(lower, r"\busers?\b|\bmultiple users\b"):
                names.append("Registered user")
                users.append("Signs in and uses the application's core workflow")
            else:
                names.append("End user")
                users.append("Uses the application's core workflow")
        if wants_auth and any(
            _has(lower, p) for p in (r"\bmulti[- ]?(?:tenant|organi[sz]ation)\b", r"\badmin\b")
        ):
            if "Administrator" not in names:
                names.append("Administrator")
                users.append("Manages users, roles, and platform settings")
        return _unique(names), _unique(users)

    @staticmethod
    def _non_functional(lower: str, category: str) -> list[str]:
        nfrs: list[str] = []
        rules: list[tuple[str, str]] = [
            (
                r"\b(fast|performance|low latency|sub[- ]?second|real[- ]?time)\b",
                "Performance: key actions should respond quickly under expected load.",
            ),
            (
                r"\b(scale|scalability|high traffic|millions|thousands of users)\b",
                "Scalability: the system should handle growth without redesign.",
            ),
            (
                r"\b(secure|security|encrypt|authentication|authorization)\b",
                "Security: authenticate requests and protect data in transit and at rest.",
            ),
            (
                r"\b(reliable|reliability|uptime|fault[- ]?toleran|availability)\b",
                "Reliability: failures should be handled gracefully with clear recovery behaviour.",
            ),
            (
                r"\b(hipaa|phi|patient|medical)\b",
                "Privacy: protect regulated health data and minimise exposure.",
            ),
            (
                r"\b(gdpr|privacy|personal data)\b",
                "Privacy: support data export, deletion, and minimisation where applicable.",
            ),
            (
                r"\b(audit|compliance|traceab)\b",
                "Compliance: record an audit trail for sensitive actions.",
            ),
            (
                r"\b(accessible|accessibility|a11y|wcag)\b",
                "Accessibility: meet WCAG 2.2 AA for primary workflows.",
            ),
            (
                r"\b(offline|weak connection|edge)\b",
                "Availability: degrade gracefully on weak or intermittent networks.",
            ),
            (
                r"\b(maintain|maintainability|modular|tested)\b",
                "Maintainability: keep modules separated and covered by automated tests.",
            ),
            (
                r"\b(deploy|docker|cloud|local)\b",
                "Deployment: provide reproducible local and deployment configuration.",
            ),
        ]
        for pattern, text in rules:
            if _has(lower, pattern) and text not in nfrs:
                nfrs.append(text)
        if not nfrs:
            nfrs.append("Maintainability: keep modules separated and covered by automated tests.")
        if category in {
            "rag_application",
            "computer_vision_application",
            "ai_ml_application",
            "realtime_application",
            "data_intensive_application",
        }:
            perf = "Performance: key actions should respond quickly under expected load."
            if perf not in nfrs:
                nfrs.append(perf)
        if category in {
            "rag_application",
            "computer_vision_application",
            "realtime_application",
            "iot_application",
            "data_intensive_application",
        }:
            scale = "Scalability: the system should handle growth without redesign."
            if scale not in nfrs:
                nfrs.append(scale)
        if category in {"rag_application", "computer_vision_application", "iot_application"}:
            privacy = "Privacy: protect sensitive data and minimise exposure."
            if not any("Privacy" in item for item in nfrs):
                nfrs.append(privacy)
        return nfrs

    @staticmethod
    def _constraints(lower: str) -> list[str]:
        constraints: list[str] = []
        if _has(lower, r"\b(local|locally|on[- ]prem|self[- ]hosted|ollama|llama\.cpp)\b"):
            constraints.append(
                "Language models and services should be able to run locally or on-premises."
            )
        if _has(lower, r"\b(open[- ]source|free)\b"):
            constraints.append("Prefer free and open-source technologies where practical.")
        if _has(lower, r"\b(student|low[- ]cost|cheap|budget|free tier)\b"):
            constraints.append("Keep hosting and tooling costs low.")
        if _has(lower, r"\b(cloud|aws|gcp|azure|vercel|render|fly\.io)\b"):
            constraints.append("Target cloud hosting.")
        if _has(lower, r"\b(docker|kubernetes|k8s|container)\b"):
            constraints.append("Containerised deployment is expected.")
        if _has(lower, r"\b(hipaa|phi|medical|patient|health|gdpr|personal data)\b"):
            constraints.append("Sensitive or regulated data must be protected.")
        if _has(lower, r"\b(high traffic|millions|scale|real[- ]?time)\b"):
            constraints.append("Must handle concurrent users or large data volume.")
        if _has(lower, r"\b(mobile|ios|android)\b"):
            constraints.append("Must work on mobile devices.")
        return constraints

    @staticmethod
    def _ambiguity(
        *,
        description: str,
        roles: list[str],
        wants_auth: bool,
        wants_db: bool,
        wants_ai_ml: bool,
        wants_deploy: bool,
        features: list[str],
    ) -> tuple[list[str], list[str]]:
        words = [w for w in re.split(r"\s+", description.strip()) if w]
        assumptions: list[str] = []
        questions: list[str] = []
        if len(words) < 12:
            questions.append("What is the main action a user should complete in the product?")
            questions.append("Who are the primary users of the application?")
        if roles == ["End user"] and len(words) >= 12:
            questions.append("Who are the primary users, and what is their main goal?")
        if wants_db and not any("store" in f.lower() or "storage" in f.lower() for f in features):
            questions.append("What data must be stored and how long should it be kept?")
        if not wants_auth and re.search(r"\busers?\b|multiple users|teams?\b", description, re.I):
            questions.append("Should user accounts and sign-in be included?")
            assumptions.append(
                "Mind assumes authenticated accounts will be added because multiple users are mentioned."
            )
        if not wants_auth:
            assumptions.append(
                "Mind assumes public or internal access without sign-in unless auth is added."
            )
        if not wants_deploy:
            questions.append("Where will this run: local machine, self-hosted server, or cloud?")
            assumptions.append(
                "Mind assumes local or self-hosted deployment until a cloud provider is chosen."
            )
        if wants_ai_ml and not re.search(
            r"\b(groq|ollama|openai|llama|anthropic|gemini|local(?:ly)?|on[- ]prem)\b",
            description,
            re.I,
        ):
            questions.append("Which model provider or local runtime should be used?")
            assumptions.append(
                "Mind recommends Groq for hosted inference and Ollama for local inference."
            )
        if not re.search(
            r"\b(free|open[- ]source|budget|cost|paid|enterprise)\b", description, re.I
        ):
            assumptions.append(
                "Mind assumes free or open-source tools are preferred where practical."
            )
        return assumptions[:6], questions[:3]

    @staticmethod
    def _complexity(
        *,
        stack: list[str],
        is_hybrid: bool,
        wants_frontend_only: bool,
        wants_ai_ml: bool,
        wants_realtime: bool,
        wants_iot: bool,
        wants_data_intensive: bool,
        wants_auth: bool,
    ) -> str:
        score = len(stack)
        score += 2 if is_hybrid else 0
        score += 2 if wants_ai_ml else 0
        score += 1 if wants_realtime else 0
        score += 1 if wants_iot else 0
        score += 2 if wants_data_intensive else 0
        score += 1 if wants_auth else 0
        if wants_frontend_only:
            return "low" if score < 5 else "medium"
        if score >= 8:
            return "high"
        if score >= 4:
            return "medium"
        return "low"
