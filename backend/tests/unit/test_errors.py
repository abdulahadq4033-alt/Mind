"""Unit tests for typed domain errors and pagination cursor parsing."""

import uuid

import pytest

from mind.api.schemas import parse_cursor
from mind.domain.errors import NotFoundError, ValidationFailedError


def test_not_found_error_defaults() -> None:
    """NotFoundError carries default code and optional details."""
    err = NotFoundError("Missing item", details={"id": "123"})
    assert err.code == "not_found"
    assert err.message == "Missing item"
    assert err.details == {"id": "123"}


def test_parse_cursor_valid_and_invalid() -> None:
    """parse_cursor accepts None or UUID strings and rejects malformed values."""
    assert parse_cursor(None) is None
    raw = str(uuid.uuid4())
    assert parse_cursor(raw) == uuid.UUID(raw)

    with pytest.raises(ValidationFailedError):
        parse_cursor("not-a-uuid")
