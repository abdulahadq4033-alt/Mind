"""Predictive ML pipeline (XGBoost / LogisticRegression) with honest availability."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError
from mind.repositories.models import ArchitectureFinding, DevelopmentTelemetry, IndexedFile
from mind.repositories.projects import ProjectRepository

MIN_LABELED_ROWS = 20


class PredictiveMLService:
    """Extracts structural features and trains/evaluates XGBoost when valid data exists."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)

    def extract_project_features(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[dict[str, Any]]:
        """Extract real structural features per indexed file."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        files = list(
            self._session.scalars(select(IndexedFile).where(IndexedFile.project_id == project_id))
        )
        findings = list(
            self._session.scalars(
                select(ArchitectureFinding).where(ArchitectureFinding.project_id == project_id)
            )
        )
        finding_counts: dict[str, int] = {}
        for f in findings:
            finding_counts[f.component] = finding_counts.get(f.component, 0) + 1

        rows: list[dict[str, Any]] = []
        for f in files:
            rows.append(
                {
                    "entity_key": f.file_path,
                    "line_count": f.line_count,
                    "symbol_count": len(f.symbols),
                    "import_count": len(f.imports),
                    "finding_count": finding_counts.get(f.file_path, 0),
                }
            )
        return rows

    def record_telemetry(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        entity_key: str,
        features: dict[str, Any],
        outcome_label: str | None = None,
    ) -> DevelopmentTelemetry:
        """Persist opt-in development telemetry for future model training."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        row = DevelopmentTelemetry(
            project_id=project_id,
            entity_key=entity_key,
            features=dict(features),
            outcome_label=outcome_label,
        )
        self._session.add(row)
        self._session.commit()
        self._session.refresh(row)
        return row

    def get_risk_assessment(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> dict[str, Any]:
        """Train/evaluate baseline only if sufficient labeled data exists; never fake scores."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        labeled = list(
            self._session.scalars(
                select(DevelopmentTelemetry)
                .where(
                    DevelopmentTelemetry.project_id == project_id,
                    DevelopmentTelemetry.outcome_label.is_not(None),
                )
                .order_by(DevelopmentTelemetry.created_at.asc())
            )
        )
        if len(labeled) < MIN_LABELED_ROWS:
            return {
                "available": False,
                "status": "insufficient_labeled_data",
                "labeled_samples": len(labeled),
                "required_samples": MIN_LABELED_ROWS,
                "message": (
                    "Predictive risk scoring is unavailable until at least "
                    f"{MIN_LABELED_ROWS} labeled development telemetry records exist."
                ),
                "predictions": [],
            }

        # Time-ordered 80/20 split to prevent leakage.
        feature_keys = ["line_count", "symbol_count", "import_count", "finding_count"]
        X = [[float(row.features.get(k, 0.0)) for k in feature_keys] for row in labeled]
        y = [1 if str(row.outcome_label).lower() in {"high", "bug", "delayed", "1", "true"} else 0 for row in labeled]
        if len(set(y)) < 2:
            return {
                "available": False,
                "status": "single_class_data",
                "labeled_samples": len(labeled),
                "message": "Predictive model requires both positive and negative outcome labels.",
                "predictions": [],
            }

        split_idx = max(1, int(len(X) * 0.8))
        X_train, X_test = X[:split_idx], X[split_idx:]
        y_train, y_test = y[:split_idx], y[split_idx:]

        from sklearn.metrics import f1_score
        from xgboost import XGBClassifier

        model = XGBClassifier(
            n_estimators=40,
            max_depth=3,
            learning_rate=0.1,
            eval_metric="logloss",
            random_state=42,
        )
        model.fit(X_train, y_train)
        preds = model.predict(X_test)
        f1 = float(f1_score(y_test, preds, zero_division=0))

        current_features = self.extract_project_features(
            workspace_id=workspace_id, project_id=project_id
        )
        scored = []
        if current_features:
            X_cur = [[float(r.get(k, 0.0)) for k in feature_keys] for r in current_features]
            probs = model.predict_proba(X_cur)[:, 1]
            for row, prob in zip(current_features, probs, strict=True):
                scored.append({"entity_key": row["entity_key"], "risk_probability": round(float(prob), 4)})

        return {
            "available": True,
            "status": "trained_xgboost_baseline",
            "labeled_samples": len(labeled),
            "validation_f1": round(f1, 4),
            "predictions": scored,
        }
