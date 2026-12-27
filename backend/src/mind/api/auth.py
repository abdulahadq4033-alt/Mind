"""Authentication REST endpoints under /api/v1/auth."""

from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field

from mind.api.deps import (
    CSRF_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    CurrentUser,
    DbSession,
)
from mind.config import get_settings
from mind.services.auth import AuthService

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    """Request payload for user registration."""

    name: str = Field(min_length=1, max_length=200)
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=256)
    remember: bool = True


class LoginRequest(BaseModel):
    """Request payload for user login."""

    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)
    remember: bool = False


class UpdateProfileRequest(BaseModel):
    """Request payload for updating the authenticated user's profile."""

    name: str = Field(min_length=1, max_length=200)


class UserResponse(BaseModel):
    """Public user representation (never includes password_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    created_at: datetime


def _set_auth_cookies(response: Response, *, raw_token: str, expires_at: datetime) -> None:
    is_prod = get_settings().environment.lower() == "production"
    max_age = max(int((expires_at - datetime.now(UTC)).total_seconds()), 60)
    csrf_token = secrets.token_urlsafe(24)

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=is_prod,
        samesite="lax",
        max_age=max_age,
        path="/",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=is_prod,
        samesite="lax",
        max_age=max_age,
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    response.delete_cookie(key=CSRF_COOKIE_NAME, path="/")


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    response: Response,
    session: DbSession,
) -> UserResponse:
    """Register a new user and set an HttpOnly session cookie."""
    user, raw_token, expires_at = AuthService(session).register(
        email=payload.email,
        name=payload.name,
        password=payload.password,
        remember=payload.remember,
    )
    _set_auth_cookies(response, raw_token=raw_token, expires_at=expires_at)
    return UserResponse.model_validate(user)


@router.post("/login", response_model=UserResponse)
def login(
    payload: LoginRequest,
    response: Response,
    session: DbSession,
) -> UserResponse:
    """Authenticate with email and password and set an HttpOnly session cookie."""
    user, raw_token, expires_at = AuthService(session).login(
        email=payload.email,
        password=payload.password,
        remember=payload.remember,
    )
    _set_auth_cookies(response, raw_token=raw_token, expires_at=expires_at)
    return UserResponse.model_validate(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def logout(
    request: Request,
    session: DbSession,
) -> Response:
    """Invalidate the current session and clear cookies."""
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    AuthService(session).logout(raw_token)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_auth_cookies(response)
    return response


@router.get("/me", response_model=UserResponse)
def me(current_user: CurrentUser) -> UserResponse:
    """Return the currently authenticated user."""
    return UserResponse.model_validate(current_user)


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: UpdateProfileRequest,
    current_user: CurrentUser,
    session: DbSession,
) -> UserResponse:
    """Update the currently authenticated user's profile."""
    updated = AuthService(session).update_profile(current_user, name=payload.name)
    return UserResponse.model_validate(updated)
