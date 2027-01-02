"""Repository for User and UserSession persistence."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from mind.repositories.models import User, UserSession


class AuthRepository:
    """Data-access helpers for users and server-side sessions."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_user_by_email(self, email: str) -> User | None:
        """Fetch a user by normalized lowercase email."""
        stmt = select(User).where(User.email == email)
        return self._session.scalar(stmt)

    def get_user_by_id(self, user_id: uuid.UUID) -> User | None:
        """Fetch a user by primary key."""
        return self._session.get(User, user_id)

    def create_user(self, *, email: str, name: str, password_hash: str) -> User:
        """Persist a new User row."""
        user = User(email=email, name=name, password_hash=password_hash, is_active=True)
        self._session.add(user)
        self._session.flush()
        self._session.refresh(user)
        return user

    def update_user_name(self, user: User, *, name: str) -> User:
        """Update the user's display name."""
        user.name = name
        self._session.flush()
        self._session.refresh(user)
        return user

    def create_session(
        self,
        *,
        user_id: uuid.UUID,
        token_hash: str,
        expires_at: datetime,
    ) -> UserSession:
        """Persist a new UserSession row."""
        record = UserSession(user_id=user_id, token_hash=token_hash, expires_at=expires_at)
        self._session.add(record)
        self._session.flush()
        self._session.refresh(record)
        return record

    def get_session_by_token_hash(self, token_hash: str) -> UserSession | None:
        """Fetch a session by SHA-256 token hash."""
        stmt = select(UserSession).where(UserSession.token_hash == token_hash)
        return self._session.scalar(stmt)

    def delete_session_by_token_hash(self, token_hash: str) -> None:
        """Delete a session matching the given token hash."""
        stmt = delete(UserSession).where(UserSession.token_hash == token_hash)
        self._session.execute(stmt)
        self._session.flush()

    def delete_expired_sessions(self, *, now: datetime) -> None:
        """Remove expired sessions."""
        stmt = delete(UserSession).where(UserSession.expires_at <= now)
        self._session.execute(stmt)
        self._session.flush()
