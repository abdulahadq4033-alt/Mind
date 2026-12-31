"""Demo workspace initialization and isolated sample project seeding."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.repositories.models import (
    ActivityEvent,
    ContextAttachment,
    ContextVersion,
    Edge,
    Node,
    Project,
    User,
    Workspace,
)
from mind.repositories.projects import ProjectRepository
from mind.repositories.workspaces import WorkspaceRepository

DEMO_WORKSPACE_NAME = "Mind Demo Workspace"


def _sample_mern_state(project_id: uuid.UUID) -> dict[str, Any]:
    return {
        "items": [
            {
                "id": "fe-pages",
                "kind": "node",
                "type": "frontend",
                "name": "React Kanban & Auth UI",
                "description": "Login, registration, Kanban board, search, and task filtering.",
                "x": 80,
                "y": 100,
                "properties": [{"key": "Stack", "value": "React + Tailwind CSS"}],
                "config": [],
            },
            {
                "id": "be-api",
                "kind": "node",
                "type": "api",
                "name": "Express REST API",
                "description": "POST /api/auth/* and CRUD /api/tasks with Zod validation.",
                "x": 360,
                "y": 100,
                "properties": [{"key": "Runtime", "value": "Node.js + Express"}],
                "config": [],
            },
            {
                "id": "auth-core",
                "kind": "node",
                "type": "auth",
                "name": "JWT Authentication",
                "description": "Bcrypt password hashing and HS256 JWT route protection.",
                "x": 360,
                "y": 260,
                "properties": [{"key": "Scheme", "value": "HS256 Bearer JWT"}],
                "config": [],
            },
            {
                "id": "db-schema",
                "kind": "node",
                "type": "database",
                "name": "MongoDB & Mongoose Models",
                "description": "User and Task collections with ownerId isolation.",
                "x": 640,
                "y": 100,
                "properties": [{"key": "Store", "value": "MongoDB"}],
                "config": [],
            },
        ],
        "edges": [
            {"id": "e1", "from": "fe-pages", "to": "be-api", "label": "depends_on", "kind": "dependency"},
            {"id": "e2", "from": "be-api", "to": "auth-core", "label": "secures", "kind": "security"},
            {"id": "e3", "from": "be-api", "to": "db-schema", "label": "depends_on", "kind": "dependency"},
        ],
        "plan": {
            "endpoints": [
                {"method": "POST", "path": "/api/auth/register", "auth": "Public", "purpose": "Register user"},
                {"method": "POST", "path": "/api/auth/login", "auth": "Public", "purpose": "Login & issue JWT"},
                {"method": "GET", "path": "/api/tasks", "auth": "JWT Bearer", "purpose": "List & filter user tasks"},
            ],
            "tables": [
                {"name": "users", "purpose": "Registered user accounts", "columns": ["id", "name", "email", "password_hash"]},
                {"name": "tasks", "purpose": "User-scoped Kanban tasks", "columns": ["id", "user_id", "title", "status", "priority"]},
            ],
            "security": ["JWT bearer authentication", "User-scoped task queries"],
            "infrastructure": [],
            "docs": [],
        },
        "planning": {
            "category": "mern_application",
            "source": "demo_seed",
            "architectureSummary": "Sample MERN Task Manager workspace demonstrating Mind's Context Graph, MCP tools, and typed attachments.",
            "technologies": ["MongoDB", "Express.js", "React", "Node.js", "Tailwind CSS", "JWT"],
        },
        "projectId": str(project_id),
    }


def _sample_erd_state(project_id: uuid.UUID) -> dict[str, Any]:
    return {
        "items": [
            {
                "id": "fe-erd-canvas",
                "kind": "node",
                "type": "frontend",
                "name": "Interactive ERD Canvas",
                "description": "Entity, field, and foreign-key relationship editor.",
                "x": 100,
                "y": 100,
                "properties": [],
                "config": [],
            },
            {
                "id": "db-schema",
                "kind": "node",
                "type": "database",
                "name": "Schema Validator & DDL Export",
                "description": "Validates relational constraints and exports PostgreSQL DDL.",
                "x": 380,
                "y": 100,
                "properties": [],
                "config": [],
            },
        ],
        "edges": [
            {"id": "e1", "from": "fe-erd-canvas", "to": "db-schema", "label": "depends_on", "kind": "dependency"},
        ],
        "planning": {
            "category": "database_application",
            "source": "demo_seed",
            "architectureSummary": "Sample Database Schema Design workspace inspired by drawdb-io/drawdb.",
            "technologies": ["React", "PostgreSQL", "TypeScript"],
        },
        "projectId": str(project_id),
    }


def ensure_demo_workspace_seeded(session: Session, user: User) -> Workspace:
    """Return the demo user's isolated workspace, seeding sample projects once if empty."""
    ws_repo = WorkspaceRepository(session)
    proj_repo = ProjectRepository(session)

    workspaces, _ = ws_repo.list_page(limit=10, owner_id=user.id)
    if workspaces:
        workspace = workspaces[0]
    else:
        workspace = ws_repo.create(name=DEMO_WORKSPACE_NAME, owner_id=user.id)

    existing_projects, _ = proj_repo.list_page(workspace_id=workspace.id, limit=10)
    if existing_projects:
        # Repair any earlier demo seed that stored `fields` or `title`/`source` instead of CanvasNode/CanvasEdge fields.
        repaired = False
        for proj in existing_projects:
            state = dict(proj.workspace_state or {})
            changed_state = False

            plan = state.get("plan")
            if isinstance(plan, dict) and isinstance(plan.get("tables"), list):
                new_tables = []
                changed = False
                for tbl in plan["tables"]:
                    if isinstance(tbl, dict) and "columns" not in tbl and isinstance(tbl.get("fields"), list):
                        new_tables.append({**tbl, "columns": tbl["fields"]})
                        changed = True
                    else:
                        new_tables.append(tbl)
                if changed:
                    state = {**state, "plan": {**plan, "tables": new_tables}}
                    changed_state = True

            items = state.get("items")
            if isinstance(items, list):
                new_items = []
                changed_items = False
                for item in items:
                    if isinstance(item, dict) and "name" not in item and isinstance(item.get("title"), str):
                        new_items.append(
                            {
                                **item,
                                "name": item["title"],
                                "description": item.get("description") or item.get("summary") or "",
                                "properties": item.get("properties") if isinstance(item.get("properties"), list) else [],
                                "config": item.get("config") if isinstance(item.get("config"), list) else [],
                            }
                        )
                        changed_items = True
                    else:
                        new_items.append(item)
                if changed_items:
                    state = {**state, "items": new_items}
                    changed_state = True

            edges = state.get("edges")
            if isinstance(edges, list):
                new_edges = []
                changed_edges = False
                for edge in edges:
                    if isinstance(edge, dict) and "from" not in edge and edge.get("source") and edge.get("target"):
                        new_edges.append(
                            {
                                **edge,
                                "from": edge["source"],
                                "to": edge["target"],
                            }
                        )
                        changed_edges = True
                    else:
                        new_edges.append(edge)
                if changed_edges:
                    state = {**state, "edges": new_edges}
                    changed_edges = True

            if changed_state:
                proj.workspace_state = state
                repaired = True
        if repaired:
            session.flush()
        return workspace

    mern_proj = proj_repo.create(
        workspace_id=workspace.id,
        name="TaskFlow MERN (Sample)",
        description="Sample MERN task management application with JWT auth, Kanban board, and MongoDB persistence.",
        template_id="blank",
        category="mern_application",
    )
    mern_proj.workspace_state = _sample_mern_state(mern_proj.id)
    mern_proj.current_revision = 1

    n_auth = Node(
        project_id=mern_proj.id,
        key="auth-core",
        type="auth_rule",
        title="JWT Authentication",
        data={"description": "Register, login, bcrypt hashing, and JWT bearer verification."},
        status="active",
        provenance="human",
    )
    n_api = Node(
        project_id=mern_proj.id,
        key="be-api",
        type="api_contract",
        title="Express REST API",
        data={"method": "GET/POST/PATCH/DELETE", "path": "/api/tasks"},
        status="active",
        provenance="human",
    )
    n_db = Node(
        project_id=mern_proj.id,
        key="db-schema",
        type="data_entity",
        title="MongoDB & Mongoose Models",
        data={"fields": ["User", "Task(ownerId, title, status, priority)"]},
        status="active",
        provenance="human",
    )
    n_task = Node(
        project_id=mern_proj.id,
        key="task-jwt",
        type="task",
        title="Verify JWT Middleware & User Isolation",
        data={"acceptance_criteria": ["Reject missing/invalid JWT with 401", "Scope tasks to ownerId"]},
        status="todo",
        provenance="human",
    )
    session.add_all([n_auth, n_api, n_db, n_task])
    session.flush()

    session.add_all(
        [
            Edge(
                project_id=mern_proj.id,
                source_id=n_api.id,
                target_id=n_auth.id,
                type="secures",
                provenance="human",
            ),
            Edge(
                project_id=mern_proj.id,
                source_id=n_api.id,
                target_id=n_db.id,
                type="depends_on",
                provenance="human",
            ),
            Edge(
                project_id=mern_proj.id,
                source_id=n_task.id,
                target_id=n_auth.id,
                type="implements",
                provenance="human",
            ),
        ]
    )

    spec_att = ContextAttachment(
        project_id=mern_proj.id,
        node_id=n_auth.id,
        attachment_type="specification",
        title="JWT Token & Password Policy",
        source="demo_seed",
        content="Hash passwords with bcrypt (10 rounds). Issue HS256 JWT with 24h expiry.",
        provenance="human",
        permission_scope="authorized_agent",
    )
    session.add(spec_att)
    session.flush()
    session.add(
        ContextVersion(
            attachment_id=spec_att.id,
            project_id=mern_proj.id,
            node_id=n_auth.id,
            version=1,
            previous_value=None,
            updated_value={"title": spec_att.title, "content": spec_att.content},
            actor="demo_seed",
            reason="Initial demo specification",
        )
    )

    erd_proj = proj_repo.create(
        workspace_id=workspace.id,
        name="SchemaCraft ERD (Sample)",
        description="Sample database schema design tool with interactive entity-relationship modeling.",
        template_id="blank",
        category="database_application",
    )
    erd_proj.workspace_state = _sample_erd_state(erd_proj.id)
    erd_proj.current_revision = 1

    session.add_all(
        [
            ActivityEvent(
                workspace_id=workspace.id,
                project_id=mern_proj.id,
                project_name=mern_proj.name,
                kind="created",
                message="Initialized sample MERN workspace for demonstration.",
            ),
            ActivityEvent(
                workspace_id=workspace.id,
                project_id=erd_proj.id,
                project_name=erd_proj.name,
                kind="created",
                message="Initialized sample Database Schema workspace for demonstration.",
            ),
        ]
    )
    session.flush()
    return workspace
