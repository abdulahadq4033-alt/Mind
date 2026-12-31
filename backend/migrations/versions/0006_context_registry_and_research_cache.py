"""Add context_attachments, context_versions, and research_cache tables.

Revision ID: 0006_context_registry_cache
Revises: 0005_ose_designs_flows
Create Date: 2026-12-31
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006_context_registry_cache"
down_revision: str | None = "0005_ose_designs_flows"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create tables for typed Context Registry, version history, and research cache."""
    op.create_table(
        "context_attachments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "node_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nodes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("attachment_type", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("source", sa.String(length=200), nullable=False, server_default="user"),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("external_ref", sa.Text(), nullable=True),
        sa.Column(
            "metadata_payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("provenance", sa.String(length=32), nullable=False, server_default="human"),
        sa.Column(
            "permission_scope",
            sa.String(length=64),
            nullable=False,
            server_default="authorized_agent",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "attachment_type IN ("
            "'specification', 'requirement', 'technical_documentation', "
            "'github_repository', 'repository_file', 'repository_directory', "
            "'selected_repository_component', 'code_snippet', 'api_contract', "
            "'database_schema', 'mcp_tool_reference', 'dependency', "
            "'implementation_task', 'validation_criteria', 'test_case', 'generated_artifact'"
            ")",
            name="ck_context_attachments_type",
        ),
        sa.CheckConstraint(
            "provenance IN ('human', 'model', 'imported')",
            name="ck_context_attachments_provenance",
        ),
        sa.CheckConstraint(
            "permission_scope IN ('public_project', 'authorized_agent', 'human_only')",
            name="ck_context_attachments_permission",
        ),
    )
    op.create_index(
        "ix_context_attachments_project_node",
        "context_attachments",
        ["project_id", "node_id"],
    )
    op.create_index(
        "ix_context_attachments_project_type",
        "context_attachments",
        ["project_id", "attachment_type"],
    )

    op.create_table(
        "context_versions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "attachment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("context_attachments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "node_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nodes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("previous_value", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "updated_value",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("actor", sa.String(length=120), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("task_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index(
        "ix_context_versions_attachment",
        "context_versions",
        ["attachment_id", "version"],
    )

    op.create_table(
        "research_cache",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("cache_key", sa.String(length=255), nullable=False, unique=True),
        sa.Column("category", sa.String(length=120), nullable=False),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )


def downgrade() -> None:
    """Drop Context Registry and research cache tables."""
    op.drop_table("research_cache")
    op.drop_index("ix_context_versions_attachment", table_name="context_versions")
    op.drop_table("context_versions")
    op.drop_index("ix_context_attachments_project_type", table_name="context_attachments")
    op.drop_index("ix_context_attachments_project_node", table_name="context_attachments")
    op.drop_table("context_attachments")
