"""Unit tests for backend Settings loading and startup validation."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from mind.config import Settings


def test_settings_load_with_optional_integrations_unset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Core settings validate cleanly when optional integrations are unconfigured."""
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        environment="test",
        database_url="postgresql+psycopg://mind:pass@127.0.0.1:5433/mind",
        cors_origins="http://localhost:3000",
    )
    assert settings.environment == "test"
    assert settings.groq_api_key is None
    assert settings.supabase_url is None
    assert settings.cors_origin_list() == ["http://localhost:3000"]


def test_settings_reject_invalid_database_url_and_cors() -> None:
    """Startup validation fails with actionable errors on invalid DATABASE_URL or CORS."""
    with pytest.raises(ValidationError, match="DATABASE_URL"):
        Settings(_env_file=None, database_url="sqlite:///local.db")  # type: ignore[call-arg]

    with pytest.raises(ValidationError, match="CORS_ORIGINS"):
        Settings(_env_file=None, cors_origins="localhost:3000")  # type: ignore[call-arg]


def test_settings_validate_supabase_url_when_provided() -> None:
    """Invalid SUPABASE_URL fails validation; valid URL succeeds."""
    with pytest.raises(ValidationError, match="SUPABASE_URL"):
        Settings(_env_file=None, supabase_url="not-a-url")  # type: ignore[call-arg]

    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        supabase_url="https://example.supabase.co",
    )
    assert settings.supabase_url == "https://example.supabase.co"
