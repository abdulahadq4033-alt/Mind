"""PostgreSQL integration tests for proposals, locking, rollback, and decisions."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.config import get_settings
from mind.domain.errors import ConflictError, NotFoundError, StaleRevisionError
from mind.domain.graph import EdgeType, NodeType
from mind.domain.proposals import ActorType, CreateEdgeOp, CreateNodeOp
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.nodes import NodeRepository
from mind.services.projects import ProjectService
from mind.services.proposals import ProposalService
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


def _new_project(factory: sessionmaker[Session], suffix: str) -> tuple[uuid.UUID, uuid.UUID]:
    with factory() as session:
        ws = WorkspaceService(session).create_workspace(name=f"WS-{suffix}")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name=f"Proj-{suffix}")
        return ws.id, proj.id


def test_approve_decision_and_idempotency(pg_factory: sessionmaker[Session]) -> None:
    """Approving a proposal persists nodes, edges, decision, and immutable revision."""
    ws_id, proj_id = _new_project(pg_factory, "approve")
    ops = [
        CreateNodeOp(
            op="create_node",
            key="ADR-1",
            type=NodeType.DECISION,
            title="Use PostgreSQL",
            data={
                "context": "Need ACID + JSONB",
                "choice": "PostgreSQL 17",
                "consequences": "Single transactional DB",
                "decision_status": "accepted",
            },
        ),
        CreateNodeOp(op="create_node", key="COMP-DB", type=NodeType.COMPONENT, title="Database"),
        CreateEdgeOp(
            op="create_edge",
            source_key="ADR-1",
            target_key="COMP-DB",
            type=EdgeType.CONSTRAINS,
        ),
    ]
    with pg_factory() as session:
        svc = ProposalService(session)
        p1, created1 = svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=ops,
            rationale="Record DB decision",
            actor=ActorType.HUMAN,
            idempotency_key="idem-1",
        )
        assert created1 is True
        p1_replay, created2 = svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=ops,
            rationale="Record DB decision",
            actor=ActorType.HUMAN,
            idempotency_key="idem-1",
        )
        assert created2 is False
        assert p1_replay.id == p1.id

        with pytest.raises(ConflictError):
            svc.create_proposal(
                workspace_id=ws_id,
                project_id=proj_id,
                base_revision=0,
                operations=ops,
                rationale="Different rationale",
                actor=ActorType.HUMAN,
                idempotency_key="idem-1",
            )

        approved, approval, revision = svc.approve_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            proposal_id=p1.id,
            decided_by="abdul",
            comment="Looks good",
        )
        assert approved.status == "approved"
        assert approval.decision == "approved"
        assert revision.number == 1
        assert revision.proposal_id == p1.id
        assert len(revision.snapshot["nodes"]) == 2
        assert len(revision.snapshot["edges"]) == 1

        decisions, _ = svc.list_decisions(workspace_id=ws_id, project_id=proj_id)
        assert len(decisions) == 1
        assert decisions[0].key == "ADR-1"


def test_atomic_rollback_on_failure(
    pg_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    """If approval fails mid-transaction, no partial node/revision writes are committed."""
    ws_id, proj_id = _new_project(pg_factory, "rollback")
    with pg_factory() as session:
        svc = ProposalService(session)
        proposal, _ = svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=[
                CreateNodeOp(op="create_node", key="N-FAIL", type=NodeType.COMPONENT, title="Temp")
            ],
            rationale="Test rollback",
            actor=ActorType.AGENT,
            idempotency_key="idem-rollback",
        )
        proposal_id = proposal.id

    with pg_factory() as session:
        svc = ProposalService(session)

        def boom(*, project_id: uuid.UUID, revision_number: int) -> dict[str, object]:
            raise RuntimeError("Simulated snapshot failure")

        monkeypatch.setattr(svc, "_build_snapshot", boom)
        with pytest.raises(RuntimeError, match="Simulated snapshot failure"):
            svc.approve_proposal(
                workspace_id=ws_id,
                project_id=proj_id,
                proposal_id=proposal_id,
                decided_by="abdul",
            )
        session.rollback()

    with pg_factory() as session:
        assert NodeRepository(session).get_by_key(project_id=proj_id, key="N-FAIL") is None
        proj = ProjectService(session).get_project(workspace_id=ws_id, project_id=proj_id)
        assert proj.current_revision == 0
        prop = ProposalService(session).get_proposal(
            workspace_id=ws_id, project_id=proj_id, proposal_id=proposal_id
        )
        assert prop.status == "pending"


def test_concurrent_approvals_only_one_succeeds(pg_factory: sessionmaker[Session]) -> None:
    """Concurrent approvals against the same base revision allow one and mark the other stale."""
    ws_id, proj_id = _new_project(pg_factory, "concurrent")
    with pg_factory() as session:
        svc = ProposalService(session)
        p1, _ = svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=[
                CreateNodeOp(op="create_node", key="C-1", type=NodeType.COMPONENT, title="Comp 1")
            ],
            rationale="First",
            actor=ActorType.AGENT,
            idempotency_key="conc-1",
        )
        p2, _ = svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=[
                CreateNodeOp(op="create_node", key="C-2", type=NodeType.COMPONENT, title="Comp 2")
            ],
            rationale="Second",
            actor=ActorType.AGENT,
            idempotency_key="conc-2",
        )
        p1_id, p2_id = p1.id, p2.id

    def run_approve(pid: uuid.UUID) -> str:
        with pg_factory() as s:
            try:
                ProposalService(s).approve_proposal(
                    workspace_id=ws_id,
                    project_id=proj_id,
                    proposal_id=pid,
                    decided_by="abdul",
                )
                return "approved"
            except StaleRevisionError:
                return "stale"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run_approve, [p1_id, p2_id]))

    assert sorted(results) == ["approved", "stale"]

    with pg_factory() as session:
        proj = ProjectService(session).get_project(workspace_id=ws_id, project_id=proj_id)
        assert proj.current_revision == 1


def test_rejection_and_project_isolation(pg_factory: sessionmaker[Session]) -> None:
    """Rejected proposals do not alter the graph, and cross-project access fails."""
    ws_id, proj_id = _new_project(pg_factory, "reject")
    other_ws_id, _ = _new_project(pg_factory, "other")

    with pg_factory() as session:
        svc = ProposalService(session)
        prop, _ = svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=[
                CreateNodeOp(op="create_node", key="R-NO", type=NodeType.REQUIREMENT, title="Nope")
            ],
            rationale="Reject me",
            actor=ActorType.MODEL,
            idempotency_key="idem-reject",
        )
        rejected, approval = svc.reject_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            proposal_id=prop.id,
            decided_by="abdul",
            comment="Not needed",
        )
        assert rejected.status == "rejected"
        assert approval.decision == "rejected"
        assert NodeRepository(session).get_by_key(project_id=proj_id, key="R-NO") is None
        assert (
            ProjectService(session)
            .get_project(workspace_id=ws_id, project_id=proj_id)
            .current_revision
            == 0
        )

        with pytest.raises(NotFoundError):
            svc.get_proposal(workspace_id=other_ws_id, project_id=proj_id, proposal_id=prop.id)
