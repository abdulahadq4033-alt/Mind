"""Add harness_runs table for AI Engineering Harness execution state.

Revision ID: 0010_engineering_harness
Revises: 0009_dataset_model_registry
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010_engineering_harness"
down_revision: str | None = "0009_dataset_model_registry"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create harness_runs table."""
    op.create_table(
        "harness_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("objective", sa.Text(), nullable=False),
        sa.Column("workspace_section", sa.String(length=64), nullable=False, server_default="architecture"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="running"),
        sa.Column("context_refs", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("task_plan", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("tool_calls", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("pending_approval", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("files_changed", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("verification_results", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="{}"),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "status IN ('running', 'waiting_for_approval', 'completed', 'failed', 'cancelled')",
            name="ck_harness_runs_status",
        ),
    )
    op.create_index("ix_harness_runs_project", "harness_runs", ["project_id"])


def downgrade() -> None:
    """Drop harness_runs table."""
    op.drop_index("ix_harness_runs_project", table_name="harness_runs")
    op.drop_table("harness_runs")
