"""Unit tests for FastAPI Supabase JWT verification and security guardrails."""

from __future__ import annotations

import time
import uuid
from unittest.mock import MagicMock

import jwt
import pytest
from sqlalchemy.orm import Session

from mind.domain.errors import ForbiddenError, UnauthorizedError
from mind.repositories.models import User
from mind.services.auth_provider import SupabaseAuthProvider

_TEST_SECRET = "super-secret-supabase-jwt-signing-key-for-tests-only-32bytes"
_TEST_URL = "http://127.0.0.1:54321"


def _make_token(
    *,
    sub: str | None = None,
    email: str | None = "oauth@mind.local",
    role: str = "authenticated",
    aud: str = "authenticated",
    iss: str | None = f"{_TEST_URL}/auth/v1",
    exp_offset: int = 3600,
    secret: str = _TEST_SECRET,
) -> str:
    payload: dict[str, object] = {
        "aud": aud,
        "role": role,
        "exp": int(time.time()) + exp_offset,
        "user_metadata": {"full_name": "Google OAuth User", "avatar_url": "https://example.com/a.png"},
    }
    if sub is not None:
        payload["sub"] = sub
    if email is not None:
        payload["email"] = email
    if iss is not None:
        payload["iss"] = iss
    return jwt.encode(payload, secret, algorithm="HS256")


def test_supabase_jwt_valid_token_syncs_user_profile() -> None:
    """Valid Supabase JWT verifies signature and provisions/updates Mind User."""
    uid = uuid.uuid4()
    token = _make_token(sub=str(uid))

    session = MagicMock(spec=Session)
    provider = SupabaseAuthProvider(session, supabase_url=_TEST_URL, jwt_secret=_TEST_SECRET)
    provider._repo = MagicMock()
    provider._repo.get_user_by_id.return_value = None
    provider._repo.get_user_by_email.return_value = None

    user = provider.verify_access_token(token)
    assert isinstance(user, User)
    assert user.id == uid
    assert user.email == "oauth@mind.local"
    assert user.name == "Google OAuth User"
    assert user.avatar_url == "https://example.com/a.png"
    session.add.assert_called_once()
    session.commit.assert_called_once()


def test_supabase_jwt_rejects_expired_and_invalid_tokens() -> None:
    """Expired or tampered JWTs must raise UnauthorizedError."""
    session = MagicMock(spec=Session)
    provider = SupabaseAuthProvider(session, supabase_url=_TEST_URL, jwt_secret=_TEST_SECRET)

    expired = _make_token(sub=str(uuid.uuid4()), exp_offset=-60)
    with pytest.raises(UnauthorizedError, match="expired"):
        provider.verify_access_token(expired)

    wrong_sig = _make_token(sub=str(uuid.uuid4()), secret="wrong-secret-key-0000000000000000")
    with pytest.raises(UnauthorizedError, match="Invalid"):
        provider.verify_access_token(wrong_sig)


def test_supabase_jwt_rejects_service_role_token() -> None:
    """Supabase service_role keys must never be accepted as user auth tokens."""
    session = MagicMock(spec=Session)
    provider = SupabaseAuthProvider(session, supabase_url=_TEST_URL, jwt_secret=_TEST_SECRET)

    service_token = _make_token(sub=str(uuid.uuid4()), role="service_role")
    with pytest.raises(ForbiddenError, match="service_role"):
        provider.verify_access_token(service_token)
