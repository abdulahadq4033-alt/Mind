"""Provider-independent inference port and data types."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Any, Protocol


class TaskType(StrEnum):
    """Supported inference task types across planning and lightweight helpers."""

    REQUIREMENTS = "requirements"
    SYSTEM_ARCHITECTURE = "system_architecture"
    DATABASE = "database"
    API = "api"
    SECURITY = "security"
    FRONTEND_UX = "frontend_ux"
    INFRASTRUCTURE = "infrastructure"
    TASK_PLANNING = "task_planning"
    VALIDATION = "validation"
    CLASSIFICATION = "classification"
    EXTRACTION = "extraction"
    SUMMARY = "summary"


class ProviderTarget(StrEnum):
    """Configured inference backend targets."""

    GROQ = "groq"
    LOCAL = "local"


@dataclass(frozen=True)
class InferenceMetrics:
    """Telemetry recorded per inference call (never contains secrets or full prompts)."""

    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    latency_ms: int
    repaired: bool = False


@dataclass(frozen=True)
class ProviderResponse:
    """Raw completion response from a provider adapter."""

    content: str
    model: str
    input_tokens: int
    output_tokens: int


class InferenceProvider(Protocol):
    """Provider-independent interface for chat-completion style JSON generation."""

    def complete(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        model: str,
    ) -> ProviderResponse:
        """Execute a completion call and return raw content plus token usage."""
        ...


def build_default_routing_table() -> dict[TaskType, ProviderTarget]:
    """Return static task-to-provider routing per INFERENCE_ARCHITECTURE.md."""
    return {
        TaskType.REQUIREMENTS: ProviderTarget.GROQ,
        TaskType.SYSTEM_ARCHITECTURE: ProviderTarget.GROQ,
        TaskType.DATABASE: ProviderTarget.GROQ,
        TaskType.API: ProviderTarget.GROQ,
        TaskType.SECURITY: ProviderTarget.GROQ,
        TaskType.FRONTEND_UX: ProviderTarget.GROQ,
        TaskType.INFRASTRUCTURE: ProviderTarget.GROQ,
        TaskType.TASK_PLANNING: ProviderTarget.GROQ,
        TaskType.VALIDATION: ProviderTarget.GROQ,
        TaskType.CLASSIFICATION: ProviderTarget.LOCAL,
        TaskType.EXTRACTION: ProviderTarget.LOCAL,
        TaskType.SUMMARY: ProviderTarget.LOCAL,
    }


def extract_json_object(raw: str) -> Any:
    """Parse JSON from a model response, stripping optional markdown fences."""
    import json

    cleaned = raw.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if len(lines) >= 3 and lines[-1].strip().startswith("```"):
            cleaned = "\n".join(lines[1:-1]).strip()
    return json.loads(cleaned)
