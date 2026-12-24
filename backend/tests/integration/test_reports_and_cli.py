"""PostgreSQL integration tests for ReportService and approval CLI (P-001/P-002)."""

from __future__ import annotations

import json
import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.cli.app import run_cli
from mind.config import get_settings
from mind.domain.errors import ConflictError, ValidationFailedError
from mind.domain.graph import NodeType
from mind.domain.proposals import ActorType, CreateNodeOp
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.nodes import NodeRepository
from mind.services.projects import ProjectService
from mind.services.proposals import ProposalService
from mind.services.reports import ReportService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated and yield a session factory."""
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


def test_report_service_and_cli_approval(
    pg_factory: sessionmaker[Session], capsys: pytest.CaptureFixture[str]
) -> None:
    """CLI approves a task proposal, and ReportService records implementation reports."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="CLI WS")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name="CLI Proj")
        prop, _ = ProposalService(session).create_proposal(
            workspace_id=ws.id,
            project_id=proj.id,
            base_revision=0,
            operations=[
                CreateNodeOp(
                    op="create_node",
                    key="TASK-1",
                    type=NodeType.TASK,
                    title="Build auth",
                )
            ],
            rationale="Add task via CLI",
            actor=ActorType.AGENT,
            idempotency_key="cli-prop-1",
        )
        ws_id, proj_id, prop_id = ws.id, proj.id, prop.id

    rc_list = run_cli(
        [
            "proposals",
            "list",
            "--workspace-id",
            str(ws_id),
            "--project-id",
            str(proj_id),
            "--status",
            "pending",
        ],
        session_factory=pg_factory,
    )
    assert rc_list == 0
    listed = json.loads(capsys.readouterr().out)
    assert len(listed["proposals"]) == 1

    rc_approve = run_cli(
        [
            "proposals",
            "approve",
            "--workspace-id",
            str(ws_id),
            "--project-id",
            str(proj_id),
            "--proposal-id",
            str(prop_id),
            "--decided-by",
            "abdul",
        ],
        session_factory=pg_factory,
    )
    assert rc_approve == 0
    approved_out = json.loads(capsys.readouterr().out)
    assert approved_out["revision"] == 1

    with pg_factory() as session:
        task = NodeRepository(session).get_by_key(project_id=proj_id, key="TASK-1")
        assert task is not None

        rep_svc = ReportService(session)
        with pytest.raises(ValidationFailedError):
            rep_svc.submit_report(
                workspace_id=ws_id,
                project_id=proj_id,
                task_id=task.id,
                idempotency_key="rep-empty",
                outcome="completed",
                commit_sha="abc123",
                files_changed=["a.py"],
                tests=[],
            )

        rep1, status1, created1 = rep_svc.submit_report(
            workspace_id=ws_id,
            project_id=proj_id,
            task_id=task.id,
            idempotency_key="rep-1",
            outcome="completed",
            commit_sha="abc123",
            files_changed=["a.py"],
            tests=[{"command": "pytest", "result": "passed"}],
        )
        assert created1 is True
        assert status1 == "review"

        rep_replay, status_replay, created2 = rep_svc.submit_report(
            workspace_id=ws_id,
            project_id=proj_id,
            task_id=task.id,
            idempotency_key="rep-1",
            outcome="completed",
            commit_sha="abc123",
            files_changed=["a.py"],
            tests=[{"command": "pytest", "result": "passed"}],
        )
        assert created2 is False
        assert rep_replay.id == rep1.id
        assert status_replay == "review"

        with pytest.raises(ConflictError):
            rep_svc.submit_report(
                workspace_id=ws_id,
                project_id=proj_id,
                task_id=task.id,
                idempotency_key="rep-1",
                outcome="blocked",
                commit_sha="abc123",
                files_changed=["a.py"],
                tests=[],
            )
