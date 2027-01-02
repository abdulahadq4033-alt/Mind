"""Alembic migration environment configured from mind.config.Settings."""

from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, inspect, pool, text

import mind.repositories.models  # noqa: F401
from mind.config import get_settings
from mind.repositories.db import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

# The Supabase baseline SQL creates the schema through this revision without
# Alembic version tracking. Stamp it so later migrations can apply safely.
_LEGACY_BASELINE_REVISION = "0005_ose_designs_flows"


def _stamp_legacy_baseline(connection) -> None:
    """Adopt an unversioned Supabase baseline database into Alembic history."""
    tables = set(inspect(connection).get_table_names())
    if "alembic_version" in tables or "projects" not in tables:
        return
    connection.execute(
        text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)")
    )
    connection.execute(
        text("INSERT INTO alembic_version (version_num) VALUES (:revision)"),
        {"revision": _LEGACY_BASELINE_REVISION},
    )
    connection.commit()


def get_url() -> str:
    """Resolve database URL from application settings."""
    return get_settings().database_url


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    section = config.get_section(config.config_ini_section, {})
    section["sqlalchemy.url"] = get_url()
    connectable = engine_from_config(
        section,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        _stamp_legacy_baseline(connection)
        if connection.in_transaction():
            connection.commit()
        context.configure(connection=connection, target_metadata=target_metadata)

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
