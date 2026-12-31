"""AI Engineering Harness Orchestrator coordinating context, tools, approvals, and state."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.domain.errors import InvalidStateError, NotFoundError
from mind.harness.tool_registry import EngineeringToolRegistry
from mind.intelligence.retrieval import SemanticRetrievalService
from mind.repositories.models import AuditEvent, HarnessRun, Project
from mind.repositories.projects import ProjectRepository
from mind.services.graph import GraphReadService
from mind.services.graph_analysis import GraphAnalysisService
from mind.services.infrastructure import InfrastructureService


class EngineeringHarnessService:
    """Centralized orchestration engine under Mind's existing Project Workspace."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._tools = EngineeringToolRegistry()

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def start_run(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        objective: str,
        workspace_section: str = "architecture",
    ) -> HarnessRun:
        """Execute read-only context retrieval & planning; pause for approval on sensitive mutations."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        cleaned = objective.strip()
        lower = cleaned.lower()

        run = HarnessRun(
            project_id=project.id,
            objective=cleaned,
            workspace_section=workspace_section,
            status="running",
        )
        self._session.add(run)
        self._session.flush()

        context_refs: list[dict[str, Any]] = []
        tool_calls: list[dict[str, Any]] = []

        # 1. Scoped Project Context Retrieval (read-only)
        pcg = GraphReadService(self._session).get_project_context(
            workspace_id=workspace_id, project_id=project.id, depth=1, max_nodes=30
        )
        context_refs.append({"source": "project_context_graph", "node_count": len(pcg["nodes"])})
        tool_calls.append(
            {
                "tool": "get_project_context",
                "permission_tier": "read_only",
                "status": "completed",
                "summary": f"Retrieved {len(pcg['nodes'])} nodes and {len(pcg['edges'])} edges.",
            }
        )

        # 2. Structural Graph Analysis (read-only)
        graph_summary = GraphAnalysisService(self._session).get_summary(
            workspace_id=workspace_id, project_id=project.id
        )
        tool_calls.append(
            {
                "tool": "analyze_architecture_graph",
                "permission_tier": "read_only",
                "status": "completed",
                "summary": f"Analyzed {graph_summary.node_count} nodes; {len(graph_summary.cycles)} cycles.",
            }
        )

        # 3. Semantic Code Search (read-only, if indexed)
        code_hits = SemanticRetrievalService(self._session).search(
            workspace_id=workspace_id,
            project_id=project.id,
            query=cleaned[:300],
            top_k=5,
            use_reranker=False,
        )
        if code_hits["results"]:
            context_refs.append(
                {
                    "source": "semantic_code_retrieval",
                    "files": [r["file_path"] for r in code_hits["results"][:5]],
                }
            )
            tool_calls.append(
                {
                    "tool": "semantic_code_search",
                    "permission_tier": "read_only",
                    "status": "completed",
                    "summary": f"Found {len(code_hits['results'])} relevant code chunks.",
                }
            )

        # 4. Task Decomposition
        task_plan = [
            {"step": 1, "title": "Retrieve scoped project & graph context", "status": "completed"},
            {"step": 2, "title": "Analyze dependencies & impact", "status": "completed"},
        ]

        # 5. Detect sensitive infrastructure/architecture mutation requiring human approval
        wants_infra_mutation = any(
            kw in lower for kw in ("redis", "load balancer", "docker", "cache", "nginx")
        ) and any(kw in lower for kw in ("add", "introduce", "enable", "configure", "update"))

        if wants_infra_mutation:
            bp = InfrastructureService(self._session).get_blueprint(
                workspace_id=workspace_id, project_id=project.id
            )
            context_refs.append(
                {"source": "infrastructure_blueprint", "resource_count": len(bp["resources"])}
            )
            task_plan.append(
                {
                    "step": 3,
                    "title": "Apply infrastructure blueprint modification",
                    "status": "waiting_for_approval",
                }
            )
            run.status = "waiting_for_approval"
            run.pending_approval = {
                "tool": "modify_infrastructure_blueprint",
                "permission_tier": "sensitive",
                "instruction": cleaned,
                "reason": "Infrastructure modifications are sensitive and require human approval.",
            }
            run.summary = (
                f"Context retrieved ({len(pcg['nodes'])} PCG nodes, {len(bp['resources'])} infra resources). "
                "Awaiting approval to modify the infrastructure blueprint."
            )
        else:
            task_plan.append(
                {"step": 3, "title": "Synthesize verified engineering assessment", "status": "completed"}
            )
            run.status = "completed"
            run.verification_results = {
                "graph_cycles": len(graph_summary.cycles),
                "pcg_nodes": len(pcg["nodes"]),
                "code_hits": len(code_hits["results"]),
            }
            run.summary = (
                f"Harness completed read-only analysis across {len(pcg['nodes'])} PCG nodes, "
                f"{len(graph_summary.cycles)} detected cycles, and {len(code_hits['results'])} indexed code hits."
            )

        run.context_refs = context_refs
        run.task_plan = task_plan
        run.tool_calls = tool_calls
        self._session.commit()
        self._session.refresh(run)
        return run

    def approve_run(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        run_id: uuid.UUID,
        actor_id: uuid.UUID | None = None,
    ) -> HarnessRun:
        """Approve and execute a pending sensitive operation on a HarnessRun."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        run = self._session.scalar(
            select(HarnessRun).where(HarnessRun.id == run_id, HarnessRun.project_id == project_id)
        )
        if run is None:
            raise NotFoundError("Harness run not found.", details={"run_id": str(run_id)})
        if run.status != "waiting_for_approval" or not run.pending_approval:
            raise InvalidStateError("Harness run is not waiting for approval.")

        pending = dict(run.pending_approval)
        tool_name = str(pending.get("tool") or "")
        calls = list(run.tool_calls)
        plan = list(run.task_plan)

        if tool_name == "modify_infrastructure_blueprint":
            res = InfrastructureService(self._session).apply_nl_modification(
                workspace_id=workspace_id,
                project_id=project_id,
                instruction=str(pending.get("instruction") or run.objective),
            )
            calls.append(
                {
                    "tool": tool_name,
                    "permission_tier": "sensitive",
                    "status": "completed",
                    "summary": res["summary"],
                }
            )
            run.verification_results = {
                "modified": res["modified"],
                "infra_resources": len(res["blueprint"]["resources"]),
            }
            run.summary = f"Approved and executed: {res['summary']}"
        else:
            raise InvalidStateError(f"Unsupported pending approval tool: {tool_name}")

        for step in plan:
            if step.get("status") == "waiting_for_approval":
                step["status"] = "completed"

        run.tool_calls = calls
        run.task_plan = plan
        run.pending_approval = None
        run.status = "completed"
        self._session.add(
            AuditEvent(
                project_id=project_id,
                actor_id=actor_id,
                action=f"harness.approve.{tool_name}",
                details={"run_id": str(run.id)},
            )
        )
        self._session.commit()
        self._session.refresh(run)
        return run

    def cancel_run(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, run_id: uuid.UUID
    ) -> HarnessRun:
        """Cancel an active or waiting HarnessRun."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        run = self._session.scalar(
            select(HarnessRun).where(HarnessRun.id == run_id, HarnessRun.project_id == project_id)
        )
        if run is None:
            raise NotFoundError("Harness run not found.", details={"run_id": str(run_id)})
        if run.status in {"completed", "cancelled"}:
            return run
        run.status = "cancelled"
        run.pending_approval = None
        self._session.commit()
        self._session.refresh(run)
        return run

    def list_runs(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> list[HarnessRun]:
        """List recent HarnessRuns for a project."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        return list(
            self._session.scalars(
                select(HarnessRun)
                .where(HarnessRun.project_id == project_id)
                .order_by(HarnessRun.created_at.desc())
                .limit(25)
            )
        )
