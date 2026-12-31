"""PROMISE Software Defect Prediction pipeline (XGBoost & Random Forest)."""

from __future__ import annotations

import csv
import io
from datetime import UTC, datetime
from typing import Any

import httpx
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import GroupShuffleSplit
from sqlalchemy.orm import Session
from xgboost import XGBClassifier

from mind.intelligence.datasets import DatasetRegistryService
from mind.intelligence.model_registry import ModelRegistryService

# Standard OpenML/PROMISE KC1/JM1 static software metrics mirror (public CC-BY-4.0 benchmark).
PROMISE_FEATURE_COLUMNS: tuple[str, ...] = (
    "loc",
    "v(g)",
    "ev(g)",
    "iv(g)",
    "n",
    "v",
    "l",
    "d",
    "i",
    "e",
    "b",
    "t",
    "lOCode",
    "lOComment",
    "lOBlank",
    "locCodeAndComment",
    "uniq_Op",
    "uniq_Opnd",
    "total_Op",
    "total_Opnd",
    "branchCount",
)

PROMISE_SOURCES: tuple[str, ...] = (
    "https://raw.githubusercontent.com/klainfo/NASADefectDataset/master/CleanedData/MDP/D%27/KC1.csv",
    "https://raw.githubusercontent.com/klainfo/NASADefectDataset/master/CleanedData/MDP/D%27/PC1.csv",
)


def parse_promise_csv(text: str, *, project_tag: str) -> tuple[list[dict[str, float]], list[int], list[str]]:
    """Parse PROMISE-format CSV rows into numeric features, binary defect labels, and group tags."""
    reader = csv.DictReader(io.StringIO(text))
    X_rows: list[dict[str, float]] = []
    y_rows: list[int] = []
    groups: list[str] = []

    for row in reader:
        raw_label = (row.get("defects") or row.get("Defective") or row.get("bug") or "").strip().lower()
        if raw_label not in {"true", "false", "1", "0", "y", "n", "yes", "no"}:
            continue
        label = 1 if raw_label in {"true", "1", "y", "yes"} else 0

        feats: dict[str, float] = {}
        valid = True
        for col in PROMISE_FEATURE_COLUMNS:
            raw_val = row.get(col)
            if raw_val is None or raw_val.strip() in {"", "?"}:
                valid = False
                break
            try:
                feats[col] = float(raw_val)
            except ValueError:
                valid = False
                break
        if valid:
            X_rows.append(feats)
            y_rows.append(label)
            groups.append(project_tag)
    return X_rows, y_rows, groups


class PromiseDefectPredictor:
    """Trains, evaluates, and serves PROMISE defect prediction models with feature validation."""

    MODEL_NAME = "promise_defect_xgb"

    def __init__(self, session: Session) -> None:
        self._session = session
        self._datasets = DatasetRegistryService(session)
        self._registry = ModelRegistryService(session)

    def fetch_and_train(self) -> dict[str, Any]:
        """Selectively fetch PROMISE CSVs, train XGBoost & RandomForest, evaluate, and register."""
        self._datasets.ensure_catalog_seeded()

        all_X: list[dict[str, float]] = []
        all_y: list[int] = []
        all_groups: list[str] = []

        for idx, url in enumerate(PROMISE_SOURCES):
            try:
                with httpx.Client(timeout=10.0) as client:
                    resp = client.get(url)
                if resp.status_code == 200 and resp.text.strip():
                    x_part, y_part, g_part = parse_promise_csv(resp.text, project_tag=f"promise_p{idx}")
                    all_X.extend(x_part)
                    all_y.extend(y_part)
                    all_groups.extend(g_part)
            except Exception:
                continue

        if len(all_X) < 30 or len(set(all_y)) < 2:
            self._datasets.update_status(
                slug="promise_defect",
                download_status="unavailable_offline",
                processing_status="skipped",
                record_count=len(all_X),
            )
            return {
                "trained": False,
                "status": "dataset_unavailable",
                "message": "Could not download PROMISE benchmark CSVs (offline or unreachable).",
            }

        return self.train_from_rows(X_rows=all_X, y_rows=all_y, groups=all_groups)

    def train_from_rows(
        self,
        *,
        X_rows: list[dict[str, float]],
        y_rows: list[int],
        groups: list[str],
    ) -> dict[str, Any]:
        """Train and evaluate XGBoost & RandomForest on parsed PROMISE rows."""
        self._datasets.ensure_catalog_seeded()
        feature_cols = list(PROMISE_FEATURE_COLUMNS)
        X_mat = [[row[c] for c in feature_cols] for row in X_rows]

        # Project-aware split when >= 2 distinct project groups exist; stratified/ordered fallback otherwise.
        if len(set(groups)) >= 2:
            splitter = GroupShuffleSplit(n_splits=1, test_size=0.3, random_state=42)
            train_idx, test_idx = next(splitter.split(X_mat, y_rows, groups))
        else:
            split = max(1, int(len(X_mat) * 0.7))
            train_idx = list(range(split))
            test_idx = list(range(split, len(X_mat)))

        X_train = [X_mat[i] for i in train_idx]
        y_train = [y_rows[i] for i in train_idx]
        X_test = [X_mat[i] for i in test_idx]
        y_test = [y_rows[i] for i in test_idx]

        pos = sum(y_train)
        neg = len(y_train) - pos
        scale_pos_weight = (neg / pos) if pos > 0 else 1.0

        xgb = XGBClassifier(
            n_estimators=80,
            max_depth=4,
            learning_rate=0.08,
            scale_pos_weight=scale_pos_weight,
            eval_metric="logloss",
            random_state=42,
        )
        xgb.fit(X_train, y_train)
        xgb_probs = xgb.predict_proba(X_test)[:, 1].tolist()
        xgb_preds = [1 if p >= 0.5 else 0 for p in xgb_probs]

        rf = RandomForestClassifier(
            n_estimators=100,
            class_weight="balanced",
            random_state=42,
            n_jobs=1,
        )
        rf.fit(X_train, y_train)
        rf_probs = rf.predict_proba(X_test)[:, 1].tolist()
        rf_preds = [1 if p >= 0.5 else 0 for p in rf_probs]

        def _metrics(y_true: list[int], preds: list[int], probs: list[float]) -> dict[str, Any]:
            has_two = len(set(y_true)) == 2
            return {
                "precision": round(float(precision_score(y_true, preds, zero_division=0)), 4),
                "recall": round(float(recall_score(y_true, preds, zero_division=0)), 4),
                "f1": round(float(f1_score(y_true, preds, zero_division=0)), 4),
                "roc_auc": round(float(roc_auc_score(y_true, probs)), 4) if has_two else None,
                "pr_auc": round(float(average_precision_score(y_true, probs)), 4) if has_two else None,
                "brier_score": round(float(brier_score_loss(y_true, probs)), 4),
                "confusion_matrix": confusion_matrix(y_true, preds, labels=[0, 1]).tolist(),
                "test_samples": len(y_true),
            }

        xgb_metrics = _metrics(y_test, xgb_preds, xgb_probs)
        rf_metrics = _metrics(y_test, rf_preds, rf_probs)
        importances = sorted(
            zip(feature_cols, [round(float(v), 4) for v in xgb.feature_importances_], strict=True),
            key=lambda pair: -pair[1],
        )[:6]
        xgb_metrics["top_features"] = [{"feature": k, "importance": v} for k, v in importances]

        version = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
        xgb_rec = self._registry.register_model(
            name=self.MODEL_NAME,
            version=version,
            task_type="defect_prediction",
            framework="xgboost",
            dataset_slug="promise_defect",
            estimator=xgb,
            feature_schema=feature_cols,
            metrics=xgb_metrics,
        )
        self._registry.register_model(
            name="promise_defect_rf",
            version=version,
            task_type="defect_prediction",
            framework="scikit-learn",
            dataset_slug="promise_defect",
            estimator=rf,
            feature_schema=feature_cols,
            metrics=rf_metrics,
        )
        self._datasets.update_status(
            slug="promise_defect",
            download_status="ingested",
            processing_status="processed",
            record_count=len(X_rows),
            extra_metadata={"train_samples": len(X_train), "test_samples": len(X_test)},
        )

        return {
            "trained": True,
            "model_id": str(xgb_rec.id),
            "version": version,
            "xgboost_metrics": xgb_metrics,
            "random_forest_metrics": rf_metrics,
        }

    def predict_module_risk(self, *, features: dict[str, Any]) -> dict[str, Any]:
        """Validate feature compatibility and return calibrated defect probability + explanation."""
        record = self._registry.get_latest_model(name=self.MODEL_NAME)
        if record is None:
            return {
                "available": False,
                "status": "model_not_trained",
                "message": "PROMISE defect prediction model is not yet trained.",
            }

        missing = [col for col in record.feature_schema if col not in features]
        if missing:
            return {
                "available": False,
                "status": "incompatible_features",
                "missing_features": missing,
                "message": (
                    f"Module is missing {len(missing)} required PROMISE metrics "
                    f"(e.g., {', '.join(missing[:5])}); prediction unavailable."
                ),
            }

        model = self._registry.load_artifact(record)
        vector = [[float(features[col]) for col in record.feature_schema]]
        prob = float(model.predict_proba(vector)[0][1])
        risk_level = "high" if prob >= 0.65 else ("medium" if prob >= 0.35 else "low")
        return {
            "available": True,
            "model_name": record.name,
            "model_version": record.version,
            "defect_probability": round(prob, 4),
            "risk_level": risk_level,
            "influential_features": record.metrics.get("top_features", []),
            "calibration_brier_score": record.metrics.get("brier_score"),
            "disclaimer": "Probabilistic estimate from PROMISE benchmark; verify with tests.",
        }
