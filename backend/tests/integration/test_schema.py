"""PostgreSQL integration tests for schema integrity and constraints."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from mind.config import get_settings
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import Edge, Node, Project, Workspace

EXPECTED_TABLES = {
    "workspaces",
    "projects",
    "nodes",
    "edges",
    "revisions",
    "change_proposals",
    "approvals",
    "implementation_reports",
    "alembic_version",
}


@pytest.fixture(scope="module")
def pg_session_factory() -> Generator[object, None, None]:
    """Run Alembic migrations against mind_test and yield a session factory."""
    settings = get_settings()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))

    # Temporarily point alembic env at test_database_url via environment override.
    import os

    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings.test_database_url
    try:
        command.downgrade(alembic_cfg, "base")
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


def test_expected_tables_exist(pg_session_factory: object) -> None:
    """All 8 schema tables and alembic_version exist in PostgreSQL."""
    settings = get_settings()
    engine = create_db_engine(settings.test_database_url)
    try:
        tables = set(inspect(engine).get_table_names())
        assert EXPECTED_TABLES.issubset(tables)
    finally:
        engine.dispose()


def test_node_key_unique_within_project(pg_session_factory: object) -> None:
    """Duplicate (project_id, key) is rejected by PostgreSQL."""
    from sqlalchemy.orm import sessionmaker

    assert callable(pg_session_factory)
    factory: sessionmaker[Session] = pg_session_factory  # type: ignore[assignment]
    with factory() as session:
        ws = Workspace(name="ws-unique")
        session.add(ws)
        session.flush()
        proj = Project(workspace_id=ws.id, name="proj-unique")
        session.add(proj)
        session.flush()

        session.add(Node(project_id=proj.id, key="REQ-1", type="requirement", title="First"))
        session.flush()

        session.add(Node(project_id=proj.id, key="REQ-1", type="requirement", title="Duplicate"))
        with pytest.raises(IntegrityError):
            session.flush()
        session.rollback()


def test_cross_project_edge_rejected(pg_session_factory: object) -> None:
    """Composite foreign keys block edges connecting nodes from different projects."""
    from sqlalchemy.orm import sessionmaker

    factory: sessionmaker[Session] = pg_session_factory  # type: ignore[assignment]
    with factory() as session:
        ws = Workspace(name="ws-cross")
        session.add(ws)
        session.flush()
        p1 = Project(workspace_id=ws.id, name="proj-1")
        p2 = Project(workspace_id=ws.id, name="proj-2")
        session.add_all([p1, p2])
        session.flush()

        n1 = Node(project_id=p1.id, key="N-1", type="component", title="Comp 1")
        n2 = Node(project_id=p2.id, key="N-2", type="component", title="Comp 2")
        session.add_all([n1, n2])
        session.flush()

        session.add(Edge(project_id=p1.id, source_id=n1.id, target_id=n2.id, type="depends_on"))
        with pytest.raises(IntegrityError):
            session.flush()
        session.rollback()


def test_self_edge_rejected(pg_session_factory: object) -> None:
    """Self-edges are rejected by ck_edges_no_self_edge."""
    from sqlalchemy.orm import sessionmaker

    factory: sessionmaker[Session] = pg_session_factory  # type: ignore[assignment]
    with factory() as session:
        ws = Workspace(name="ws-self")
        session.add(ws)
        session.flush()
        proj = Project(workspace_id=ws.id, name="proj-self")
        session.add(proj)
        session.flush()

        node = Node(project_id=proj.id, key="N-SELF", type="component", title="Self")
        session.add(node)
        session.flush()

        session.add(
            Edge(project_id=proj.id, source_id=node.id, target_id=node.id, type="depends_on")
        )
        with pytest.raises(IntegrityError):
            session.flush()
        session.rollback()
