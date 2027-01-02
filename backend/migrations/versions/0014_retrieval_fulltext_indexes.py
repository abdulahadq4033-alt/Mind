"""Add PostgreSQL full-text GIN indexes for hybrid retrieval.

Revision ID: 0014_retrieval_fulltext_indexes
Revises: 0013_project_plan_versions
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0014_retrieval_fulltext_indexes"
down_revision: str | Sequence[str] | None = "0013_project_plan_versions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create expression GIN indexes used by ContextRetrievalService."""
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_nodes_fts
        ON nodes USING gin (
            to_tsvector(
                'english'::regconfig,
                COALESCE(key, '') || ' ' || COALESCE(type, '') || ' ' ||
                COALESCE(title, '') || ' ' || COALESCE(data::text, '')
            )
        )
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_context_attachments_fts
        ON context_attachments USING gin (
            to_tsvector(
                'english'::regconfig,
                COALESCE(title, '') || ' ' || COALESCE(attachment_type, '') || ' ' ||
                COALESCE(source, '') || ' ' || COALESCE(external_ref, '') || ' ' ||
                COALESCE(content, '')
            )
        )
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_code_chunks_fts
        ON code_chunks USING gin (
            to_tsvector(
                'english'::regconfig,
                COALESCE(file_path, '') || ' ' || COALESCE(symbol_name, '') || ' ' ||
                COALESCE(symbol_kind, '') || ' ' || COALESCE(content, '')
            )
        )
        """
    )


def downgrade() -> None:
    """Drop retrieval full-text indexes."""
    op.execute("DROP INDEX IF EXISTS ix_code_chunks_fts")
    op.execute("DROP INDEX IF EXISTS ix_context_attachments_fts")
    op.execute("DROP INDEX IF EXISTS ix_nodes_fts")
