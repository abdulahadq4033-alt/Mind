"""Central Dataset Registry, license/provenance validation, and reproducible splitting."""

from __future__ import annotations

import hashlib
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import DatasetRecord

DATASET_CATALOG: tuple[dict[str, Any], ...] = (
    {
        "slug": "promise_defect",
        "name": "PROMISE Software Defect Prediction",
        "category": "classical_ml",
        "source_url": "https://zenodo.org/records/4625975",
        "license_spdx": "CC-BY-4.0",
        "version": "2021.03",
        "metadata_payload": {
            "purpose": "Module-level software defect prediction (XGBoost / Random Forest)",
            "language": "multi",
            "selective_ingestion_supported": True,
            "notes": "Static software metrics + defect labels.",
        },
    },
    {
        "slug": "manystubs4j",
        "name": "ManySStuBs4J",
        "category": "classical_ml",
        "source_url": "https://github.com/mast-group/mineSStuBs",
        "license_spdx": "Apache-2.0",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Java single-statement bug-pattern classification",
            "language": "java",
            "selective_ingestion_supported": True,
            "limitations": "Java-focused; do not mix directly with Python samples.",
        },
    },
    {
        "slug": "bugsinpy",
        "name": "BugsInPy",
        "category": "evaluation",
        "source_url": "https://github.com/soarsmu/BugsInPy",
        "license_spdx": "MIT",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Python defect analysis and bug-detection evaluation",
            "language": "python",
            "selective_ingestion_supported": True,
        },
    },
    {
        "slug": "defects4j",
        "name": "Defects4J",
        "category": "evaluation",
        "source_url": "https://github.com/rjust/defects4j",
        "license_spdx": "MIT",
        "version": "2.0",
        "metadata_payload": {
            "purpose": "Java defect analysis and test-based evaluation",
            "language": "java",
            "selective_ingestion_supported": False,
            "exclusion_reason": "Requires full JDK/Perl/SVN harness; used as external Java benchmark reference.",
        },
    },
    {
        "slug": "codesearchnet",
        "name": "CodeSearchNet",
        "category": "deep_learning",
        "source_url": "https://github.com/github/CodeSearchNet",
        "license_spdx": "MIT (per-repo audit required)",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Natural-language-to-code semantic retrieval evaluation",
            "language": "multi",
            "selective_ingestion_supported": True,
            "license_note": "Underlying source records retain original repository licenses.",
        },
    },
    {
        "slug": "codexglue",
        "name": "CodeXGLUE",
        "category": "evaluation",
        "source_url": "https://github.com/microsoft/CodeXGLUE",
        "license_spdx": "Computational-Use / Mixed",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Code intelligence benchmarking (search, defect, clone, summarization)",
            "language": "multi",
            "selective_ingestion_supported": True,
        },
    },
    {
        "slug": "project_codenet",
        "name": "IBM Project CodeNet",
        "category": "deep_learning",
        "source_url": "https://github.com/IBM/Project_CodeNet",
        "license_spdx": "Apache-2.0",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Code classification and representation learning",
            "language": "multi",
            "selective_ingestion_supported": False,
            "exclusion_reason": "Full archive (~14M samples) exceeds local 16GB RAM / disk budget; subset-only.",
        },
    },
    {
        "slug": "devgpt",
        "name": "DevGPT",
        "category": "nlp_interaction",
        "source_url": "https://github.com/NAIST-SE/DevGPT",
        "license_spdx": "MIT (privacy review required)",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Developer request classification and interaction analysis",
            "language": "multi",
            "selective_ingestion_supported": False,
            "exclusion_reason": "Excluded from automatic ingestion pending privacy/redistribution audit.",
        },
    },
    {
        "slug": "swe_bench",
        "name": "SWE-bench",
        "category": "agent_benchmark",
        "source_url": "https://github.com/SWE-bench/SWE-bench",
        "license_spdx": "MIT",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Coding-agent issue-resolution evaluation benchmark (never supervised training)",
            "language": "python",
            "selective_ingestion_supported": True,
        },
    },
    {
        "slug": "custom_architecture_graph",
        "name": "Mind Custom Architecture Graph Dataset",
        "category": "graph_intelligence",
        "source_url": "local://mind/repositories",
        "license_spdx": "Apache-2.0 / Authorized Repos Only",
        "version": "1.0",
        "metadata_payload": {
            "purpose": "Structured module/dependency/schema/API graph records for future GNN research",
            "language": "multi",
            "selective_ingestion_supported": True,
        },
    },
)


def split_by_project(
    records: list[dict[str, Any]],
    *,
    project_key: str = "project_id",
    train_ratio: float = 0.7,
    val_ratio: float = 0.15,
) -> dict[str, list[dict[str, Any]]]:
    """Deterministically split records by project_id to prevent repository data leakage."""
    splits: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}
    for rec in records:
        pid = str(rec.get(project_key) or "default")
        bucket = int(hashlib.sha256(pid.encode("utf-8")).hexdigest()[:8], 16) / 0xFFFFFFFF
        if bucket < train_ratio:
            splits["train"].append(rec)
        elif bucket < train_ratio + val_ratio:
            splits["val"].append(rec)
        else:
            splits["test"].append(rec)
    return splits


def deduplicate_records(records: list[dict[str, Any]], *, key_field: str) -> list[dict[str, Any]]:
    """Remove duplicate records deterministically preserving first occurrence."""
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for rec in records:
        val = str(rec.get(key_field) or "").strip()
        if not val or val in seen:
            continue
        seen.add(val)
        out.append(rec)
    return out


class DatasetRegistryService:
    """Manages dataset metadata, provenance, licenses, and selective ingestion."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def ensure_catalog_seeded(self) -> list[DatasetRecord]:
        """Idempotently register all evaluated datasets without downloading payloads."""
        existing = {
            row.slug: row
            for row in self._session.scalars(select(DatasetRecord))
        }
        created_any = False
        for item in DATASET_CATALOG:
            if item["slug"] not in existing:
                row = DatasetRecord(
                    slug=item["slug"],
                    name=item["name"],
                    category=item["category"],
                    source_url=item["source_url"],
                    license_spdx=item["license_spdx"],
                    version=item["version"],
                    download_status="cataloged",
                    processing_status="not_started",
                    record_count=0,
                    metadata_payload=dict(item["metadata_payload"]),
                )
                self._session.add(row)
                created_any = True
        if created_any:
            self._session.commit()
        return list(
            self._session.scalars(select(DatasetRecord).order_by(DatasetRecord.category, DatasetRecord.slug))
        )

    def update_status(
        self,
        *,
        slug: str,
        download_status: str,
        processing_status: str,
        record_count: int,
        extra_metadata: dict[str, Any] | None = None,
    ) -> DatasetRecord | None:
        """Update dataset ingestion status and record count."""
        row = self._session.scalar(select(DatasetRecord).where(DatasetRecord.slug == slug))
        if row is None:
            return None
        row.download_status = download_status
        row.processing_status = processing_status
        row.record_count = record_count
        if extra_metadata:
            row.metadata_payload = {**dict(row.metadata_payload), **extra_metadata}
        self._session.commit()
        self._session.refresh(row)
        return row
