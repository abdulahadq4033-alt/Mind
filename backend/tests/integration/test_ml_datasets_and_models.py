"""Integration tests for Dataset Registry, PROMISE XGBoost/RF training, Model Registry, and Graph Export."""

from __future__ import annotations

import os
import tempfile
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.orm import Session, sessionmaker

from mind.intelligence.arch_dataset import ArchitectureDatasetExporter
from mind.intelligence.datasets import (
    DatasetRegistryService,
    deduplicate_records,
    split_by_project,
)
from mind.intelligence.defect_prediction import PROMISE_FEATURE_COLUMNS, PromiseDefectPredictor
from mind.intelligence.model_registry import ModelRegistryService
from mind.repositories.db import create_db_engine, create_session_factory
from mind.services.projects import ProjectService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to 0009 and yield a session factory."""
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


def test_dataset_registry_splitting_and_deduplication(pg_factory: sessionmaker[Session]) -> None:
    """Verify dataset catalog seeding, license provenance, deduplication, and project-aware split."""
    with pg_factory() as session:
        rows = DatasetRegistryService(session).ensure_catalog_seeded()
        slugs = {r.slug for r in rows}
        assert {
            "promise_defect",
            "manystubs4j",
            "bugsinpy",
            "defects4j",
            "codesearchnet",
            "codexglue",
            "project_codenet",
            "devgpt",
            "swe_bench",
            "custom_architecture_graph",
        }.issubset(slugs)
        for r in rows:
            assert r.source_url
            assert r.license_spdx

    records = [
        {"id": "1", "project_id": "repoA"},
        {"id": "1", "project_id": "repoA"},
        {"id": "2", "project_id": "repoA"},
        {"id": "3", "project_id": "repoB"},
        {"id": "4", "project_id": "repoC"},
    ]
    deduped = deduplicate_records(records, key_field="id")
    assert len(deduped) == 4
    splits = split_by_project(deduped)
    # Records from repoA must never appear in multiple splits.
    repo_a_splits = [k for k, v in splits.items() if any(r["project_id"] == "repoA" for r in v)]
    assert len(repo_a_splits) == 1


def test_promise_xgboost_rf_training_registry_and_feature_validation(
    pg_factory: sessionmaker[Session],
) -> None:
    """Train XGBoost & RF on PROMISE-schema data, persist via joblib, and validate compatibility."""
    X_rows: list[dict[str, float]] = []
    y_rows: list[int] = []
    groups: list[str] = []
    for i in range(60):
        defective = 1 if i % 4 == 0 else 0
        row = {col: float((i % 10) + (15 if defective else 1)) for col in PROMISE_FEATURE_COLUMNS}
        X_rows.append(row)
        y_rows.append(defective)
        groups.append(f"proj_{i % 3}")

    with pg_factory() as session:
        predictor = PromiseDefectPredictor(session)
        res = predictor.train_from_rows(X_rows=X_rows, y_rows=y_rows, groups=groups)
        assert res["trained"] is True
        assert "f1" in res["xgboost_metrics"]
        assert "brier_score" in res["xgboost_metrics"]
        assert "confusion_matrix" in res["xgboost_metrics"]
        assert len(ModelRegistryService(session).list_models()) >= 2

        # Compatible features -> returns calibrated probability.
        pred_ok = predictor.predict_module_risk(features=X_rows[0])
        assert pred_ok["available"] is True
        assert pred_ok["risk_level"] in {"low", "medium", "high"}

        # Incompatible features -> honestly reports unavailable.
        pred_bad = predictor.predict_module_risk(features={"loc": 100})
        assert pred_bad["available"] is False
        assert pred_bad["status"] == "incompatible_features"


def test_custom_architecture_graph_exporter(pg_factory: sessionmaker[Session]) -> None:
    """Verify ArchitectureDatasetExporter writes structured JSONL graph records."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="Arch Export WS")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name="Arch Export Proj")
        with tempfile.TemporaryDirectory() as tmp:
            res = ArchitectureDatasetExporter(session, output_dir=Path(tmp)).export_project_graph(
                workspace_id=ws.id, project_id=proj.id
            )
            assert res["gnn_trained"] is False
            assert Path(res["output_path"]).is_file()
