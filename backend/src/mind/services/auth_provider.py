"""Modular auth provider interface for DemoAuthProvider and future SupabaseAuthProvider."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from sqlalchemy.orm import Session

from mind.domain.errors import ForbiddenError, ProviderError, UnauthorizedError
from mind.repositories.auth import AuthRepository
from mind.repositories.models import User
from mind.services.auth import AuthService, hash_password

DEMO_EMAIL = "demo@mind.local"
DEMO_PASSWORD = "MindDemo123!"
DEMO_NAME = "Mind Demo Architect"


@dataclass(frozen=True)
class AuthResult:
    """Normalized authentication outcome returned by any AuthProvider."""

    user: User
    raw_token: str
    expires_at: datetime
    is_demo: bool
    provider: str


class AuthProvider(Protocol):
    """Interface allowing DemoAuthProvider to be swapped for SupabaseAuthProvider."""

    provider_name: str

    def authenticate_credentials(
        self, *, email: str, password: str, remember: bool = False
    ) -> AuthResult:
        """Authenticate using email/password credentials."""
        ...


class DemoAuthProvider:
    """Development-only authentication provider with fixed demo identity."""

    provider_name = "demo"

    def __init__(self, session: Session, *, demo_enabled: bool) -> None:
        self._session = session
        self._demo_enabled = demo_enabled
        self._repo = AuthRepository(session)
        self._auth = AuthService(session)

    def authenticate_demo(self, *, remember: bool = True) -> AuthResult:
        """Issue a real backend session for the fixed demo user in development mode only."""
        if not self._demo_enabled:
            raise ForbiddenError(
                "Demo authentication is disabled in production or by configuration.",
                code="demo_auth_disabled",
            )

        user = self._repo.get_user_by_email(DEMO_EMAIL)
        if user is None:
            user = self._repo.create_user(
                email=DEMO_EMAIL,
                name=DEMO_NAME,
                password_hash=hash_password(DEMO_PASSWORD),
            )
            self._session.flush()

        # Issue a real server-side session bound to the demo User row.
        raw_token, expires_at = self._auth._issue_session(user.id, remember=remember)
        self._session.commit()
        return AuthResult(
            user=user,
            raw_token=raw_token,
            expires_at=expires_at,
            is_demo=True,
            provider=self.provider_name,
        )

    def authenticate_credentials(
        self, *, email: str, password: str, remember: bool = False
    ) -> AuthResult:
        """Authenticate demo credentials in dev mode, or standard credentials via AuthService."""
        normalized = email.strip().lower()
        if normalized == DEMO_EMAIL:
            if not self._demo_enabled:
                raise ForbiddenError(
                    "Demo authentication is disabled in production or by configuration.",
                    code="demo_auth_disabled",
                )
            if password != DEMO_PASSWORD:
                raise UnauthorizedError("Invalid email or password.")
            return self.authenticate_demo(remember=remember)

        user, raw_token, expires_at = self._auth.login(
            email=email,
            password=password,
            remember=remember,
        )
        return AuthResult(
            user=user,
            raw_token=raw_token,
            expires_at=expires_at,
            is_demo=False,
            provider="local",
        )


class SupabaseAuthProvider:
    """Placeholder for future Supabase JWT verification provider."""

    provider_name = "supabase"

    def authenticate_credentials(
        self, *, email: str, password: str, remember: bool = False
    ) -> AuthResult:
        raise ProviderError(
            "SupabaseAuthProvider is not yet integrated.",
            code="provider_unavailable",
        )
