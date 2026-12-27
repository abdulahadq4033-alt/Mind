"""Authentication and session management service."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from mind.domain.errors import ConflictError, UnauthorizedError, ValidationFailedError
from mind.repositories.auth import AuthRepository
from mind.repositories.models import User

_SCRYPT_N = 16384
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 64
_DEFAULT_SESSION_HOURS = 24
_REMEMBER_SESSION_DAYS = 30


def hash_password(password: str) -> str:
    """Hash a password using salted scrypt."""
    salt = os.urandom(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    hash_b64 = base64.b64encode(derived).decode("ascii")
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${salt_b64}${hash_b64}"


def verify_password(password: str, encoded_hash: str) -> bool:
    """Verify a plaintext password against a stored scrypt hash."""
    parts = encoded_hash.split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        return False
    try:
        n = int(parts[1])
        r = int(parts[2])
        p = int(parts[3])
        salt = base64.b64decode(parts[4].encode("ascii"))
        expected = base64.b64decode(parts[5].encode("ascii"))
    except (ValueError, TypeError):
        return False
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=n,
        r=r,
        p=p,
        dklen=len(expected),
    )
    return hmac.compare_digest(derived, expected)


def hash_session_token(raw_token: str) -> str:
    """Compute SHA-256 hex digest of an opaque session token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _normalize_email(email: str) -> str:
    cleaned = email.strip().lower()
    if not cleaned or "@" not in cleaned or len(cleaned) > 320:
        raise ValidationFailedError("Enter a valid email address.")
    local, _, domain = cleaned.partition("@")
    if not local or "." not in domain:
        raise ValidationFailedError("Enter a valid email address.")
    return cleaned


def _normalize_name(name: str) -> str:
    cleaned = name.strip()
    if not cleaned or len(cleaned) > 200:
        raise ValidationFailedError("Name must be between 1 and 200 characters.")
    return cleaned


def _validate_password(password: str) -> str:
    if len(password) < 8:
        raise ValidationFailedError("Password must be at least 8 characters.")
    if len(password) > 256:
        raise ValidationFailedError("Password must be 256 characters or fewer.")
    return password


class AuthService:
    """Handles user registration, login, logout, and session validation."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._repo = AuthRepository(session)

    def register(
        self,
        *,
        email: str,
        name: str,
        password: str,
        remember: bool = True,
    ) -> tuple[User, str, datetime]:
        """Register a new user account and issue a session token."""
        normalized_email = _normalize_email(email)
        normalized_name = _normalize_name(name)
        valid_password = _validate_password(password)

        existing = self._repo.get_user_by_email(normalized_email)
        if existing is not None:
            raise ConflictError("An account with this email already exists.")

        user = self._repo.create_user(
            email=normalized_email,
            name=normalized_name,
            password_hash=hash_password(valid_password),
        )
        raw_token, expires_at = self._issue_session(user.id, remember=remember)
        self._session.commit()
        return user, raw_token, expires_at

    def login(
        self,
        *,
        email: str,
        password: str,
        remember: bool = False,
    ) -> tuple[User, str, datetime]:
        """Authenticate an existing user and issue a session token."""
        normalized_email = _normalize_email(email)
        user = self._repo.get_user_by_email(normalized_email)
        if user is None or not user.is_active or not verify_password(password, user.password_hash):
            raise UnauthorizedError("Invalid email or password.")

        raw_token, expires_at = self._issue_session(user.id, remember=remember)
        self._session.commit()
        return user, raw_token, expires_at

    def logout(self, raw_token: str | None) -> None:
        """Invalidate the current session token if present."""
        if not raw_token:
            return
        token_hash = hash_session_token(raw_token)
        self._repo.delete_session_by_token_hash(token_hash)
        self._session.commit()

    def get_user_by_session_token(self, raw_token: str | None) -> User:
        """Validate a session token and return the active user."""
        if not raw_token:
            raise UnauthorizedError("Authentication required.")
        token_hash = hash_session_token(raw_token)
        record = self._repo.get_session_by_token_hash(token_hash)
        now = datetime.now(UTC)
        if record is None or record.expires_at <= now:
            if record is not None:
                self._repo.delete_session_by_token_hash(token_hash)
                self._session.commit()
            raise UnauthorizedError("Session expired or invalid.")

        user = self._repo.get_user_by_id(record.user_id)
        if user is None or not user.is_active:
            raise UnauthorizedError("Account is inactive or missing.")
        return user

    def update_profile(self, user: User, *, name: str) -> User:
        """Update the authenticated user's profile."""
        normalized_name = _normalize_name(name)
        updated = self._repo.update_user_name(user, name=normalized_name)
        self._session.commit()
        return updated

    def _issue_session(self, user_id: uuid.UUID, *, remember: bool) -> tuple[str, datetime]:
        now = datetime.now(UTC)
        self._repo.delete_expired_sessions(now=now)
        raw_token = secrets.token_urlsafe(32)
        ttl = (
            timedelta(days=_REMEMBER_SESSION_DAYS)
            if remember
            else timedelta(hours=_DEFAULT_SESSION_HOURS)
        )
        expires_at = now + ttl
        self._repo.create_session(
            user_id=user_id,
            token_hash=hash_session_token(raw_token),
            expires_at=expires_at,
        )
        return raw_token, expires_at
