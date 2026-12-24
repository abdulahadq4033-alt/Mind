"""PostgreSQL integration tests for PlanningHarnessService, resume, and proposal flow."""

from __future__ import annotations

import json
import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.config import Settings, get_settings
from mind.domain.errors import ProviderError
from mind.inference.port import ProviderResponse, ProviderTarget
from mind.inference.routing import StaticRouter
from mind.planning.capabilities import CapabilityName
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.nodes import NodeRepository
from mind.services.planning_harness import PlanningHarnessService
from mind.services.projects import ProjectService
from mind.services.proposals import ProposalService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to head (including 0002) and yield session factory."""
    settings = get_settings()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))

    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings.test_database_url
    try:
        command.upgrade(alembic_cfg, "head")
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous

    engine = create_db_engine(settings.test_database_url)
    factory = create_session_factory(engine)
    yield factory
    engine.dispose()


class _CapabilityMockProvider:
    def __init__(self, *, fail_on: str | None = None) -> None:
        self.fail_on = fail_on
        self.seen_capabilities: list[str] = []

    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        data = json.loads(user_prompt)
        cap = str(data["capability"])
        self.seen_capabilities.append(cap)
        if self.fail_on == cap:
            raise ProviderError("Simulated provider timeout")

        ops_by_cap: dict[str, list[dict[str, object]]] = {
            "requirements_analysis": [
                {
                    "op": "create_node",
                    "key": "REQ-H1",
                    "type": "requirement",
                    "title": "User login",
                }
            ],
            "feature_decomposition": [
                {
                    "op": "create_node",
                    "key": "UI-H1",
                    "type": "ui_view",
                    "title": "Login page",
                    "data": {"route": "/login"},
                }
            ],
            "architecture_design": [
                {
                    "op": "create_node",
                    "key": "COMP-H1",
                    "type": "component",
                    "title": "Auth service",
                },
                {
                    "op": "create_edge",
                    "source_key": "COMP-H1",
                    "target_key": "REQ-H1",
                    "type": "satisfies",
                },
            ],
            "database_design": [
                {
                    "op": "create_node",
                    "key": "ENT-H1",
                    "type": "data_entity",
                    "title": "users",
                    "data": {"fields": ["id: uuid"]},
                }
            ],
            "api_design": [
                {
                    "op": "create_node",
                    "key": "API-H1",
                    "type": "api_contract",
                    "title": "POST /login",
                    "data": {"method": "POST", "path": "/login"},
                },
                {
                    "op": "create_edge",
                    "source_key": "API-H1",
                    "target_key": "ENT-H1",
                    "type": "depends_on",
                },
            ],
            "auth_security_planning": [
                {
                    "op": "create_node",
                    "key": "SEC-H1",
                    "type": "security_control",
                    "title": "Rate limit login",
                },
                {
                    "op": "create_edge",
                    "source_key": "SEC-H1",
                    "target_key": "API-H1",
                    "type": "secures",
                },
            ],
            "implementation_planning": [
                {
                    "op": "create_node",
                    "key": "TASK-H1",
                    "type": "task",
                    "title": "Implement login",
                },
                {
                    "op": "create_edge",
                    "source_key": "TASK-H1",
                    "target_key": "API-H1",
                    "type": "implements",
                },
            ],
            "risk_analysis": [
                {
                    "op": "create_node",
                    "key": "DEC-H1",
                    "type": "decision",
                    "title": "Use bcrypt",
                    "data": {
                        "context": "Password storage",
                        "choice": "bcrypt",
                        "consequences": "CPU cost per login",
                    },
                }
            ],
        }
        payload = {"summary": f"Completed {cap}", "operations": ops_by_cap[cap]}
        return ProviderResponse(
            content=json.dumps(payload),
            model=model,
            input_tokens=30,
            output_tokens=20,
        )


def test_full_8_capability_session_and_approval(pg_factory: sessionmaker[Session]) -> None:
    """All 8 capabilities execute in order and produce one approvable pending proposal."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="Harness WS")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name="Harness Proj")
        ws_id, proj_id = ws.id, proj.id

    provider = _CapabilityMockProvider()
    router = StaticRouter(settings=Settings(), providers={ProviderTarget.GROQ: provider})

    with pg_factory() as session:
        ps = PlanningHarnessService(session, router=router).create_and_run_session(
            workspace_id=ws_id,
            project_id=proj_id,
            objective="Build a full blueprint with auth, database, api, and risk analysis",
        )
        assert ps.status == "completed"
        assert len(ps.completed_capabilities) == 8
        assert ps.proposal_id is not None
        assert len(ps.execution_log) == 8
        # Approved graph must still be empty before human approval.
        assert NodeRepository(session).list_all(project_id=proj_id) == []
        proposal_id = ps.proposal_id

    # Human approves consolidated proposal through existing ProposalService.
    with pg_factory() as session:
        approved, _, rev = ProposalService(session).approve_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            proposal_id=proposal_id,
            decided_by="abdul",
        )
        assert approved.status == "approved"
        assert rev.number == 1
        assert len(NodeRepository(session).list_all(project_id=proj_id)) == 8


def test_session_checkpoint_and_resume_after_failure(pg_factory: sessionmaker[Session]) -> None:
    """Interrupted session checkpoints completed capabilities and resumes cleanly."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="Resume WS")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name="Resume Proj")
        ws_id, proj_id = ws.id, proj.id

    failing_provider = _CapabilityMockProvider(fail_on="architecture_design")
    failing_router = StaticRouter(
        settings=Settings(), providers={ProviderTarget.GROQ: failing_provider}
    )

    with pg_factory() as session:
        ps = PlanningHarnessService(session, router=failing_router).create_and_run_session(
            workspace_id=ws_id,
            project_id=proj_id,
            objective="Plan architecture",
            requested_capabilities=[CapabilityName.ARCHITECTURE_DESIGN],
        )
        assert ps.status == "failed"
        assert ps.completed_capabilities == [
            "requirements_analysis",
            "feature_decomposition",
        ]
        assert ps.proposal_id is None
        assert ps.error_message is not None and "provider_unavailable" in ps.error_message
        session_id = ps.id

    # Resume with healthy provider: only remaining capability (architecture_design) runs.
    healthy_provider = _CapabilityMockProvider()
    healthy_router = StaticRouter(
        settings=Settings(), providers={ProviderTarget.GROQ: healthy_provider}
    )
    with pg_factory() as session:
        resumed = PlanningHarnessService(session, router=healthy_router).resume_session(
            workspace_id=ws_id,
            project_id=proj_id,
            session_id=session_id,
        )
        assert resumed.status == "completed"
        assert resumed.completed_capabilities == [
            "requirements_analysis",
            "feature_decomposition",
            "architecture_design",
        ]
        assert resumed.proposal_id is not None
        assert healthy_provider.seen_capabilities == ["architecture_design"]


def test_session_with_no_provider_fails_cleanly(pg_factory: sessionmaker[Session]) -> None:
    """Missing provider records a clear failure on the session without mutating graph."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="NoProv WS")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name="NoProv Proj")
        ws_id, proj_id = ws.id, proj.id

    router = StaticRouter(settings=Settings(), providers={})
    with pg_factory() as session:
        ps = PlanningHarnessService(session, router=router).create_and_run_session(
            workspace_id=ws_id,
            project_id=proj_id,
            objective="Plan requirements",
            requested_capabilities=[CapabilityName.REQUIREMENTS_ANALYSIS],
        )
        assert ps.status == "failed"
        assert ps.error_message is not None and "provider_unavailable" in ps.error_message
        assert NodeRepository(session).list_all(project_id=proj_id) == []
