"""Typed domain errors mapped at API/MCP/CLI boundaries."""

from __future__ import annotations

from typing import Any


class MindError(Exception):
    """Base class for all typed domain and application errors."""

    code: str = "internal_error"

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        if code is not None:
            self.code = code
        self.details: dict[str, Any] = details or {}


class NotFoundError(MindError):
    """Requested resource does not exist in the allowed scope."""

    code = "not_found"


class ValidationFailedError(MindError):
    """Input or domain invariant failed validation."""

    code = "validation_failed"


class StaleRevisionError(MindError):
    """Operation targeted an outdated project revision."""

    code = "stale_revision"


class InvalidStateError(MindError):
    """Entity state transition is not permitted."""

    code = "invalid_state"


class ConflictError(MindError):
    """Operation conflicts with existing state or uniqueness rules."""

    code = "conflict"


class ForbiddenError(MindError):
    """Actor is not permitted to perform the requested action."""

    code = "forbidden"


class UnauthorizedError(MindError):
    """Authentication is required or credentials/session are invalid."""

    code = "unauthorized"


class ProviderError(MindError):
    """External or local inference provider failed or is unconfigured."""

    code = "provider_unavailable"


class RateLimitError(ProviderError):
    """Inference provider returned HTTP 429 rate limit."""

    code = "rate_limited"


class PayloadTooLargeError(ProviderError):
    """Inference request exceeded provider payload or token limit (HTTP 413)."""

    code = "payload_too_large"
