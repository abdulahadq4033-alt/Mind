"""Add project metadata columns and activity_events table.

Revision ID: 0004_project_metadata_and_activity
Revises: 0003_users_sessions_and_ownership
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_project_metadata_and_activity"
down_revision: str | None = "0003_users_sessions_and_ownership"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Extend projects table and create activity_events table."""
    op.add_column(
        "projects",
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column(
        "projects",
        sa.Column("template_id", sa.String(length=64), nullable=False, server_default="blank"),
    )
    op.add_column(
        "projects",
        sa.Column("status", sa.String(length=32), nullable=False, server_default="Active"),
    )
    op.add_column("projects", sa.Column("category", sa.String(length=120), nullable=True))
    op.add_column(
        "projects",
        sa.Column(
            "workspace_state",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
    )
    op.add_column(
        "projects",
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.add_column(
        "projects",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.add_column(
        "projects",
        sa.Column("last_accessed_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "activity_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "workspace_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("project_name", sa.String(length=200), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("ix_activity_events_workspace_id", "activity_events", ["workspace_id"])


def downgrade() -> None:
    """Drop activity_events and added project columns."""
    op.drop_index("ix_activity_events_workspace_id", table_name="activity_events")
    op.drop_table("activity_events")
    op.drop_column("projects", "last_accessed_at")
    op.drop_column("projects", "updated_at")
    op.drop_column("projects", "created_at")
    op.drop_column("projects", "workspace_state")
    op.drop_column("projects", "category")
    op.drop_column("projects", "status")
    op.drop_column("projects", "template_id")
    op.drop_column("projects", "description")
