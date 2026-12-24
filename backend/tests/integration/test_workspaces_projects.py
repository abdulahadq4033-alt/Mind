"""PostgreSQL integration tests for WorkspaceService and ProjectService isolation."""

from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.config import get_settings
from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.db import create_db_engine, create_session_factory
from mind.services.projects import ProjectService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def db_factory() -> Generator[sessionmaker[Session], None, None]:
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


def test_workspace_and_project_isolation(db_factory: sessionmaker[Session]) -> None:
    """Projects are strictly scoped to their workspace in PostgreSQL."""
    with db_factory() as session:
        ws_svc = WorkspaceService(session)
        proj_svc = ProjectService(session)

        ws_a = ws_svc.create_workspace(name="Workspace A")
        ws_b = ws_svc.create_workspace(name="Workspace B")

        proj_a = proj_svc.create_project(workspace_id=ws_a.id, name="Alpha")
        assert proj_a.current_revision == 0

        fetched = proj_svc.get_project(workspace_id=ws_a.id, project_id=proj_a.id)
        assert fetched.id == proj_a.id

        # Cross-workspace read must fail with NotFoundError.
        with pytest.raises(NotFoundError):
            proj_svc.get_project(workspace_id=ws_b.id, project_id=proj_a.id)

        listed_b, _ = proj_svc.list_projects(workspace_id=ws_b.id)
        assert all(p.id != proj_a.id for p in listed_b)


def test_blank_names_rejected(db_factory: sessionmaker[Session]) -> None:
    """Blank workspace or project names raise ValidationFailedError."""
    with db_factory() as session:
        ws_svc = WorkspaceService(session)
        with pytest.raises(ValidationFailedError):
            ws_svc.create_workspace(name="   ")

        ws = ws_svc.create_workspace(name="Valid WS")
        with pytest.raises(ValidationFailedError):
            ProjectService(session).create_project(workspace_id=ws.id, name="  ")
