"""Ensure audit_events table exists for harness and project audit logging."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0011_audit_events_table"
down_revision: str | Sequence[str] | None = "0010_engineering_harness"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create audit_events table if it does not already exist."""
    op.execute(
        sa.text(
            """
            CREATE TABLE IF NOT EXISTS audit_events (
                id UUID PRIMARY KEY,
                project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
                actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
                action VARCHAR(120) NOT NULL,
                details JSONB NOT NULL DEFAULT '{}'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_audit_events_project_created ON audit_events (project_id, created_at)"
        )
    )


def downgrade() -> None:
    """Drop audit_events table."""
    op.execute(sa.text("DROP INDEX IF EXISTS ix_audit_events_project_created"))
    op.execute(sa.text("DROP TABLE IF EXISTS audit_events"))
