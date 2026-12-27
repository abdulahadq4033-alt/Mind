"""Reusable selection-aware AI action service (shared by API, UI, and MCP)."""

from __future__ import annotations

import copy
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.orm import Session

from mind.domain.errors import InvalidStateError, NotFoundError, ValidationFailedError
from mind.repositories.models import AuditEvent, ChangeProposal, Project
from mind.repositories.projects import ProjectRepository
from mind.repositories.proposals import ProposalRepository

SUPPORTED_OPERATIONS = frozenset(
    {
        "add_column",
        "modify_column",
        "add_index",
        "update_table",
        "add_endpoint",
        "update_endpoint",
        "add_component",
        "update_component",
        "add_dependency",
        "remove_dependency",
        "coordinated_update",
    }
)

_DESTRUCTIVE_OR_SECURITY_OPS = frozenset({"modify_column", "remove_dependency", "update_endpoint"})


class ActionService:
    """Resolves selected workspace entities, validates/persists proposals, and executes them."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._proposals = ProposalRepository(session)

    def resolve_selections(
        self,
        *,
        project: Project,
        selections: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        """Resolve selection IDs against persisted Project workspace_state."""
        state = project.workspace_state if isinstance(project.workspace_state, dict) else {}
        raw_schema = state.get("schema")
        schema: dict[str, Any] = raw_schema if isinstance(raw_schema, dict) else {}
        raw_tables = schema.get("tables")
        tables: list[Any] = raw_tables if isinstance(raw_tables, list) else []
        raw_plan = state.get("plan")
        plan: dict[str, Any] = raw_plan if isinstance(raw_plan, dict) else {}
        raw_endpoints = plan.get("endpoints")
        endpoints: list[Any] = raw_endpoints if isinstance(raw_endpoints, list) else []
        raw_items = state.get("items")
        items: list[Any] = raw_items if isinstance(raw_items, list) else []
        raw_edges = state.get("edges")
        edges: list[Any] = raw_edges if isinstance(raw_edges, list) else []

        resolved: list[dict[str, Any]] = []
        for sel in selections:
            sel_id = str(sel.get("id", "")).strip()
            sel_kind = str(sel.get("kind", "")).strip()
            sel_name = str(sel.get("name", sel_id)).strip()

            persisted: dict[str, Any] | None = None
            if sel_kind in {"database_table", "table"}:
                persisted = next(
                    (
                        t
                        for t in tables
                        if isinstance(t, dict)
                        and (str(t.get("id", "")) == sel_id or str(t.get("name", "")) == sel_name)
                    ),
                    None,
                )
            elif sel_kind in {"api_endpoint", "endpoint", "api"}:
                persisted = next(
                    (
                        ep
                        for ep in endpoints
                        if isinstance(ep, dict)
                        and (
                            str(ep.get("id", "")) == sel_id
                            or str(ep.get("path", "")) == sel_name
                            or f"{ep.get('method', '')} {ep.get('path', '')}".strip() == sel_name
                        )
                    ),
                    None,
                )
            elif sel_kind in {"architecture_item", "pcg_node", "service", "frontend", "backend"}:
                persisted = next(
                    (
                        it
                        for it in items
                        if isinstance(it, dict)
                        and (str(it.get("id", "")) == sel_id or str(it.get("name", "")) == sel_name)
                    ),
                    None,
                )

            resolved.append(
                {
                    "id": sel_id,
                    "kind": sel_kind,
                    "module": sel.get("module", "architecture"),
                    "name": sel_name,
                    "persisted_entity": persisted,
                    "connected_edges": [
                        e
                        for e in edges
                        if isinstance(e, dict)
                        and (str(e.get("from", "")) == sel_id or str(e.get("to", "")) == sel_id)
                    ][:15],
                    "client_metadata": sel.get("metadata") or {},
                }
            )
        return resolved

    def create_action_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        actor_id: uuid.UUID | None,
        proposal_data: dict[str, Any],
    ) -> dict[str, Any]:
        """Validate and persist a pending action proposal in change_proposals."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        operation = str(proposal_data.get("operation", "")).strip()
        if operation not in SUPPORTED_OPERATIONS:
            raise ValidationFailedError(f"Unsupported action operation: '{operation}'.")

        target_id = str(proposal_data.get("target_id", "")).strip()
        target_name = str(proposal_data.get("target_name", "")).strip() or "Project"
        target_kind = str(proposal_data.get("target_kind", "project")).strip()
        summary = str(proposal_data.get("summary", "")).strip()
        if not summary:
            raise ValidationFailedError("Action proposal summary must not be blank.")

        patch = proposal_data.get("patch")
        if not isinstance(patch, dict):
            raise ValidationFailedError("Action proposal patch must be a JSON object.")

        reversible = bool(proposal_data.get("reversible", True))
        requires_explicit = bool(
            proposal_data.get("requires_explicit_approval", True)
            or operation in _DESTRUCTIVE_OR_SECURITY_OPS
        )

        normalized_payload: dict[str, Any] = {
            "operation": operation,
            "target_id": target_id,
            "target_name": target_name,
            "target_kind": target_kind,
            "summary": summary,
            "current_state": proposal_data.get("current_state") or {},
            "proposed_state": proposal_data.get("proposed_state") or {},
            "affected_fields": proposal_data.get("affected_fields") or [],
            "affected_dependencies": proposal_data.get("affected_dependencies") or [],
            "conflicts": proposal_data.get("conflicts") or [],
            "reversible": reversible,
            "requires_explicit_approval": requires_explicit,
            "patch": patch,
        }

        record = ChangeProposal(
            project_id=project.id,
            base_revision=project.current_revision,
            operations=[{"op": "workspace_action", "payload": normalized_payload}],
            rationale=summary,
            status="pending",
            actor="model",
            idempotency_key=f"action-{uuid.uuid4()}",
        )
        self._session.add(record)
        self._session.flush()

        self._session.add(
            AuditEvent(
                project_id=project.id,
                actor_id=actor_id,
                action=f"action_proposed:{operation}",
                details={"proposal_id": str(record.id), "target_name": target_name},
            )
        )
        self._session.commit()
        self._session.refresh(record)

        return {"id": str(record.id), "status": record.status, **normalized_payload}

    def approve_action_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        actor_id: uuid.UUID | None,
    ) -> tuple[Project, dict[str, Any]]:
        """Execute an approved workspace action proposal atomically and persist to PostgreSQL."""
        project = self._projects.get_by_id_for_update(
            workspace_id=workspace_id, project_id=project_id
        )
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        proposal = self._proposals.get_by_id(project_id=project.id, proposal_id=proposal_id)
        if proposal is None:
            raise NotFoundError(
                "Action proposal not found.", details={"proposal_id": str(proposal_id)}
            )
        if proposal.status != "pending":
            raise InvalidStateError(f"Cannot approve proposal in status '{proposal.status}'.")

        if not proposal.operations or proposal.operations[0].get("op") != "workspace_action":
            raise ValidationFailedError("Proposal is not a workspace action proposal.")

        action = proposal.operations[0].get("payload", {})
        if not isinstance(action, dict):
            raise ValidationFailedError("Malformed workspace action payload.")

        next_state = self._apply_action_to_state(
            state=copy.deepcopy(
                project.workspace_state if isinstance(project.workspace_state, dict) else {}
            ),
            action=action,
        )

        project.workspace_state = next_state
        project.updated_at = datetime.now(UTC)
        proposal.status = "approved"

        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project.id,
            project_name=project.name,
            kind="architecture",
            message=f"Applied AI action: {action.get('summary', proposal.rationale)}",
        )
        self._session.add(
            AuditEvent(
                project_id=project.id,
                actor_id=actor_id,
                action=f"action_approved:{action.get('operation', 'unknown')}",
                details={"proposal_id": str(proposal.id), "target": action.get("target_name")},
            )
        )
        self._session.commit()
        self._session.refresh(project)
        return project, {"proposal_id": str(proposal.id), "status": "approved", **action}

    def reject_action_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        actor_id: uuid.UUID | None,
    ) -> dict[str, Any]:
        """Reject an action proposal without modifying project state."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        proposal = self._proposals.get_by_id(project_id=project.id, proposal_id=proposal_id)
        if proposal is None:
            raise NotFoundError(
                "Action proposal not found.", details={"proposal_id": str(proposal_id)}
            )
        if proposal.status != "pending":
            raise InvalidStateError(f"Cannot reject proposal in status '{proposal.status}'.")

        proposal.status = "rejected"
        self._session.add(
            AuditEvent(
                project_id=project.id,
                actor_id=actor_id,
                action="action_rejected",
                details={"proposal_id": str(proposal.id)},
            )
        )
        self._session.commit()
        return {"proposal_id": str(proposal.id), "status": "rejected"}

    def _apply_action_to_state(
        self, *, state: dict[str, Any], action: dict[str, Any]
    ) -> dict[str, Any]:
        op = str(action.get("operation", ""))
        target_id = str(action.get("target_id", ""))
        target_name = str(action.get("target_name", ""))
        raw_patch = action.get("patch")
        patch: dict[str, Any] = raw_patch if isinstance(raw_patch, dict) else {}

        if op in {"add_column", "modify_column", "add_index", "update_table"}:
            schema = state.setdefault("schema", {"tables": [], "relationships": []})
            tables = schema.setdefault("tables", [])
            table = next(
                (
                    t
                    for t in tables
                    if isinstance(t, dict)
                    and (str(t.get("id", "")) == target_id or str(t.get("name", "")) == target_name)
                ),
                None,
            )
            if table is None:
                raise NotFoundError(f"Target database table '{target_name}' not found.")

            cols = table.setdefault("columns", [])
            if op == "add_column":
                col_name = str(
                    patch.get("name") or patch.get("column_name") or patch.get("column") or ""
                ).strip()
                if not col_name:
                    raise ValidationFailedError("Column name is required for add_column.")
                if any(isinstance(c, dict) and c.get("name") == col_name for c in cols):
                    raise ValidationFailedError(f"Column '{col_name}' already exists.")
                cols.append(
                    {
                        "id": str(uuid.uuid4()),
                        "name": col_name,
                        "type": str(patch.get("type") or patch.get("column_type") or "text"),
                        "nullable": bool(patch.get("nullable", True)),
                        "primaryKey": bool(patch.get("primaryKey", False)),
                        "unique": bool(patch.get("unique", False)),
                    }
                )
            elif op == "modify_column":
                col_name = str(
                    patch.get("name") or patch.get("column_name") or patch.get("column") or ""
                ).strip()
                col = next(
                    (c for c in cols if isinstance(c, dict) and c.get("name") == col_name),
                    None,
                )
                if col is None:
                    raise NotFoundError(f"Column '{col_name}' not found in '{target_name}'.")
                if "type" in patch:
                    col["type"] = str(patch["type"])
                if "nullable" in patch:
                    col["nullable"] = bool(patch["nullable"])
                if "unique" in patch:
                    col["unique"] = bool(patch["unique"])
            elif op == "add_index":
                indexes = table.setdefault("indexes", [])
                indexes.append(
                    {
                        "name": str(patch.get("name", f"idx_{target_name}")),
                        "columns": list(patch.get("columns", [])),
                        "unique": bool(patch.get("unique", False)),
                    }
                )
            elif op == "update_table":
                if "description" in patch:
                    table["description"] = str(patch["description"])

        elif op in {"add_endpoint", "update_endpoint"}:
            plan = state.setdefault(
                "plan",
                {"endpoints": [], "tables": [], "security": [], "infrastructure": [], "docs": []},
            )
            endpoints = plan.setdefault("endpoints", [])
            if op == "add_endpoint":
                path = str(patch.get("path", "")).strip()
                if not path.startswith("/"):
                    raise ValidationFailedError("Endpoint path must start with '/'.")
                endpoints.append(
                    {
                        "id": str(uuid.uuid4()),
                        "method": str(patch.get("method", "GET")).upper(),
                        "path": path,
                        "summary": str(patch.get("summary", "")),
                        "auth": bool(patch.get("auth", True)),
                    }
                )
            else:
                ep = next(
                    (
                        e
                        for e in endpoints
                        if isinstance(e, dict)
                        and (
                            str(e.get("id", "")) == target_id
                            or str(e.get("path", "")) == target_name
                            or f"{e.get('method', '')} {e.get('path', '')}".strip() == target_name
                        )
                    ),
                    None,
                )
                if ep is None:
                    raise NotFoundError(f"Target endpoint '{target_name}' not found.")
                for key in ("method", "path", "summary", "auth", "requestSchema", "responseSchema"):
                    if key in patch:
                        ep[key] = patch[key]

        elif op in {"add_component", "update_component", "add_dependency", "remove_dependency"}:
            items = state.setdefault("items", [])
            edges = state.setdefault("edges", [])
            if op == "add_component":
                name = str(patch.get("name", "")).strip()
                if not name:
                    raise ValidationFailedError("Component name is required.")
                items.append(
                    {
                        "id": str(uuid.uuid4()),
                        "kind": "node",
                        "type": str(patch.get("type", "backend")),
                        "name": name,
                        "description": str(patch.get("description", "")),
                        "x": int(patch.get("x", 240)),
                        "y": int(patch.get("y", 180)),
                        "properties": [],
                        "config": [],
                    }
                )
            elif op == "update_component":
                comp = next(
                    (
                        it
                        for it in items
                        if isinstance(it, dict)
                        and (
                            str(it.get("id", "")) == target_id
                            or str(it.get("name", "")) == target_name
                        )
                    ),
                    None,
                )
                if comp is None:
                    raise NotFoundError(f"Target component '{target_name}' not found.")
                if "name" in patch and str(patch["name"]).strip():
                    comp["name"] = str(patch["name"]).strip()
                if "description" in patch:
                    comp["description"] = str(patch["description"])
            elif op == "add_dependency":
                src = str(patch.get("source_id", target_id)).strip()
                dst = str(patch.get("target_id", "")).strip()
                if not src or not dst or src == dst:
                    raise ValidationFailedError("Valid distinct source_id and target_id required.")
                edges.append(
                    {
                        "id": str(uuid.uuid4()),
                        "from": src,
                        "to": dst,
                        "label": str(patch.get("label", "depends_on")),
                    }
                )
            elif op == "remove_dependency":
                src = str(patch.get("source_id", target_id)).strip()
                dst = str(patch.get("target_id", "")).strip()
                state["edges"] = [
                    e
                    for e in edges
                    if not (
                        isinstance(e, dict)
                        and str(e.get("from", "")) == src
                        and str(e.get("to", "")) == dst
                    )
                ]

        elif op == "coordinated_update":
            sub_actions = patch.get("actions")
            if not isinstance(sub_actions, list) or not sub_actions:
                raise ValidationFailedError("coordinated_update requires non-empty patch.actions.")
            for sub in sub_actions:
                if isinstance(sub, dict):
                    state = self._apply_action_to_state(state=state, action=sub)

        return state
