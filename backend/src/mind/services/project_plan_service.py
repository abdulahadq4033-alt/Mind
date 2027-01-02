"""Project planning service: generate, version, replan, and persist plans and workspaces."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from mind.domain.errors import MindError, NotFoundError, ValidationFailedError
from mind.domain.project_plan import (
    EngineeringTask,
    FunctionalRequirement,
    GenerationMetadata,
    PlanVersionResponse,
    ProjectPlan,
    ReplanImpact,
    RiskItem,
    StackDecisionInput,
    UserRole,
    WorkspaceDefinition,
)
from mind.inference.pipeline import InferencePipeline
from mind.inference.port import TaskType
from mind.inference.routing import StaticRouter
from mind.repositories.models import ActivityEvent, Project, ProjectPlanVersion
from mind.repositories.projects import ProjectRepository
from mind.services.project_classifier import ProjectClassification, ProjectClassifierService
from mind.services.project_plan_builder import ProjectPlanBuilderService
from mind.services.tech_stack import TechStackRecommenderService
from mind.services.workspace_research import WorkspaceResearchService

_NODE_TYPE_MAP = {
    "ui_view": "frontend",
    "api_contract": "api",
    "auth_rule": "auth",
    "security_control": "auth",
    "data_entity": "database",
    "infrastructure": "infra",
}
_CATEGORY_NODE_MAP = {
    "frontend": "frontend",
    "backend": "backend",
    "database": "database",
    "security": "auth",
    "ai_ml": "ai",
    "infrastructure": "infra",
    "integrations": "external",
    "iot": "external",
    "data": "backend",
    "testing": "backend",
}


class ModelPlanEnhancement(BaseModel):
    """Structured enhancement accepted from the configured language-model provider."""

    objective: str | None = Field(default=None, max_length=400)
    problem: str | None = Field(default=None, max_length=600)
    expected_outcome: str | None = Field(default=None, max_length=600)
    additional_functional_requirements: list[str] = Field(default_factory=list, max_length=6)
    additional_user_roles: list[str] = Field(default_factory=list, max_length=4)
    additional_risks: list[str] = Field(default_factory=list, max_length=6)
    additional_tasks: list[str] = Field(default_factory=list, max_length=8)


class ProjectPlanService:
    """Use cases for NLP planning, technology decisions, versioning, and replanning."""

    def __init__(self, session: Session, *, router: StaticRouter | None = None) -> None:
        self._session = session
        self._router = router
        self._projects = ProjectRepository(session)
        self._classifier = ProjectClassifierService()
        self._builder = ProjectPlanBuilderService()
        self._stacks = TechStackRecommenderService()

    # ------------------------------------------------------------------ #
    # Plan generation
    # ------------------------------------------------------------------ #
    def build_preview(
        self,
        *,
        description: str,
        name: str | None = None,
        enable_live_github: bool = False,
        use_model: bool = False,
    ) -> tuple[ProjectPlan, ProjectClassification, dict[str, Any]]:
        """Build a validated plan without persisting it."""
        return self._build_plan(
            description=description.strip(),
            name=name,
            enable_live_github=enable_live_github,
            use_model=use_model,
        )

    def _build_plan(
        self,
        *,
        description: str,
        name: str | None,
        enable_live_github: bool,
        use_model: bool,
    ) -> tuple[ProjectPlan, ProjectClassification, dict[str, Any]]:
        if not description.strip():
            raise ValidationFailedError("Project description must not be blank.")
        classification = self._classifier.classify(description, name=name)
        research: dict[str, Any] = {"queries": [], "references": [], "cached": False}
        try:
            research = WorkspaceResearchService(self._session).research(
                classification, enable_live_github=enable_live_github
            )
        except Exception:
            research = {"queries": [], "references": [], "cached": False}
        metadata = GenerationMetadata()
        plan = self._builder.build_plan(
            description=description,
            name=name,
            classification=classification,
            repository_references=list(research.get("references", [])),
            generation_metadata=metadata,
        )
        if use_model and self._router is not None:
            metadata, plan = self._enrich_with_model(
                plan=plan,
                classification=classification,
                route=description,
                name=plan.name,
                metadata=metadata,
            )
        plan.generation_metadata = metadata
        plan.validation = self._builder.validate(plan, classification)
        return plan, classification, research

    def _enrich_with_model(
        self,
        *,
        plan: ProjectPlan,
        classification: ProjectClassification,
        route: str,
        name: str,
        metadata: GenerationMetadata,
    ) -> tuple[GenerationMetadata, ProjectPlan]:
        """Optionally refine the deterministic plan with the configured provider."""
        if self._router is None:
            return metadata, plan
        provider_name: str | None = None
        try:
            selection = self._router.resolve(TaskType.REQUIREMENTS)
            provider_name = selection.target.value
            enhancement, metrics = InferencePipeline(self._router).generate(
                task_type=TaskType.REQUIREMENTS,
                output_schema=ModelPlanEnhancement,
                input_data={
                    "project_name": name,
                    "description": route[:3000],
                    "category": classification.project_category,
                    "requirements": [r.title for r in plan.functional_requirements[:12]],
                    "risks": [r.title for r in plan.risks[:8]],
                },
            )
        except (MindError, ValueError) as exc:
            reason = exc.message if isinstance(exc, MindError) else str(exc)
            return (
                GenerationMetadata(
                    engine="deterministic",
                    fallback_reason=(
                        "Model enrichment was unavailable; the deterministic plan was kept. "
                        f"Reason: {reason}"
                    ),
                ),
                plan,
            )
        self._apply_enhancement(plan, enhancement)
        return (
            GenerationMetadata(
                engine="model",
                provider=provider_name,
                model=metrics.model,
                prompt_version=metrics.prompt_version,
                fallback_reason=None,
            ),
            plan,
        )

    def _apply_enhancement(self, plan: ProjectPlan, enhancement: ModelPlanEnhancement) -> None:
        if enhancement.objective and enhancement.objective.strip():
            plan.overview.objective = enhancement.objective.strip()[:400]
        if enhancement.problem and enhancement.problem.strip():
            plan.overview.problem = enhancement.problem.strip()[:600]
        if enhancement.expected_outcome and enhancement.expected_outcome.strip():
            plan.overview.expected_outcome = enhancement.expected_outcome.strip()[:600]
        existing_req_titles = {r.title.lower() for r in plan.functional_requirements}
        for raw in enhancement.additional_functional_requirements:
            title = raw.strip()[:200]
            if not title or title.lower() in existing_req_titles:
                continue
            existing_req_titles.add(title.lower())
            plan.functional_requirements.append(
                FunctionalRequirement(
                    id=f"FR-M{len(plan.functional_requirements) + 1:03d}",
                    title=title,
                    description=f"Model-suggested requirement: {title}.",
                    priority="P2",
                    source="recommended",
                    acceptance_criteria=[
                        f"{title} is implemented and covered by a test",
                        "Invalid input is rejected with a clear error",
                    ],
                )
            )
        existing_role_names = {r.name.lower() for r in plan.user_roles}
        for raw in enhancement.additional_user_roles:
            role_name = raw.strip()[:80]
            if not role_name or role_name.lower() in existing_role_names:
                continue
            existing_role_names.add(role_name.lower())
            plan.user_roles.append(
                UserRole(
                    name=role_name,
                    description=f"Expected {role_name.lower()} of the application.",
                    goals=["Complete the primary workflow"],
                )
            )
        existing_risk_titles = {r.title.lower() for r in plan.risks}
        for raw in enhancement.additional_risks:
            title = raw.strip()[:200]
            if not title or title.lower() in existing_risk_titles:
                continue
            existing_risk_titles.add(title.lower())
            plan.risks.append(
                RiskItem(
                    id=f"RISK-M{len(plan.risks) + 1:03d}",
                    title=title,
                    description=f"Model-identified risk: {title}.",
                    severity="warning",
                    category="technical",
                    mitigation="Review this risk with the team and add a concrete mitigation task.",
                )
            )
        existing_task_titles = {t.title.lower() for t in plan.tasks}
        for index, raw in enumerate(enhancement.additional_tasks, start=1):
            title = raw.strip()[:200]
            if not title or title.lower() in existing_task_titles:
                continue
            existing_task_titles.add(title.lower())
            plan.tasks.append(
                EngineeringTask(
                    id=f"TASK-M{index:02d}",
                    title=title,
                    description=f"Model-suggested task: {title}.",
                    category="planning",
                    dependencies=[],
                    priority="P2",
                    complexity="medium",
                    expected_output=f"Completed {title}",
                    completion_criteria=["Outcome is verified and documented"],
                    phase_id=plan.roadmap[-1].id if plan.roadmap else None,
                )
            )

    def generate_and_persist(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        description: str,
        name: str | None = None,
        enable_live_github: bool = False,
        use_model: bool = False,
        change_summary: str = "Initial project plan",
    ) -> tuple[ProjectPlanVersion, ProjectPlan]:
        """Generate a plan, persist it as a new version, and update the project workspace."""
        project = self._require_project(workspace_id, project_id)
        plan, _classification, _research = self._build_plan(
            description=description.strip(),
            name=name or project.name,
            enable_live_github=enable_live_github,
            use_model=use_model,
        )
        if not plan.validation.valid:
            errors = [i.message for i in plan.validation.issues if i.severity == "error"]
            raise ValidationFailedError(
                "Generated plan failed validation.",
                details={"issues": errors},
            )
        row = self._persist_version(
            project=project,
            plan=plan,
            source_description=description.strip(),
            change_summary=change_summary,
            parent_version=None,
        )
        return row, plan

    # ------------------------------------------------------------------ #
    # Versioning and retrieval
    # ------------------------------------------------------------------ #
    def _require_project(self, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def list_versions(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[ProjectPlanVersion]:
        self._require_project(workspace_id, project_id)
        stmt = (
            select(ProjectPlanVersion)
            .where(ProjectPlanVersion.project_id == project_id)
            .order_by(ProjectPlanVersion.version.desc())
        )
        return list(self._session.scalars(stmt).all())

    def get_latest(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> ProjectPlanVersion | None:
        versions = self.list_versions(workspace_id=workspace_id, project_id=project_id)
        return versions[0] if versions else None

    def get_version(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, version: int
    ) -> ProjectPlanVersion:
        self._require_project(workspace_id, project_id)
        stmt = select(ProjectPlanVersion).where(
            ProjectPlanVersion.project_id == project_id,
            ProjectPlanVersion.version == version,
        )
        row = self._session.scalar(stmt)
        if row is None:
            raise NotFoundError(
                "Plan version not found.",
                details={"project_id": str(project_id), "version": version},
            )
        return row

    def latest_plan(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> ProjectPlan | None:
        row = self.get_latest(workspace_id=workspace_id, project_id=project_id)
        if row is None:
            return None
        return ProjectPlan.model_validate(row.plan_payload)

    def to_version_response(self, row: ProjectPlanVersion) -> PlanVersionResponse:
        plan = ProjectPlan.model_validate(row.plan_payload)
        workspace = WorkspaceDefinition.model_validate(row.workspace_definition)
        return PlanVersionResponse(
            id=str(row.id),
            project_id=str(row.project_id),
            version=row.version,
            source_description=row.source_description,
            change_summary=row.change_summary,
            parent_version=row.parent_version,
            plan=plan,
            workspace_definition=workspace,
            created_at=row.created_at.isoformat(),
        )

    # ------------------------------------------------------------------ #
    # Replanning and stack decisions
    # ------------------------------------------------------------------ #
    def replan(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        change_request: str,
        apply: bool = False,
        tech_overrides: list[StackDecisionInput] | None = None,
        use_model: bool = False,
    ) -> tuple[ProjectPlan, ReplanImpact, ProjectPlanVersion | None]:
        """Preview or apply a requirement change against the current plan version."""
        project = self._require_project(workspace_id, project_id)
        latest = self.get_latest(workspace_id=workspace_id, project_id=project_id)
        if latest is None:
            raise ValidationFailedError(
                "Generate a project plan before replanning.",
                details={"project_id": str(project_id)},
            )
        change = change_request.strip()
        if not change:
            raise ValidationFailedError("Change request must not be blank.")
        previous_plan = ProjectPlan.model_validate(latest.plan_payload)
        combined = f"{latest.source_description.strip()}\n\nAdditional requirements: {change}"
        classification = self._classifier.classify(combined, name=previous_plan.name)
        plan = self._builder.build_plan(
            description=combined,
            name=previous_plan.name,
            classification=classification,
            repository_references=list(previous_plan.repository_references),
        )
        # Replay prior stack decisions so accepted/rejected/replaced choices are preserved.
        for entry in previous_plan.tech_stack.decision_history:
            try:
                decision = StackDecisionInput.model_validate(entry)
            except ValidationError:
                continue
            try:
                plan.tech_stack = self._stacks.apply_decisions(
                    plan.tech_stack, [decision], classification
                )
            except ValidationFailedError:
                continue
        for override in tech_overrides or []:
            plan.tech_stack = self._stacks.apply_decisions(
                plan.tech_stack, [override], classification
            )
        plan.decisions = self._builder.decisions_from_stack(plan.tech_stack)
        impact = self._builder.diff_plans(previous_plan, plan)
        plan.replanning = {
            "impact": impact.model_dump(mode="json"),
            "change_request": change,
            "based_on_version": latest.version,
            "applied": bool(apply),
        }
        plan.generation_metadata = previous_plan.generation_metadata
        plan.validation = self._builder.validate(plan, classification)
        if not plan.validation.valid:
            errors = [i.message for i in plan.validation.issues if i.severity == "error"]
            raise ValidationFailedError(
                "Replanned plan failed validation.",
                details={"issues": errors},
            )
        row: ProjectPlanVersion | None = None
        if apply:
            row = self._persist_version(
                project=project,
                plan=plan,
                source_description=combined,
                change_summary=f"Replan from v{latest.version}: {change[:200]}",
                parent_version=latest.version,
            )
        return plan, impact, row

    def decide_stack(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        decisions: list[StackDecisionInput],
        apply: bool = True,
    ) -> tuple[ProjectPlan, ProjectPlanVersion | None]:
        """Accept, reject, or replace technology recommendations and recompute compatibility."""
        project = self._require_project(workspace_id, project_id)
        latest = self.get_latest(workspace_id=workspace_id, project_id=project_id)
        if latest is None:
            raise ValidationFailedError(
                "Generate a project plan before changing technology decisions.",
                details={"project_id": str(project_id)},
            )
        plan = ProjectPlan.model_validate(latest.plan_payload)
        classification = self._classifier.classify(latest.source_description, name=plan.name)
        if not decisions:
            raise ValidationFailedError("At least one stack decision is required.")
        updated_stack = self._stacks.apply_decisions(plan.tech_stack, decisions, classification)
        plan.tech_stack = updated_stack
        plan.decisions = self._builder.decisions_from_stack(updated_stack)
        plan.validation = self._builder.validate(plan, classification)
        if not plan.validation.valid:
            errors = [i.message for i in plan.validation.issues if i.severity == "error"]
            raise ValidationFailedError(
                "Technology decision makes the plan invalid.",
                details={"issues": errors},
            )
        row: ProjectPlanVersion | None = None
        if apply:
            summary = "; ".join(
                f"{d.decision}:{d.category}"
                + (f"→{d.replacement_name}" if d.replacement_name else "")
                for d in decisions
            )
            row = self._persist_version(
                project=project,
                plan=plan,
                source_description=latest.source_description,
                change_summary=f"Stack decision: {summary[:200]}",
                parent_version=latest.version,
            )
        return plan, row

    # ------------------------------------------------------------------ #
    # Persistence helpers
    # ------------------------------------------------------------------ #
    def _persist_version(
        self,
        *,
        project: Project,
        plan: ProjectPlan,
        source_description: str,
        change_summary: str,
        parent_version: int | None,
    ) -> ProjectPlanVersion:
        current_max = self._session.scalar(
            select(func.max(ProjectPlanVersion.version)).where(
                ProjectPlanVersion.project_id == project.id
            )
        )
        next_version = int(current_max or 0) + 1
        state = self.build_workspace_state(plan, project.id, version=next_version)
        existing_state = dict(project.workspace_state or {})
        for preserve in ("viewport", "schemaViewport"):
            if preserve in existing_state:
                state[preserve] = existing_state[preserve]
        row = ProjectPlanVersion(
            id=uuid.uuid4(),
            project_id=project.id,
            version=next_version,
            source_description=source_description,
            change_summary=change_summary,
            parent_version=parent_version,
            plan_payload=plan.model_dump(mode="json"),
            workspace_definition=plan.workspace_definition.model_dump(mode="json"),
        )
        self._session.add(row)
        project.category = plan.category
        project.workspace_state = state
        self._session.add(
            ActivityEvent(
                workspace_id=project.workspace_id,
                project_id=project.id,
                project_name=project.name,
                kind="planning",
                message=f"Saved plan version {next_version} for {project.name}.",
            )
        )
        self._session.commit()
        self._session.refresh(row)
        return row

    def build_workspace_state(
        self, plan: ProjectPlan, project_id: uuid.UUID, *, version: int | None = None
    ) -> dict[str, Any]:
        """Convert a plan into the frontend workspace state shape (items, edges, plan, modules)."""
        items: list[dict[str, Any]] = []
        for node in plan.architecture.nodes:
            mapped_type = _NODE_TYPE_MAP.get(
                node.node_type, _CATEGORY_NODE_MAP.get(node.category, "backend")
            )
            if node.node_type == "task":
                mapped_type = "backend"
            props = [
                {"key": "Category", "value": node.category},
                {"key": "Node type", "value": node.node_type},
            ]
            if node.dependencies:
                props.append({"key": "Depends on", "value": ", ".join(node.dependencies)})
            for key, value in node.metadata.items():
                props.append({"key": str(key), "value": str(value)})
            pos_x = int(round(float(node.position_3d.get("x", 0)))) + 420
            pos_y = int(round(float(node.position_3d.get("y", 0)))) + 320
            items.append(
                {
                    "id": node.key,
                    "kind": "node",
                    "type": mapped_type,
                    "name": node.title,
                    "description": node.description,
                    "x": pos_x,
                    "y": pos_y,
                    "properties": props,
                    "config": [],
                }
            )
        node_ids = {n.key for n in plan.architecture.nodes}
        edges = [
            {
                "id": f"{edge.source}-{edge.target}-{index}",
                "from": edge.source,
                "to": edge.target,
                "label": edge.type,
                "kind": "security" if edge.type == "secures" else "dependency",
            }
            for index, edge in enumerate(plan.architecture.edges)
            if edge.source in node_ids and edge.target in node_ids
        ]
        workspaces = [
            module.model_dump(mode="json") for module in plan.workspace_definition.modules
        ]
        tables = [
            {
                "name": entity.name,
                "purpose": entity.purpose,
                "columns": [
                    f"{col.name} {col.type}"
                    + (" pk" if col.primary_key else "")
                    + (" unique" if col.unique else "")
                    for col in entity.columns
                ],
            }
            for entity in plan.database.entities
        ]
        endpoints = [
            {
                "method": ep.method,
                "path": ep.path,
                "auth": ep.auth,
                "purpose": ep.purpose,
                "summary": ep.purpose,
            }
            for ep in plan.api.endpoints
        ]
        security_entries: list[dict[str, str]] = [
            {"label": "Constraint", "value": constraint} for constraint in plan.constraints
        ]
        security_entries.extend(
            {
                "label": f"NFR {nfr.category}",
                "value": nfr.requirement,
            }
            for nfr in plan.non_functional_requirements
            if nfr.category in {"Security", "Privacy", "Compliance"}
        )
        docs = []
        for module in plan.workspace_definition.modules:
            if module.type == "documentation":
                for section in module.initialData.sections:
                    body = section.body
                    if section.items:
                        body = (body + "\n\n" if body else "") + "\n".join(
                            f"- {item}" for item in section.items
                        )
                    docs.append(
                        {
                            "id": f"doc-{section.id}",
                            "title": section.title,
                            "body": body[:8000],
                        }
                    )
        active_recs = [
            r for r in plan.tech_stack.recommendations if r.status not in ("rejected", "replaced")
        ]
        refs: list[dict[str, Any]] = []
        for index, raw in enumerate(plan.repository_references[:8]):
            url = str(raw.get("url") or "")
            if not url.startswith(("http://", "https://")):
                continue
            title = str(raw.get("name") or raw.get("title") or url)
            license_value = raw.get("license")
            refs.append(
                {
                    "id": f"ref-{index + 1}",
                    "title": title,
                    "url": url,
                    "source": "github",
                    "pattern": str(raw.get("description") or "Reference architecture"),
                    "why": "Found by Mind research for this project category.",
                    "limitations": [
                        f"Licence listed: {license_value}. Check reuse terms before copying code."
                        if license_value
                        else "No licence was listed. Check reuse terms before copying code."
                    ],
                    "verified": True,
                    "meta": f"Licence: {license_value}" if license_value else None,
                }
            )
        now = datetime.now(UTC).isoformat()
        research = {
            "status": "live" if refs else "unavailable",
            "summary": (
                f"Checked live sources: {len(refs)} repository reference(s) found."
                if refs
                else "Live research was not run for this saved plan."
            ),
            "queries": [],
            "references": refs,
            "checkedAt": now,
        }
        planning = {
            "category": plan.category,
            "source": "ai",
            "proposalId": plan.id,
            "planVersion": version,
            "engine": {
                "mode": "model" if plan.generation_metadata.engine == "model" else "local",
                "label": (
                    f"AI model planner ({plan.generation_metadata.model or 'configured model'})"
                    if plan.generation_metadata.engine == "model"
                    else "Deterministic planner (FastAPI)"
                ),
                "note": (
                    plan.generation_metadata.fallback_reason
                    or (
                        "A configured model refined the deterministic plan; both passed validation."
                        if plan.generation_metadata.engine == "model"
                        else "No language model was called; the deterministic planning engine produced this plan."
                    )
                ),
                **(
                    {"model": plan.generation_metadata.model}
                    if plan.generation_metadata.model
                    else {}
                ),
            },
            "research": research,
            "understanding": {
                "summary": plan.description[:1000],
                "coreFunctionality": plan.features[:12],
                "functional": [r.title for r in plan.functional_requirements][:20],
                "nonFunctional": [nfr.requirement for nfr in plan.non_functional_requirements][:16],
                "technologies": [r.name for r in active_recs][:20],
                "data": [
                    f"{e.name} ({', '.join(c.name for c in e.columns[:5])})"
                    for e in plan.database.entities[:10]
                ],
                "integrations": list(plan.workspace_definition.integration_requirements)[:12],
                "security": [
                    nfr.requirement
                    for nfr in plan.non_functional_requirements
                    if nfr.category in {"Security", "Privacy", "Compliance"}
                ][:10],
                "infrastructure": [
                    f"{r.name}: {r.purpose}" for r in active_recs if r.category == "infrastructure"
                ][:8],
                "scalability": [
                    nfr.requirement
                    for nfr in plan.non_functional_requirements
                    if nfr.category == "Scalability"
                ][:6],
                "followUps": [q.question for q in plan.open_questions][:3],
            },
            "technologies": [
                {"name": r.name, "role": r.role, "reason": r.why} for r in active_recs[:14]
            ],
            "dependencies": [],
            "architectureSummary": plan.architecture.summary,
            "approvedAt": now,
            "changeLog": [
                row_summary
                for row_summary in [plan.replanning.get("change_request")]
                if row_summary
            ],
        }
        return {
            "items": items,
            "edges": edges,
            "plan": {
                "endpoints": endpoints,
                "tables": tables,
                "security": security_entries,
                "infrastructure": [
                    {"label": r.name, "value": r.purpose}
                    for r in active_recs
                    if r.category == "infrastructure"
                ],
                "docs": docs,
            },
            "workspaces": workspaces,
            "planning": planning,
            "projectId": str(project_id),
        }

    def get_agent_plan_context(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> dict[str, Any] | None:
        """Compact plan context for MCP agents (approved technology stack and tasks included)."""
        row = self.get_latest(workspace_id=workspace_id, project_id=project_id)
        if row is None:
            return None
        plan = ProjectPlan.model_validate(row.plan_payload)
        active_recs = [
            r for r in plan.tech_stack.recommendations if r.status not in ("rejected", "replaced")
        ]
        return {
            "version": row.version,
            "plan_id": plan.id,
            "name": plan.name,
            "category": plan.category,
            "application_type": plan.application_type,
            "overview": plan.overview.model_dump(mode="json"),
            "requirements": [
                {
                    "id": r.id,
                    "title": r.title,
                    "priority": r.priority,
                    "source": r.source,
                    "acceptance_criteria": r.acceptance_criteria,
                }
                for r in plan.functional_requirements
            ],
            "non_functional_requirements": [
                {"id": n.id, "category": n.category, "requirement": n.requirement}
                for n in plan.non_functional_requirements
            ],
            "constraints": plan.constraints,
            "tech_stack": {
                "recommendations": [
                    {
                        "category": r.category,
                        "name": r.name,
                        "role": r.role,
                        "status": r.status,
                        "why": r.why,
                    }
                    for r in active_recs
                ],
                "compatibility": plan.tech_stack.compatibility.model_dump(mode="json"),
            },
            "architecture": {
                "summary": plan.architecture.summary,
                "nodes": [
                    {
                        "key": n.key,
                        "type": n.node_type,
                        "category": n.category,
                        "title": n.title,
                        "description": n.description,
                    }
                    for n in plan.architecture.nodes
                ],
                "edges": [e.model_dump(mode="json") for e in plan.architecture.edges],
            },
            "database": plan.database.model_dump(mode="json"),
            "api": plan.api.model_dump(mode="json"),
            "roadmap": [p.model_dump(mode="json") for p in plan.roadmap],
            "tasks": [
                {
                    "id": t.id,
                    "title": t.title,
                    "category": t.category,
                    "priority": t.priority,
                    "complexity": t.complexity,
                    "dependencies": t.dependencies,
                    "completion_criteria": t.completion_criteria,
                }
                for t in plan.tasks
            ],
            "workspace_modules": [
                {
                    "id": m.id,
                    "name": m.name,
                    "type": m.type,
                    "description": m.description,
                    "agent_responsibilities": m.agent_responsibilities,
                }
                for m in plan.workspace_definition.modules
            ],
            "model_definitions": [
                m.model_dump(mode="json") for m in plan.workspace_definition.model_definitions
            ],
            "assumptions": [a.model_dump(mode="json") for a in plan.assumptions],
            "open_questions": [q.model_dump(mode="json") for q in plan.open_questions],
            "validation": plan.validation.model_dump(mode="json"),
        }
