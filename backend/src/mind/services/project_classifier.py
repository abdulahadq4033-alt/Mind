"""Project classification engine deriving requirements and exclusions from natural language."""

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

    def to_dict(self) -> dict[str, Any]:
        """Serialize classification to a JSON-friendly dictionary."""
        return asdict(self)


def _has(text: str, pattern: str) -> bool:
    return re.search(pattern, text, re.IGNORECASE) is not None


class ProjectClassifierService:
    """Analyzes a natural-language description without forcing fixed templates."""

    def classify(self, description: str, *, name: str | None = None) -> ProjectClassification:
        """Classify project requirements, stack, and explicit exclusions."""
        text = f"{name or ''} {description}".strip()
        lower = text.lower()

        wants_frontend_only = _has(
            lower, r"\b(frontend[- ]only|static site|landing page|portfolio|brochure)\b"
        ) and not _has(lower, r"\b(backend|database|mongodb|postgres|mysql|express|api server|auth)\b")

        wants_mern = _has(lower, r"\bmern\b") or (
            _has(lower, r"\bmongo(db)?\b")
            and _has(lower, r"\bexpress\b")
            and _has(lower, r"\breact\b")
        )
        wants_db_tool = _has(
            lower,
            r"\b(database schema|schema design|erd|entity[- ]relationship|db diagram|sql designer|drawdb)\b",
        )
        wants_rag = _has(lower, r"\b(rag|retrieval[- ]augmented|vector search|embeddings|pgvector)\b")
        wants_ai_ml = wants_rag or _has(
            lower,
            r"\b(ai|ml|machine learning|deep learning|training|inference|model|llm|pytorch|tensorflow|scikit)\b",
        )
        wants_automation = _has(
            lower, r"\b(automation|workflow builder|n8n|cron|scheduler|pipeline|webhook runner)\b"
        )
        wants_mobile = _has(lower, r"\b(mobile app|ios|android|react native|flutter)\b")
        wants_desktop = _has(lower, r"\b(desktop app|electron|tauri|pyqt|tkinter)\b")
        wants_devtool = _has(
            lower, r"\b(cli|developer tool|sdk|linter|ide extension|mcp server|compiler)\b"
        )
        wants_data_eng = _has(
            lower, r"\b(etl|data pipeline|spark|dbt|airflow|kafka|data warehouse)\b"
        )
        wants_backend_only = (
            _has(lower, r"\b(backend[- ]only|api service|microservice|rest api|graphql api)\b")
            and not _has(lower, r"\b(react|next\.?js|vue|svelte|frontend|ui|portfolio|dashboard)\b")
        )

        wants_auth = _has(
            lower, r"\b(auth|authentication|login|sign[- ]in|register|jwt|oauth|rbac|session)\b"
        )
        wants_db = (
            wants_mern
            or wants_db_tool
            or _has(
                lower,
                r"\b(database|postgres|postgresql|mongodb|mysql|sqlite|prisma|sqlalchemy|mongoose|persistence)\b",
            )
        )
        wants_frontend = (
            wants_frontend_only
            or wants_mern
            or wants_db_tool
            or _has(
                lower,
                r"\b(react|next\.?js|vue|angular|svelte|tailwind|frontend|ui|kanban|dashboard|portfolio|website|web app)\b",
            )
        )
        wants_backend = (
            wants_mern
            or wants_backend_only
            or wants_auth
            or wants_db
            or _has(
                lower,
                r"\b(backend|express|fastapi|django|flask|node\.?js|nest|api|server|crud|endpoint)\b",
            )
        ) and not wants_frontend_only
        wants_deploy = _has(
            lower, r"\b(docker|kubernetes|k8s|aws|gcp|azure|ci/cd|vercel|terraform|deploy)\b"
        )

        # Determine primary category & hybrid flag
        active_domains = sum(
            [
                1 if wants_frontend and not wants_backend else 0,
                1 if wants_backend and not wants_frontend else 0,
                1 if (wants_frontend and wants_backend) else 0,
                1 if wants_ai_ml else 0,
                1 if wants_db_tool else 0,
                1 if wants_automation else 0,
                1 if wants_mobile else 0,
                1 if wants_desktop else 0,
                1 if wants_devtool else 0,
                1 if wants_data_eng else 0,
            ]
        )
        is_hybrid = active_domains > 1

        if wants_frontend_only:
            category = "frontend_application"
            app_type = "Frontend Web Application"
        elif wants_mern:
            category = "mern_application"
            app_type = "MERN Full-Stack Application"
        elif wants_db_tool:
            category = "database_application"
            app_type = "Database Schema & Modeling Application"
        elif wants_rag:
            category = "rag_application"
            app_type = "RAG & Retrieval AI Application"
        elif wants_ai_ml:
            category = "ai_ml_application"
            app_type = "AI / Machine Learning Application"
        elif wants_automation:
            category = "automation_tool"
            app_type = "Workflow Automation Tool"
        elif wants_data_eng:
            category = "data_engineering_application"
            app_type = "Data Engineering Pipeline"
        elif wants_mobile:
            category = "mobile_application"
            app_type = "Mobile Application"
        elif wants_desktop:
            category = "desktop_application"
            app_type = "Desktop Application"
        elif wants_devtool:
            category = "developer_tool"
            app_type = "Developer Tool"
        elif wants_backend_only:
            category = "api_service"
            app_type = "Backend API Service"
        elif wants_frontend and wants_backend:
            category = "fullstack_application"
            app_type = "Full-Stack Web Application"
        elif wants_backend:
            category = "backend_application"
            app_type = "Backend Application"
        else:
            category = "frontend_application" if wants_frontend else "fullstack_application"
            app_type = "Web Application"

        # Stack
        stack: list[str] = []
        if wants_mern:
            stack.extend(["MongoDB", "Express.js", "React", "Node.js"])
        else:
            if _has(lower, r"\bnext\.?js\b"):
                stack.append("Next.js")
            elif _has(lower, r"\breact\b") or wants_frontend:
                stack.append("React")
            if _has(lower, r"\btailwind\b") or wants_frontend:
                stack.append("Tailwind CSS")
            if _has(lower, r"\bfastapi\b"):
                stack.append("FastAPI")
            elif _has(lower, r"\bexpress\b"):
                stack.append("Express.js")
            elif wants_backend:
                stack.append("Node.js / Express.js" if _has(lower, r"\bnode\b") else "FastAPI")
            if _has(lower, r"\bmongo(db)?\b"):
                stack.append("MongoDB")
            elif _has(lower, r"\bpostgres(ql)?\b") or (wants_db and not wants_mern):
                stack.append("PostgreSQL")
        if _has(lower, r"\btailwind\b") and "Tailwind CSS" not in stack:
            stack.append("Tailwind CSS")
        if wants_auth and _has(lower, r"\bjwt\b"):
            stack.append("JWT")
        if wants_ai_ml:
            stack.append("Python / LLM Inference")

        # Requirements
        fe_reqs: list[str] = []
        if wants_frontend:
            fe_reqs.extend(["Pages & routing", "Reusable UI components", "Responsive design system"])
            if _has(lower, r"\bkanban\b"):
                fe_reqs.append("Kanban board with status columns")
            if _has(lower, r"\bsearch|filter\b"):
                fe_reqs.append("Search and filtering UI")
            if _has(lower, r"\bportfolio|showcase|projects\b"):
                fe_reqs.append("Project showcase and case studies")
            if wants_db_tool:
                fe_reqs.extend(["Interactive entity-relationship canvas", "Table & field inspector"])
            if wants_backend:
                fe_reqs.append("Typed API client integration")

        be_reqs: list[str] = []
        if wants_backend:
            be_reqs.extend(["REST API endpoints", "Request validation & error handling", "Service layer"])
            if _has(lower, r"\btask|todo|kanban\b"):
                be_reqs.append("Task CRUD & status transitions")

        db_reqs: list[str] = []
        if wants_db:
            db_reqs.append("Schema & data models")
            if wants_mern or _has(lower, r"\bmongo\b"):
                db_reqs.append("MongoDB collections & Mongoose schemas")
            else:
                db_reqs.append("Relational tables & migrations")
            if wants_db_tool:
                db_reqs.extend(["Entity-relationship validation", "SQL/DDL export"])

        ai_reqs: list[str] = []
        if wants_ai_ml:
            ai_reqs.extend(["Data ingestion & preprocessing", "Model inference pipeline", "Evaluation"])
            if wants_rag:
                ai_reqs.extend(["Chunking & vector retrieval", "Grounded citation output"])

        auth_reqs: list[str] = []
        if wants_auth:
            auth_reqs.extend(["User registration & login", "Token/session verification", "User-scoped authorization"])

        integrations: list[str] = []
        for pattern, label in [
            (r"\bgithub\b", "GitHub API"),
            (r"\bstripe\b", "Stripe Billing"),
            (r"\bsupabase\b", "Supabase"),
            (r"\bgroq\b", "Groq Inference"),
        ]:
            if _has(lower, pattern):
                integrations.append(label)

        deploy_reqs: list[str] = []
        if wants_deploy:
            deploy_reqs.append("Containerization & deployment config")

        test_reqs = ["Unit tests"]
        if wants_backend:
            test_reqs.append("API integration tests")
        if wants_frontend:
            test_reqs.append("Component & UI flow tests")

        # Explicit exclusions
        excluded: list[str] = []
        if wants_frontend_only:
            excluded.extend(
                [
                    "backend_services",
                    "database",
                    "authentication",
                    "cloud_infrastructure",
                    "kubernetes",
                ]
            )
        else:
            if not wants_db:
                excluded.append("database")
            if not wants_auth:
                excluded.append("authentication")
            if not wants_deploy:
                excluded.append("cloud_infrastructure")
            if not wants_ai_ml:
                excluded.append("ai_ml_pipeline")

        complexity = "high" if (len(stack) >= 5 or is_hybrid) else ("low" if wants_frontend_only else "medium")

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
        )
