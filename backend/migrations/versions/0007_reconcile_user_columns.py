"""Reconcile User model columns (avatar_url, preferences, is_active, last_login_at).

Revision ID: 0007_reconcile_user_columns
Revises: 0006_context_registry_cache
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_reconcile_user_columns"
down_revision: str | None = "0006_context_registry_cache"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add User profile columns if missing from earlier migrations."""
    op.execute(sa.text("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT"))
    op.execute(
        sa.text(
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb"
        )
    )
    op.execute(
        sa.text("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE")
    )
    op.execute(
        sa.text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ")
    )


def downgrade() -> None:
    """No-op downgrade to preserve user data."""
