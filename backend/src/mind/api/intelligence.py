"""Project Intelligence Engine (PIE) REST endpoints."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from mind.api.deps import DbSession, require_owned_workspace
from mind.intelligence.arch_dataset import ArchitectureDatasetExporter
from mind.intelligence.architecture_analysis import CodeArchitectureAnalyzer
from mind.intelligence.datasets import DatasetRegistryService
from mind.intelligence.defect_prediction import PromiseDefectPredictor
from mind.intelligence.indexing import RepositoryIndexer
from mind.intelligence.model_registry import ModelRegistryService
from mind.intelligence.predictive_ml import PredictiveMLService
from mind.intelligence.retrieval import SemanticRetrievalService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/intelligence",
    tags=["intelligence"],
    dependencies=[Depends(require_owned_workspace)],
)


class IndexDirectoryRequest(BaseModel):
    """Request payload to index or incrementally re-index a repository directory."""

    root_path: str = Field(min_length=1, max_length=500)
    full_reindex: bool = False


class TelemetryRequest(BaseModel):
    """Request payload to record opt-in development telemetry."""

    entity_key: str = Field(min_length=1, max_length=200)
    features: dict[str, Any] = Field(default_factory=dict)
    outcome_label: str | None = Field(default=None, max_length=64)


class PredictRiskRequest(BaseModel):
    """Request payload to predict module defect probability using PROMISE model."""

    features: dict[str, Any] = Field(default_factory=dict)


@router.get("/status")
def intelligence_status(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Return indexing, embedding, reranker, and predictive ML status."""
    idx_status = RepositoryIndexer(session).get_status(
        workspace_id=workspace_id, project_id=project_id
    )
    risk = PredictiveMLService(session).get_risk_assessment(
        workspace_id=workspace_id, project_id=project_id
    )
    return {
        **idx_status,
        "risk_prediction": {
            "available": risk["available"],
            "status": risk["status"],
            "labeled_samples": risk["labeled_samples"],
        },
    }


@router.post("/index")
def index_repository(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: IndexDirectoryRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Incrementally index supported source files for semantic search and AST analysis."""
    return RepositoryIndexer(session).index_directory(
        workspace_id=workspace_id,
        project_id=project_id,
        root_path=payload.root_path,
        full_reindex=payload.full_reindex,
    )


@router.get("/search")
def semantic_search(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    q: str = Query(min_length=1, max_length=500),
    top_k: int = Query(default=10, ge=1, le=50),
    language: str | None = Query(default=None),
) -> dict[str, Any]:
    """Search indexed source code using hybrid semantic + keyword retrieval."""
    return SemanticRetrievalService(session).search(
        workspace_id=workspace_id,
        project_id=project_id,
        query=q,
        top_k=top_k,
        language=language,
    )


@router.post("/analyze")
def analyze_architecture(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Run deterministic NetworkX dependency and coupling analysis."""
    return CodeArchitectureAnalyzer(session).analyze(
        workspace_id=workspace_id, project_id=project_id
    )


@router.get("/risk")
def get_risk_assessment(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Return predictive ML risk assessment (unavailable until sufficient labeled data exists)."""
    return PredictiveMLService(session).get_risk_assessment(
        workspace_id=workspace_id, project_id=project_id
    )


@router.post("/telemetry")
def record_telemetry(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: TelemetryRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Record opt-in development telemetry for future predictive ML training."""
    row = PredictiveMLService(session).record_telemetry(
        workspace_id=workspace_id,
        project_id=project_id,
        entity_key=payload.entity_key,
        features=payload.features,
        outcome_label=payload.outcome_label,
    )
    return {
        "id": str(row.id),
        "entity_key": row.entity_key,
        "outcome_label": row.outcome_label,
    }


@router.get("/datasets")
def list_datasets(session: DbSession) -> dict[str, Any]:
    """List registered ML/DL datasets with provenance, license, and processing status."""
    rows = DatasetRegistryService(session).ensure_catalog_seeded()
    return {
        "items": [
            {
                "slug": r.slug,
                "name": r.name,
                "category": r.category,
                "source_url": r.source_url,
                "license_spdx": r.license_spdx,
                "version": r.version,
                "download_status": r.download_status,
                "processing_status": r.processing_status,
                "record_count": r.record_count,
                "metadata": r.metadata_payload,
            }
            for r in rows
        ]
    }


@router.get("/models")
def list_models(session: DbSession) -> dict[str, Any]:
    """List registered ML models, metrics, and feature schemas."""
    rows = ModelRegistryService(session).list_models()
    return {
        "items": [
            {
                "id": str(r.id),
                "name": r.name,
                "version": r.version,
                "task_type": r.task_type,
                "framework": r.framework,
                "dataset_slug": r.dataset_slug,
                "feature_schema": r.feature_schema,
                "metrics": r.metrics,
                "status": r.status,
            }
            for r in rows
        ]
    }


@router.post("/train-promise")
def train_promise_models(session: DbSession) -> dict[str, Any]:
    """Selectively fetch PROMISE defect data, train XGBoost & Random Forest, and register metrics."""
    return PromiseDefectPredictor(session).fetch_and_train()


@router.post("/predict-risk")
def predict_module_risk(
    payload: PredictRiskRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Predict defect probability if feature schema is compatible; never fabricates metrics."""
    return PromiseDefectPredictor(session).predict_module_risk(features=payload.features)


@router.post("/export-graph-dataset")
def export_graph_dataset(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Export structured architecture graph records for future GNN research."""
    return ArchitectureDatasetExporter(session).export_project_graph(
        workspace_id=workspace_id, project_id=project_id
    )
