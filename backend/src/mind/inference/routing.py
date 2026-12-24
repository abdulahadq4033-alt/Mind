"""Static task-to-provider router (never silently downgrades planning tasks)."""

from __future__ import annotations

from dataclasses import dataclass

from mind.config import Settings
from mind.domain.errors import ProviderError
from mind.inference.port import (
    InferenceProvider,
    ProviderTarget,
    TaskType,
    build_default_routing_table,
)


@dataclass(frozen=True)
class RouteSelection:
    """Resolved provider adapter and model name for a task."""

    target: ProviderTarget
    provider: InferenceProvider
    model: str


class StaticRouter:
    """Resolve the configured provider and model for each TaskType."""

    def __init__(
        self,
        *,
        settings: Settings,
        providers: dict[ProviderTarget, InferenceProvider],
    ) -> None:
        self._settings = settings
        self._providers = providers
        self._table = build_default_routing_table()

    def resolve(self, task_type: TaskType) -> RouteSelection:
        """Return the configured provider for task_type; never silently downgrade."""
        target = self._table[task_type]
        provider = self._providers.get(target)
        if provider is None:
            raise ProviderError(
                f"Required inference provider '{target.value}' is not configured.",
                details={"task_type": task_type.value, "provider": target.value},
            )
        model = (
            self._settings.groq_model
            if target == ProviderTarget.GROQ
            else self._settings.local_model_name
        )
        return RouteSelection(target=target, provider=provider, model=model)
