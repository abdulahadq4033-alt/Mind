"""Modular auth provider interface for DemoAuthProvider and SupabaseAuthProvider."""

from __future__ import annotations

import hashlib
import time
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

import jwt
from jwt import PyJWKClient
from sqlalchemy.orm import Session

from mind.domain.errors import ForbiddenError, ProviderError, UnauthorizedError, ValidationFailedError
from mind.repositories.auth import AuthRepository
from mind.repositories.models import User, Workspace
from mind.services.auth import AuthService, _normalize_email, hash_password
from mind.services.demo_workspace import ensure_demo_workspace_seeded

DEMO_EMAIL = "demo@mind.local"
DEMO_PASSWORD = "MindDemo123!"
DEMO_ALT_PASSWORDS = {DEMO_PASSWORD, "MindDemo@2026"}
DEMO_NAME = "Mind Demo Architect"
_GUEST_DEMO_HOURS = 4
_RATE_WINDOW_SECONDS = 60
_RATE_LIMIT_MAX = 20
_DEMO_RATE_BUCKETS: dict[str, list[float]] = defaultdict(list)

_JWKS_CLIENTS: dict[str, PyJWKClient] = {}


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    client = _JWKS_CLIENTS.get(jwks_url)
    if client is None:
        client = PyJWKClient(jwks_url, cache_keys=True, lifespan=300)
        _JWKS_CLIENTS[jwks_url] = client
    return client


@dataclass(frozen=True)
class AuthResult:
    """Normalized authentication outcome returned by any AuthProvider."""

    user: User
    raw_token: str
    expires_at: datetime
    is_demo: bool
    provider: str


class AuthProvider(Protocol):
    """Interface allowing DemoAuthProvider and SupabaseAuthProvider to be swapped cleanly."""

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

        ensure_demo_workspace_seeded(self._session, user)
        raw_token, expires_at = self._auth._issue_session(user.id, remember=remember)
        self._session.commit()
        return AuthResult(
            user=user,
            raw_token=raw_token,
            expires_at=expires_at,
            is_demo=True,
            provider=self.provider_name,
        )

    def authenticate_guest_demo(
        self,
        *,
        email: str,
        client_key: str = "global",
    ) -> tuple[AuthResult, Workspace]:
        """Create a restricted, isolated guest demo session and workspace from a visitor email."""
        if not self._demo_enabled:
            raise ForbiddenError(
                "Demo authentication is disabled in production or by configuration.",
                code="demo_auth_disabled",
            )

        now_mono = time.monotonic()
        bucket = _DEMO_RATE_BUCKETS[client_key]
        bucket[:] = [ts for ts in bucket if now_mono - ts < _RATE_WINDOW_SECONDS]
        if len(bucket) >= _RATE_LIMIT_MAX:
            raise ValidationFailedError(
                "Too many demo session requests. Please wait a minute and try again.",
                code="rate_limited",
            )
        bucket.append(now_mono)

        visitor_email = _normalize_email(email)
        digest = hashlib.sha256(visitor_email.encode("utf-8")).hexdigest()[:16]
        guest_email = f"demo+guest.{digest}@mind.local"

        user = self._repo.get_user_by_email(guest_email)
        if user is None:
            display_name = visitor_email.split("@", 1)[0][:60] or "Demo Visitor"
            user = self._repo.create_user(
                email=guest_email,
                name=f"{display_name} (Demo)",
                password_hash="",
            )
            user.preferences = {
                "role": "demo",
                "is_demo": True,
                "visitor_email": visitor_email,
            }
            self._session.flush()

        workspace = ensure_demo_workspace_seeded(self._session, user)
        raw_token, _ = self._auth._issue_session(user.id, remember=False)
        # Bound guest demo session lifetime explicitly.
        guest_expiry = datetime.now(UTC) + timedelta(hours=_GUEST_DEMO_HOURS)
        self._session.commit()
        return (
            AuthResult(
                user=user,
                raw_token=raw_token,
                expires_at=guest_expiry,
                is_demo=True,
                provider=self.provider_name,
            ),
            workspace,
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
            if password not in DEMO_ALT_PASSWORDS:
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
    """Verifies Supabase JWTs (JWKS asymmetric or HS256 secret) and syncs User profiles."""

    provider_name = "supabase"

    def __init__(
        self,
        session: Session,
        *,
        supabase_url: str | None = None,
        jwt_secret: str | None = None,
    ) -> None:
        self._session = session
        self._supabase_url = supabase_url.strip().rstrip("/") if supabase_url else None
        self._jwt_secret = jwt_secret.strip() if jwt_secret else None
        self._repo = AuthRepository(session)

    def verify_access_token(self, token: str) -> User:
        """Verify a Supabase JWT signature and claims, then resolve/sync the User profile."""
        if not token:
            raise UnauthorizedError("Missing bearer token.")

        payload = self._decode_and_verify(token)

        role = str(payload.get("role", ""))
        if role == "service_role":
            raise ForbiddenError(
                "Supabase service_role keys cannot be used as user authentication tokens.",
                code="forbidden_service_role",
            )

        sub = payload.get("sub")
        if not sub:
            raise UnauthorizedError("JWT missing 'sub' claim.")
        try:
            user_id = uuid.UUID(str(sub))
        except ValueError as exc:
            raise UnauthorizedError("Invalid user identifier in JWT.") from exc

        email = str(payload.get("email") or "").strip().lower()
        if not email:
            raise UnauthorizedError("JWT missing 'email' claim.")

        user_meta = payload.get("user_metadata")
        meta = user_meta if isinstance(user_meta, dict) else {}
        display_name = str(
            meta.get("full_name") or meta.get("name") or email.split("@")[0]
        ).strip()[:200]
        avatar_url = meta.get("avatar_url") or meta.get("picture")
        avatar_str = str(avatar_url) if isinstance(avatar_url, str) and avatar_url else None

        return self._sync_user_profile(
            user_id=user_id,
            email=email,
            name=display_name or "Mind User",
            avatar_url=avatar_str,
        )

    def _decode_and_verify(self, token: str) -> dict[str, Any]:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise UnauthorizedError("Malformed JWT header.") from exc

        alg = str(header.get("alg", ""))
        expected_iss = f"{self._supabase_url}/auth/v1" if self._supabase_url else None
        decode_kwargs: dict[str, Any] = {
            "audience": "authenticated",
            "options": {"require": ["exp", "sub"]},
        }
        if expected_iss:
            decode_kwargs["issuer"] = expected_iss

        try:
            if alg == "HS256":
                if not self._jwt_secret:
                    raise ProviderError(
                        "SUPABASE_JWT_SECRET is required to verify HS256 Supabase tokens.",
                        code="provider_unavailable",
                    )
                return dict(
                    jwt.decode(
                        token,
                        self._jwt_secret,
                        algorithms=["HS256"],
                        **decode_kwargs,
                    )
                )

            if alg in {"ES256", "RS256"}:
                if not self._supabase_url:
                    raise ProviderError(
                        "SUPABASE_URL is required to fetch JWKS for asymmetric token verification.",
                        code="provider_unavailable",
                    )
                signing_key = _get_jwks_client(self._supabase_url).get_signing_key_from_jwt(
                    token
                )
                return dict(
                    jwt.decode(
                        token,
                        signing_key.key,
                        algorithms=[alg],
                        **decode_kwargs,
                    )
                )

            raise UnauthorizedError(f"Unsupported JWT signing algorithm: {alg}")
        except jwt.ExpiredSignatureError as exc:
            raise UnauthorizedError("Supabase session expired.") from exc
        except jwt.PyJWTError as exc:
            raise UnauthorizedError(f"Invalid Supabase token: {exc}") from exc

    def _sync_user_profile(
        self,
        *,
        user_id: uuid.UUID,
        email: str,
        name: str,
        avatar_url: str | None,
    ) -> User:
        """Idempotently create or update the Mind user profile linked to Supabase Auth."""
        now = datetime.now(UTC)
        user = self._repo.get_user_by_id(user_id)
        if user is None:
            user = self._repo.get_user_by_email(email)
        if user is None:
            user = User(
                id=user_id,
                email=email,
                name=name,
                password_hash="",
                avatar_url=avatar_url,
                is_active=True,
                last_login_at=now,
            )
            self._session.add(user)
            self._session.commit()
            self._session.refresh(user)
            return user

        if not user.is_active:
            raise UnauthorizedError("Account is inactive.")

        user.name = name or user.name
        if avatar_url:
            user.avatar_url = avatar_url
        user.last_login_at = now
        self._session.commit()
        self._session.refresh(user)
        return user

    def authenticate_credentials(
        self, *, email: str, password: str, remember: bool = False
    ) -> AuthResult:
        raise ProviderError(
            "Use Supabase client signInWithPassword or OAuth and send Bearer JWT.",
            code="provider_unavailable",
        )
