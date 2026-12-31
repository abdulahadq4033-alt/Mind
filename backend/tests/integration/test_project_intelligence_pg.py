"""PostgreSQL integration tests for Project Intelligence Engine (M1-M8)."""

from __future__ import annotations

import os
import tempfile
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.intelligence.architecture_analysis import CodeArchitectureAnalyzer
from mind.intelligence.indexing import RepositoryIndexer
from mind.intelligence.predictive_ml import PredictiveMLService
from mind.intelligence.retrieval import SemanticRetrievalService
from mind.repositories.db import create_db_engine, create_session_factory
from mind.services.projects import ProjectService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to 0008 and yield a session factory."""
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


def _deterministic_embed(texts: list[str]) -> list[list[float]]:
    """Lightweight deterministic 4D embeddings for fast offline integration testing."""
    vecs: list[list[float]] = []
    for t in texts:
        low = t.lower()
        vecs.append(
            [
                1.0 if "auth" in low or "jwt" in low else 0.1,
                1.0 if "database" in low or "sql" in low else 0.1,
                1.0 if "task" in low or "kanban" in low else 0.1,
                0.5,
            ]
        )
    return vecs


def test_incremental_indexing_retrieval_cycles_and_xgboost(
    pg_factory: sessionmaker[Session],
) -> None:
    """Verify incremental indexing, project isolation, circular dep detection, and XGBoost."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="PIE WS")
        proj_a = ProjectService(session).create_project(workspace_id=ws.id, name="PIE Proj A")
        proj_b = ProjectService(session).create_project(workspace_id=ws.id, name="PIE Proj B")
        ws_id, proj_a_id, proj_b_id = ws.id, proj_a.id, proj_b.id

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / ".env").write_text("SECRET_KEY=do_not_index", encoding="utf-8")
        (root / "node_modules").mkdir()
        (root / "node_modules" / "dep.js").write_text("export const x = 1;", encoding="utf-8")
        (root / "auth.py").write_text(
            "import billing\ndef verify_jwt(token):\n    return bool(token)\n",
            encoding="utf-8",
        )
        (root / "billing.py").write_text(
            "import auth\ndef charge_card():\n    return True\n",
            encoding="utf-8",
        )

        with pg_factory() as session:
            indexer = RepositoryIndexer(session, embed_fn=_deterministic_embed)
            r1 = indexer.index_directory(workspace_id=ws_id, project_id=proj_a_id, root_path=root)
            assert r1["indexed_files"] == 2
            assert r1["unchanged_files"] == 0

            # Incremental: second run skips unchanged files.
            r2 = indexer.index_directory(workspace_id=ws_id, project_id=proj_a_id, root_path=root)
            assert r2["indexed_files"] == 0
            assert r2["unchanged_files"] == 2

            # Retrieval & project isolation.
            retriever = SemanticRetrievalService(session, embed_fn=_deterministic_embed)
            hits_a = retriever.search(
                workspace_id=ws_id,
                project_id=proj_a_id,
                query="jwt auth",
                use_reranker=False,
            )
            assert len(hits_a["results"]) >= 1
            assert hits_a["results"][0]["file_path"] == "auth.py"

            hits_b = retriever.search(
                workspace_id=ws_id,
                project_id=proj_b_id,
                query="jwt auth",
                use_reranker=False,
            )
            assert hits_b["total_indexed_chunks"] == 0

            # Circular dependency detection.
            arch = CodeArchitectureAnalyzer(session).analyze(
                workspace_id=ws_id, project_id=proj_a_id
            )
            assert len(arch["cycles"]) >= 1
            assert any(f["finding_type"] == "circular_dependency" for f in arch["findings"])

            # Predictive ML: unavailable when < 20 labeled rows, trains XGBoost at >= 20.
            ml = PredictiveMLService(session)
            assert ml.get_risk_assessment(workspace_id=ws_id, project_id=proj_a_id)["available"] is False
            for i in range(22):
                ml.record_telemetry(
                    workspace_id=ws_id,
                    project_id=proj_a_id,
                    entity_key=f"mod_{i}.py",
                    features={
                        "line_count": 20 + i * 10,
                        "symbol_count": 1 + (i % 5),
                        "import_count": i % 6,
                        "finding_count": 1 if i % 2 == 0 else 0,
                    },
                    outcome_label="high" if i % 2 == 0 else "low",
                )
            trained = ml.get_risk_assessment(workspace_id=ws_id, project_id=proj_a_id)
            assert trained["available"] is True
            assert trained["status"] == "trained_xgboost_baseline"
            assert len(trained["predictions"]) == 2
