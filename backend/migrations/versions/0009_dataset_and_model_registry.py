"""Add dataset_records and ml_model_records tables.

Revision ID: 0009_dataset_model_registry
Revises: 0008_project_intelligence
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_dataset_model_registry"
down_revision: str | None = "0008_project_intelligence"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create Dataset Registry and ML Model Registry tables."""
    op.create_table(
        "dataset_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("slug", sa.String(length=120), nullable=False, unique=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=False),
        sa.Column("license_spdx", sa.String(length=120), nullable=False),
        sa.Column("version", sa.String(length=64), nullable=False, server_default="1.0"),
        sa.Column("download_status", sa.String(length=32), nullable=False, server_default="cataloged"),
        sa.Column("processing_status", sa.String(length=32), nullable=False, server_default="not_started"),
        sa.Column("record_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("metadata_payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "ml_model_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("version", sa.String(length=64), nullable=False),
        sa.Column("task_type", sa.String(length=64), nullable=False),
        sa.Column("framework", sa.String(length=64), nullable=False),
        sa.Column("dataset_slug", sa.String(length=120), nullable=False),
        sa.Column("artifact_path", sa.Text(), nullable=True),
        sa.Column("feature_schema", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("metrics", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="{}"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="ready"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    """Drop Dataset Registry and ML Model Registry tables."""
    op.drop_table("ml_model_records")
    op.drop_table("dataset_records")
