"""PostgreSQL integration tests for the shared hybrid GraphRAG retrieval service."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.domain.errors import StaleRevisionError
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import CodeChunk, Edge, IndexedFile, Node
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.services.context_registry import ContextRegistryService
from mind.services.context_retrieval import ContextRetrievalService, reciprocal_rank_fusion
from mind.services.projects import ProjectService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to head and yield a session factory."""
    settings_url = os.environ.get(
        "TEST_DATABASE_URL",
        "postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind_test",
    )
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))
    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings_url
    try:
        command.upgrade(alembic_cfg, "head")
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous
    engine = create_db_engine(settings_url)
    factory = create_session_factory(engine)
    yield factory
    engine.dispose()


def _embed(texts: list[str]) -> list[list[float]]:
    vectors: list[list[float]] = []
    for text in texts:
        low = text.lower()
        if "jwt" in low or "authentication" in low:
            vectors.append([1.0, 0.0, 0.0])
        elif "security" in low:
            vectors.append([0.0, 1.0, 0.0])
        else:
            vectors.append([0.0, 0.0, 1.0])
    return vectors


def test_rrf_fuses_rankings_without_score_scale_dependence() -> None:
    fused = reciprocal_rank_fusion(
        [["a", "b", "c"], ["b", "c", "a"]],
        k=60,
    )
    assert fused["b"] > fused["a"]
    assert fused["c"] > 0
    assert round(fused["b"], 6) == round(1 / 62 + 1 / 61, 6)


def test_shared_retrieval_isolates_projects_and_expands_typed_graph(
    pg_factory: sessionmaker[Session],
) -> None:
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="GraphRAG WS")
        project = ProjectService(session).create_project(workspace_id=ws.id, name="GraphRAG A")
        other = ProjectService(session).create_project(workspace_id=ws.id, name="GraphRAG B")
        ws_id, project_id, other_id = ws.id, project.id, other.id

        nodes = NodeRepository(session)
        edges = EdgeRepository(session)

        auth = nodes.add(
            Node(
                project_id=project_id,
                key="COMP-AUTH",
                type="component",
                title="JWT authentication service",
                data={"description": "Verifies JWT access tokens."},
                status="active",
                provenance="human",
            )
        )
        requirement = nodes.add(
            Node(
                project_id=project_id,
                key="REQ-LOGIN",
                type="requirement",
                title="Users must sign in",
                data={"description": "Login flow requirement."},
                status="active",
                provenance="human",
            )
        )
        decision = nodes.add(
            Node(
                project_id=project_id,
                key="DEC-RS256",
                type="decision",
                title="Use RS256 signing",
                data={
                    "context": "Token signing",
                    "choice": "RS256",
                    "consequences": "Key rotation required",
                    "decision_status": "accepted",
                },
                status="active",
                provenance="human",
            )
        )
        security = nodes.add(
            Node(
                project_id=project_id,
                key="SEC-TOKENS",
                type="security_control",
                title="Rotate signing keys",
                data={"description": "Security control for signing keys."},
                status="active",
                provenance="human",
            )
        )
        entity = nodes.add(
            Node(
                project_id=project_id,
                key="ENT-SESSION",
                type="data_entity",
                title="Sessions",
                data={"fields": ["id: uuid", "token: text"]},
                status="active",
                provenance="human",
            )
        )
        other_node = nodes.add(
            Node(
                project_id=other_id,
                key="COMP-AUTH-B",
                type="component",
                title="JWT authentication service B",
                data={"description": "Must never leak."},
                status="active",
                provenance="human",
            )
        )
        edges.add(
            Edge(
                project_id=project_id,
                source_id=auth.id,
                target_id=requirement.id,
                type="satisfies",
                provenance="human",
            )
        )
        edges.add(
            Edge(
                project_id=project_id,
                source_id=decision.id,
                target_id=auth.id,
                type="constrains",
                provenance="human",
            )
        )
        edges.add(
            Edge(
                project_id=project_id,
                source_id=security.id,
                target_id=auth.id,
                type="secures",
                provenance="human",
            )
        )
        edges.add(
            Edge(
                project_id=project_id,
                source_id=auth.id,
                target_id=entity.id,
                type="depends_on",
                provenance="human",
            )
        )

        indexed = IndexedFile(
            project_id=project_id,
            file_path="auth.py",
            language="python",
            content_hash="hash-auth-1",
            imports=[],
            symbols=[],
            line_count=3,
        )
        session.add(indexed)
        session.flush()
        chunk = CodeChunk(
            project_id=project_id,
            indexed_file_id=indexed.id,
            file_path="auth.py",
            language="python",
            symbol_name="verify_jwt",
            symbol_kind="function",
            start_line=1,
            end_line=3,
            content="def verify_jwt(token):\n    return bool(token)\n",
            embedding=[1.0, 0.0, 0.0],
        )
        session.add(chunk)

        project_obj = ProjectRepository(session).get_by_id(
            workspace_id=ws_id, project_id=project_id
        )
        assert project_obj is not None
        project_obj.current_revision = 3
        session.commit()

        registry = ContextRegistryService(session)
        public_att = registry.attach_context(
            workspace_id=ws_id,
            project_id=project_id,
            node_id=auth.id,
            attachment_type="specification",
            title="JWT specification",
            content="JWT authentication uses short-lived access tokens.",
            permission_scope="authorized_agent",
        )
        private_att = registry.attach_context(
            workspace_id=ws_id,
            project_id=project_id,
            node_id=auth.id,
            attachment_type="specification",
            title="JWT private note",
            content="JWT authentication internal secret note.",
            permission_scope="human_only",
        )

    with pg_factory() as session:
        service = ContextRetrievalService(session, embed_fn=_embed)
        result = service.retrieve(
            workspace_id=ws_id,
            project_id=project_id,
            query="JWT authentication",
            top_k=8,
            max_nodes=10,
            expand_depth=1,
            use_reranker=False,
            for_agent=True,
        )

        assert result["project_id"] == str(project_id)
        assert result["graph_revision"] == 3
        assert str(auth.id) in result["node_ids"]
        assert str(other_node.id) not in result["node_ids"]

        by_id = {node["id"]: node for node in result["nodes"]}
        assert by_id[str(decision.id)]["relevance"]["graph_expanded"] is True
        assert by_id[str(requirement.id)]["relevance"]["graph_expanded"] is True
        assert by_id[str(security.id)]["relevance"]["graph_expanded"] is True
        assert result["edge_ids"]
        assert {edge["type"] for edge in result["edges"]} >= {
            "satisfies",
            "constrains",
            "secures",
            "depends_on",
        }
        assert result["dependencies"]
        assert result["impact"]["seed_node_ids"]
        assert result["citations"]
        assert result["uncertainty"]["notes"]

        attachment_ids = {item["id"] for item in result["attachments"]}
        assert str(public_att.id) in attachment_ids
        assert str(private_att.id) not in attachment_ids
        assert str(chunk.id) in {item["chunk_id"] for item in result["code_chunks"]}
        assert f"graph_revision=3" in result["context_text"]
        assert len(result["context_text"]) <= result["retrieval"]["max_context_chars"]

        with pytest.raises(StaleRevisionError):
            service.retrieve(
                workspace_id=ws_id,
                project_id=project_id,
                query="JWT authentication",
                use_reranker=False,
                expected_revision=2,
            )

        human_result = service.retrieve(
            workspace_id=ws_id,
            project_id=project_id,
            query="JWT authentication",
            use_reranker=False,
            for_agent=False,
        )
        assert str(private_att.id) in {item["id"] for item in human_result["attachments"]}

        # Cross-workspace access must fail before retrieval.
        from mind.domain.errors import NotFoundError

        with pytest.raises(NotFoundError):
            service.retrieve(
                workspace_id=uuid.uuid4(),
                project_id=project_id,
                query="JWT authentication",
                use_reranker=False,
            )
