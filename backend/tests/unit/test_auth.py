"""Unit tests for authentication primitives and protected route enforcement."""

from __future__ import annotations

from collections.abc import Generator
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings
from mind.services.auth import hash_password, hash_session_token, verify_password


def _dummy_session_factory() -> sessionmaker[Session]:
    session = MagicMock(spec=Session)

    def _cm() -> Generator[Session, None, None]:
        yield session

    factory = MagicMock(spec=sessionmaker)
    factory.return_value.__enter__ = MagicMock(return_value=session)
    factory.return_value.__exit__ = MagicMock(return_value=False)
    return factory


def test_scrypt_password_hash_and_verify() -> None:
    """Password hashing produces salted scrypt digests that verify correctly."""
    digest = hash_password("correct-horse-battery")
    assert digest.startswith("scrypt$")
    assert verify_password("correct-horse-battery", digest) is True
    assert verify_password("wrong-password", digest) is False
    assert verify_password("anything", "malformed-hash") is False


def test_session_token_hashing_is_deterministic_sha256() -> None:
    """Session token hashes are 64-char hex SHA-256 digests."""
    h1 = hash_session_token("opaque-token-123")
    h2 = hash_session_token("opaque-token-123")
    h3 = hash_session_token("opaque-token-456")
    assert len(h1) == 64
    assert h1 == h2
    assert h1 != h3


def test_protected_routes_require_session_cookie() -> None:
    """Protected API endpoints return 401 when unauthenticated."""
    app = create_app(
        Settings(environment="test"),
        session_factory=_dummy_session_factory(),
    )
    client = TestClient(app)

    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/workspaces").status_code == 401
    assert (
        client.post("/api/v1/workspaces", json={"name": "Unauthorized WS"}).status_code == 401
    )
