"""Model Registry with joblib serialization and in-memory artifact caching."""

from __future__ import annotations

from pathlib import Path
from threading import Lock
from typing import Any

import joblib
from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import MLModelRecord

_MODEL_DIR = Path(__file__).resolve().parents[3] / ".mind_models"
_CACHE_LOCK = Lock()
_LOADED_MODELS: dict[str, Any] = {}


class ModelRegistryService:
    """Persists, versions, and caches classical ML model artifacts."""

    def __init__(self, session: Session, *, model_dir: Path | None = None) -> None:
        self._session = session
        self._dir = model_dir or _MODEL_DIR

    def register_model(
        self,
        *,
        name: str,
        version: str,
        task_type: str,
        framework: str,
        dataset_slug: str,
        estimator: Any,
        feature_schema: list[str],
        metrics: dict[str, Any],
    ) -> MLModelRecord:
        """Serialize estimator via joblib and record metadata in PostgreSQL."""
        self._dir.mkdir(parents=True, exist_ok=True)
        safe_name = f"{name}_{version}".replace("/", "_").replace(" ", "_")
        artifact_path = self._dir / f"{safe_name}.joblib"
        joblib.dump(estimator, artifact_path)

        with _CACHE_LOCK:
            _LOADED_MODELS[str(artifact_path)] = estimator

        record = MLModelRecord(
            name=name,
            version=version,
            task_type=task_type,
            framework=framework,
            dataset_slug=dataset_slug,
            artifact_path=str(artifact_path),
            feature_schema=feature_schema,
            metrics=metrics,
            status="ready",
        )
        self._session.add(record)
        self._session.commit()
        self._session.refresh(record)
        return record

    def list_models(self) -> list[MLModelRecord]:
        """List registered ML models newest-first."""
        return list(
            self._session.scalars(select(MLModelRecord).order_by(MLModelRecord.created_at.desc()))
        )

    def get_latest_model(self, *, name: str) -> MLModelRecord | None:
        """Return latest ready model record for name."""
        return self._session.scalar(
            select(MLModelRecord)
            .where(MLModelRecord.name == name, MLModelRecord.status == "ready")
            .order_by(MLModelRecord.created_at.desc())
        )

    def load_artifact(self, record: MLModelRecord) -> Any:
        """Load and cache a joblib model artifact from disk."""
        if not record.artifact_path:
            raise RuntimeError(f"Model '{record.name}' has no artifact_path.")
        with _CACHE_LOCK:
            cached = _LOADED_MODELS.get(record.artifact_path)
            if cached is not None:
                return cached
            loaded = joblib.load(record.artifact_path)
            _LOADED_MODELS[record.artifact_path] = loaded
            return loaded
