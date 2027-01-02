"""Synchronize frontend workspace_state JSONB into canonical relational tables."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from mind.domain.graph import EdgeType, NodeType
from mind.domain.project_plan import (
    ApiEndpoint,
    ApiPlan,
    ArchitecturePlan,
    DatabaseColumn,
    DatabaseEntity,
    DatabasePlan,
    FunctionalRequirement,
    PlanEdge,
    PlanNode,
    PlanOverview,
    ProjectPlan,
    TechStackPlan,
    TechnologyRecommendation,
    WorkspaceDefinition,
    WorkspaceModuleDefinition,
)
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import (
    Edge,
    IntegrationProposalRecord,
    Node,
    Project,
    ProjectPlanVersion,
    RepositoryImport,
)
from mind.repositories.nodes import NodeRepository

_FRONTEND_NODE_TYPE_MAP: dict[str, str] = {
    "frontend": NodeType.UI_VIEW.value,
    "ui": NodeType.UI_VIEW.value,
    "ui_view": NodeType.UI_VIEW.value,
    "api": NodeType.API_CONTRACT.value,
    "api_contract": NodeType.API_CONTRACT.value,
    "database": NodeType.DATA_ENTITY.value,
    "data_entity": NodeType.DATA_ENTITY.value,
    "auth": NodeType.AUTH_RULE.value,
    "auth_rule": NodeType.AUTH_RULE.value,
    "security": NodeType.SECURITY_CONTROL.value,
    "security_control": NodeType.SECURITY_CONTROL.value,
    "infra": NodeType.INFRASTRUCTURE.value,
    "infrastructure": NodeType.INFRASTRUCTURE.value,
    "task": NodeType.TASK.value,
    "decision": NodeType.DECISION.value,
    "requirement": NodeType.REQUIREMENT.value,
}

_VALID_EDGE_TYPES = {e.value for e in EdgeType}
_VALID_HTTP_METHODS = {"GET", "POST", "PATCH", "DELETE", "PUT"}


def _map_node_type(raw_type: Any) -> str:
    key = str(raw_type or "backend").strip().lower()
    return _FRONTEND_NODE_TYPE_MAP.get(key, NodeType.COMPONENT.value)


def _map_edge_type(raw_label: Any) -> str:
    normalized = str(raw_label or "depends_on").strip().lower().replace(" ", "_")
    if normalized in _VALID_EDGE_TYPES:
        return normalized
    return EdgeType.DEPENDS_ON.value


def _synthesize_plan_from_state(project: Project, state: dict[str, Any]) -> ProjectPlan | None:
    """Build a valid ProjectPlan from frontend workspace_state when no plan version exists."""
    planning = state.get("planning")
    plan_section = state.get("plan")
    if not isinstance(planning, dict) and not isinstance(plan_section, dict):
        return None

    planning_dict = planning if isinstance(planning, dict) else {}
    embedded_plan = planning_dict.get("plan")
    if isinstance(embedded_plan, dict):
        try:
            return ProjectPlan.model_validate(embedded_plan)
        except Exception:
            pass

    plan_dict = plan_section if isinstance(plan_section, dict) else {}
    understanding = planning_dict.get("understanding")
    understanding_dict = understanding if isinstance(understanding, dict) else {}

    objective = (
        str(understanding_dict.get("summary") or "").strip()
        or str(planning_dict.get("architectureSummary") or "").strip()
        or project.description
        or f"Project plan for {project.name}"
    )

    techs: list[TechnologyRecommendation] = []
    raw_techs = planning_dict.get("technologies")
    if isinstance(raw_techs, list):
        for idx, entry in enumerate(raw_techs, start=1):
            if isinstance(entry, str) and entry.strip():
                techs.append(
                    TechnologyRecommendation(
                        id=f"tech-{idx}",
                        category="stack",
                        name=entry.strip(),
                        role="Selected technology",
                        purpose="Configured in project planning state.",
                        why="Configured in project planning state.",
                        status="accepted",
                    )
                )
            elif isinstance(entry, dict) and entry.get("name"):
                reason = str(
                    entry.get("why") or entry.get("reason") or "Configured in project."
                )
                techs.append(
                    TechnologyRecommendation(
                        id=str(entry.get("id") or f"tech-{idx}"),
                        category=str(entry.get("category") or "stack"),
                        name=str(entry["name"]),
                        role=str(entry.get("role") or "Selected technology"),
                        purpose=str(entry.get("purpose") or reason),
                        why=reason,
                        status="accepted",
                    )
                )

    endpoints: list[ApiEndpoint] = []
    for ep in plan_dict.get("endpoints") or []:
        if isinstance(ep, dict) and ep.get("path"):
            method = str(ep.get("method") or "GET").upper()
            if method not in _VALID_HTTP_METHODS:
                method = "GET"
            endpoints.append(
                ApiEndpoint(
                    method=method,  # type: ignore[arg-type]
                    path=str(ep["path"]),
                    purpose=str(ep.get("purpose") or ep.get("summary") or "API endpoint"),
                    auth="Required" if ep.get("auth", True) else "Optional",
                )
            )

    entities: list[DatabaseEntity] = []
    for tbl in plan_dict.get("tables") or []:
        if isinstance(tbl, dict) and tbl.get("name"):
            raw_fields = tbl.get("fields") or tbl.get("columns") or []
            columns: list[DatabaseColumn] = []
            for f in raw_fields:
                if isinstance(f, dict) and f.get("name"):
                    columns.append(
                        DatabaseColumn(
                            name=str(f["name"]),
                            type=str(f.get("type") or "text"),
                        )
                    )
                elif isinstance(f, str) and f.strip():
                    columns.append(DatabaseColumn(name=f.strip(), type="text"))
            entities.append(
                DatabaseEntity(
                    name=str(tbl["name"]),
                    purpose=str(tbl.get("purpose") or tbl.get("description") or ""),
                    columns=columns,
                )
            )

    arch_nodes: list[PlanNode] = []
    for item in state.get("items") or []:
        if isinstance(item, dict) and item.get("id"):
            arch_nodes.append(
                PlanNode(
                    key=str(item["id"])[:120],
                    node_type=_map_node_type(item.get("type")),
                    category=str(item.get("type") or "backend"),
                    title=str(item.get("name") or item.get("title") or item["id"])[:200],
                    description=str(item.get("description") or ""),
                )
            )

    arch_edges: list[PlanEdge] = []
    for edge in state.get("edges") or []:
        if isinstance(edge, dict) and edge.get("from") and edge.get("to"):
            arch_edges.append(
                PlanEdge(
                    source=str(edge["from"])[:120],
                    target=str(edge["to"])[:120],
                    type=_map_edge_type(edge.get("label")),
                )
            )

    modules: list[WorkspaceModuleDefinition] = []
    for ws in state.get("workspaces") or []:
        if isinstance(ws, dict) and ws.get("id"):
            modules.append(
                WorkspaceModuleDefinition(
                    id=str(ws["id"]),
                    name=str(ws.get("title") or ws.get("name") or ws["id"]),
                    type=str(ws.get("type") or "custom"),
                    description=str(ws.get("description") or ""),
                )
            )

    reqs: list[FunctionalRequirement] = []
    raw_goals = understanding_dict.get("goals") or []
    if isinstance(raw_goals, list):
        for idx, goal in enumerate(raw_goals, start=1):
            if isinstance(goal, str) and goal.strip():
                reqs.append(
                    FunctionalRequirement(
                        id=f"REQ-{idx}",
                        title=goal.strip()[:200],
                        description=goal.strip(),
                        priority="P1",
                        source="confirmed",
                    )
                )

    category = project.category or str(planning_dict.get("category") or "fullstack_application")
    return ProjectPlan(
        id=str(project.id),
        name=project.name,
        description=project.description or objective[:400],
        category=category,
        application_type=str(planning_dict.get("category") or "web_application"),
        overview=PlanOverview(
            objective=objective[:400],
            problem=project.description or objective[:400],
            expected_outcome=f"Working {project.name} implementation.",
        ),
        functional_requirements=reqs,
        tech_stack=TechStackPlan(recommendations=techs),
        architecture=ArchitecturePlan(
            summary=str(planning_dict.get("architectureSummary") or objective),
            nodes=arch_nodes,
            edges=arch_edges,
        ),
        database=DatabasePlan(entities=entities),
        api=ApiPlan(endpoints=endpoints),
        workspace_definition=WorkspaceDefinition(
            name=project.name,
            category=category,
            description=project.description or objective[:400],
            modules=modules,
        ),
    )


class WorkspaceStateSyncService:
    """Projects frontend workspace_state into canonical relational tables."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)

    def sync_project(self, project: Project) -> dict[str, int]:
        """Synchronize nodes, edges, plan versions, and GitHub integrations from workspace_state."""
        state = dict(project.workspace_state or {})
        if not state:
            return {"nodes": 0, "edges": 0, "plans": 0, "integrations": 0}

        node_by_key = {n.key: n for n in self._nodes.list_all(project_id=project.id)}
        nodes_synced = 0
        edges_synced = 0

        for item in state.get("items") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            key = str(item["id"])[:120]
            node_type = _map_node_type(item.get("type"))
            title = str(item.get("name") or item.get("title") or key)[:300]
            provenance = "imported" if item.get("provenance") == "imported" else "human"
            data = {
                "description": str(item.get("description") or ""),
                "frontend_type": str(item.get("type") or "backend"),
                "properties": item.get("properties") if isinstance(item.get("properties"), list) else [],
                "config": item.get("config") if isinstance(item.get("config"), list) else [],
            }
            existing = node_by_key.get(key)
            if existing is None:
                node = Node(
                    project_id=project.id,
                    key=key,
                    type=node_type,
                    title=title,
                    data=data,
                    status="active",
                    provenance=provenance,
                )
                self._nodes.add(node)
                node_by_key[key] = node
                nodes_synced += 1
            else:
                if (
                    existing.type != node_type
                    or existing.title != title
                    or existing.data != data
                    or existing.status != "active"
                ):
                    existing.type = node_type
                    existing.title = title
                    existing.data = data
                    existing.status = "active"
                    nodes_synced += 1

        for edge in state.get("edges") or []:
            if not isinstance(edge, dict):
                continue
            src_key = str(edge.get("from") or edge.get("source") or "")[:120]
            tgt_key = str(edge.get("to") or edge.get("target") or "")[:120]
            if not src_key or not tgt_key or src_key == tgt_key:
                continue
            src_node = node_by_key.get(src_key)
            tgt_node = node_by_key.get(tgt_key)
            if src_node is None or tgt_node is None or src_node.id == tgt_node.id:
                continue
            edge_type = _map_edge_type(edge.get("label"))
            existing_edge = self._edges.get_by_endpoints(
                project_id=project.id,
                source_id=src_node.id,
                target_id=tgt_node.id,
                edge_type=edge_type,
            )
            if existing_edge is None:
                self._edges.add(
                    Edge(
                        project_id=project.id,
                        source_id=src_node.id,
                        target_id=tgt_node.id,
                        type=edge_type,
                        provenance="human",
                    )
                )
                edges_synced += 1

        if (nodes_synced > 0 or edges_synced > 0 or node_by_key) and project.current_revision == 0:
            project.current_revision = 1

        plans_synced = self._sync_plan_version(project, state)
        integrations_synced = self._sync_opensource_integrations(project, state)
        self._session.flush()
        return {
            "nodes": nodes_synced,
            "edges": edges_synced,
            "plans": plans_synced,
            "integrations": integrations_synced,
        }

    def _sync_plan_version(self, project: Project, state: dict[str, Any]) -> int:
        existing_count = self._session.scalar(
            select(func.count(ProjectPlanVersion.id)).where(
                ProjectPlanVersion.project_id == project.id
            )
        )
        if int(existing_count or 0) > 0:
            return 0
        plan = _synthesize_plan_from_state(project, state)
        if plan is None:
            return 0
        row = ProjectPlanVersion(
            id=uuid.uuid4(),
            project_id=project.id,
            version=1,
            source_description=project.description or project.name,
            change_summary="Synchronized from workspace state.",
            parent_version=None,
            plan_payload=plan.model_dump(mode="json"),
            workspace_definition=plan.workspace_definition.model_dump(mode="json"),
        )
        self._session.add(row)
        return 1

    def _sync_opensource_integrations(self, project: Project, state: dict[str, Any]) -> int:
        raw_list = state.get("openSourceIntegrations")
        if not isinstance(raw_list, list) or not raw_list:
            return 0

        existing_imports = {
            (r.owner, r.repo, r.commit_sha): r
            for r in self._session.scalars(
                select(RepositoryImport).where(RepositoryImport.project_id == project.id)
            )
        }
        existing_proposals = {
            p.source_ref: p
            for p in self._session.scalars(
                select(IntegrationProposalRecord).where(
                    IntegrationProposalRecord.project_id == project.id,
                    IntegrationProposalRecord.kind == "opensource",
                )
            )
        }

        synced = 0
        for entry in raw_list:
            if not isinstance(entry, dict):
                continue
            repo_info = entry.get("repository")
            if not isinstance(repo_info, dict):
                continue
            owner = str(repo_info.get("owner") or "").strip()
            repo = str(repo_info.get("repo") or "").strip()
            commit_sha = str(repo_info.get("commitSha") or repo_info.get("commit_sha") or "").strip()
            if not owner or not repo or not commit_sha:
                continue

            license_info = entry.get("license") if isinstance(entry.get("license"), dict) else {}
            license_spdx = license_info.get("spdx") if isinstance(license_info, dict) else None

            if (owner, repo, commit_sha) not in existing_imports:
                imp = RepositoryImport(
                    project_id=project.id,
                    owner=owner,
                    repo=repo,
                    commit_sha=commit_sha,
                    license_spdx=str(license_spdx) if license_spdx else None,
                    analysis_payload={
                        "repository": repo_info,
                        "license": license_info,
                        "selected": entry.get("selected") or [],
                        "requirements": entry.get("requirements") or {},
                    },
                )
                self._session.add(imp)
                existing_imports[(owner, repo, commit_sha)] = imp

            source_ref = f"{owner}/{repo}@{commit_sha[:7]}"
            if source_ref not in existing_proposals:
                prop = IntegrationProposalRecord(
                    project_id=project.id,
                    kind="opensource",
                    source_ref=source_ref,
                    status="approved",
                    proposal_payload=entry,
                    decided_at=datetime.now(UTC),
                )
                self._session.add(prop)
                existing_proposals[source_ref] = prop
                synced += 1
        return synced
