"""FastAPI dependency providers."""

from __future__ import annotations

import hmac
import uuid
from collections.abc import Generator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session, sessionmaker

from mind.config import get_settings
from mind.domain.errors import ForbiddenError
from mind.repositories.models import User, Workspace
from mind.services.auth import AuthService
from mind.services.auth_provider import SupabaseAuthProvider
from mind.services.workspaces import WorkspaceService

SESSION_COOKIE_NAME = "mind_session"
CSRF_COOKIE_NAME = "mind_csrf"
CSRF_HEADER_NAME = "x-csrf-token"
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def get_db_session(request: Request) -> Generator[Session, None, None]:
    """Yield a SQLAlchemy Session from app.state.session_factory."""
    factory: sessionmaker[Session] = request.app.state.session_factory
    with factory() as session:
        yield session


DbSession = Annotated[Session, Depends(get_db_session)]


def get_current_user(request: Request, session: DbSession) -> User:
    """Authenticate via Supabase Bearer JWT or HttpOnly session cookie with CSRF."""
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        settings = get_settings()
        return SupabaseAuthProvider(
            session,
            supabase_url=settings.supabase_url,
            jwt_secret=settings.supabase_jwt_secret,
        ).verify_access_token(token)

    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    user = AuthService(session).get_user_by_session_token(raw_token)

    if request.method.upper() not in _SAFE_METHODS:
        csrf_cookie = request.cookies.get(CSRF_COOKIE_NAME)
        csrf_header = request.headers.get(CSRF_HEADER_NAME)
        if (
            not csrf_cookie
            or not csrf_header
            or not hmac.compare_digest(csrf_cookie, csrf_header)
        ):
            raise ForbiddenError("CSRF validation failed.", code="csrf_invalid")

    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_owned_workspace(
    workspace_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> Workspace:
    """FastAPI dependency ensuring the authenticated user owns the target workspace."""
    return WorkspaceService(session).get_workspace(workspace_id, owner_id=current_user.id)
