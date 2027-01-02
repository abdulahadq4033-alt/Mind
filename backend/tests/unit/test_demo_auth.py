"""Unit tests for development-only DemoAuthProvider and production guardrails."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings
from mind.domain.errors import ProviderError
from mind.services.auth_provider import DEMO_EMAIL, SupabaseAuthProvider


def _dummy_session_factory() -> sessionmaker[Session]:
    session = MagicMock(spec=Session)
    factory = MagicMock(spec=sessionmaker)
    factory.return_value.__enter__ = MagicMock(return_value=session)
    factory.return_value.__exit__ = MagicMock(return_value=False)
    return factory


def test_demo_auth_is_refused_in_production_even_with_flag(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """APP_ENV=production must disable demo auth regardless of ENABLE_DEMO_AUTH."""
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ENABLE_DEMO_AUTH", "true")

    app = create_app(
        Settings(environment="production", app_env="production", enable_demo_auth=True),
        session_factory=_dummy_session_factory(),
    )
    client = TestClient(app)

    demo_resp = client.post("/api/v1/auth/demo")
    assert demo_resp.status_code == 403

    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": DEMO_EMAIL, "password": "MindDemo123!"},
    )
    assert login_resp.status_code == 403


def test_demo_auth_is_refused_when_flag_false(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ENABLE_DEMO_AUTH=false disables demo login even in development."""
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("ENABLE_DEMO_AUTH", "false")

    app = create_app(
        Settings(environment="development", app_env="development", enable_demo_auth=False),
        session_factory=_dummy_session_factory(),
    )
    client = TestClient(app)

    assert client.post("/api/v1/auth/demo").status_code == 403


def test_demo_login_rejects_wrong_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Wrong password for demo@mind.local returns 401 in development."""
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("ENABLE_DEMO_AUTH", "true")

    app = create_app(
        Settings(environment="development", app_env="development", enable_demo_auth=True),
        session_factory=_dummy_session_factory(),
    )
    client = TestClient(app)

    resp = client.post(
        "/api/v1/auth/login",
        json={"email": DEMO_EMAIL, "password": "WrongPassword!"},
    )
    assert resp.status_code == 401


def test_supabase_provider_placeholder_raises_provider_error() -> None:
    """SupabaseAuthProvider rejects direct password calls in favor of JWT Bearer auth."""
    with pytest.raises(ProviderError):
        SupabaseAuthProvider(MagicMock(spec=Session)).authenticate_credentials(
            email="a@b.com", password="secret"
        )
