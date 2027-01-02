"""Add design_revisions, design_validation_results, and revision columns on design_records.

Revision ID: 0015_design_revisions
Revises: 0014_retrieval_fulltext_indexes
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_design_revisions"
down_revision: str | Sequence[str] | None = "0014_retrieval_fulltext_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "design_records",
        sa.Column("current_revision", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "design_records",
        sa.Column("approved_revision", sa.Integer(), nullable=True),
    )

    op.create_table(
        "design_revisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "design_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("design_records.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("is_approved", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("change_summary", sa.Text(), nullable=False, server_default="Initial import"),
        sa.Column(
            "spec_payload",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("design_id", "revision", name="uq_design_revisions_design_rev"),
    )
    op.create_index("ix_design_revisions_design_id", "design_revisions", ["design_id"])
    op.create_index("ix_design_revisions_project_id", "design_revisions", ["project_id"])

    if not sa.inspect(op.get_bind()).has_table("design_assets"):
        op.create_table(
            "design_assets",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "design_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("design_records.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "project_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("projects.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("mime_type", sa.String(120), nullable=False),
            sa.Column("storage_path", sa.Text(), nullable=False),
            sa.Column("size_bytes", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )

    op.create_table(
        "design_validation_results",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "design_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("design_records.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("design_revision", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending"),
        sa.Column(
            "reference_screenshots",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "implementation_screenshots",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "deviations",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "correction_instructions",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "report_payload",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index(
        "ix_design_validation_results_design_id", "design_validation_results", ["design_id"]
    )
    op.create_index(
        "ix_design_validation_results_project_id", "design_validation_results", ["project_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_design_validation_results_project_id", table_name="design_validation_results")
    op.drop_index("ix_design_validation_results_design_id", table_name="design_validation_results")
    op.drop_table("design_validation_results")
    op.drop_index("ix_design_revisions_project_id", table_name="design_revisions")
    op.drop_index("ix_design_revisions_design_id", table_name="design_revisions")
    op.drop_table("design_revisions")
    if sa.inspect(op.get_bind()).has_table("design_assets"):
        op.drop_table("design_assets")
    op.drop_column("design_records", "approved_revision")
    op.drop_column("design_records", "current_revision")
