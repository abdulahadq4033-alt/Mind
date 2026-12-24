"""Unit tests for inference routing, HTTP 429 retry-after, and schema repair."""

from __future__ import annotations

import json

import httpx
import pytest
from pydantic import BaseModel

from mind.config import Settings
from mind.domain.errors import ProviderError, RateLimitError, ValidationFailedError
from mind.inference.adapters import OpenAICompatibleAdapter
from mind.inference.pipeline import InferencePipeline
from mind.inference.port import ProviderResponse, ProviderTarget, TaskType
from mind.inference.routing import StaticRouter


class _SampleOut(BaseModel):
    summary: str
    count: int


class _FakeProvider:
    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)
        self.calls = 0

    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        content = self._responses[self.calls]
        self.calls += 1
        return ProviderResponse(content=content, model=model, input_tokens=10, output_tokens=5)


def test_static_router_never_silently_downgrades() -> None:
    """Planning tasks require Groq and never fall back to local when Groq is unconfigured."""
    local_only = _FakeProvider(['{"summary": "ok", "count": 1}'])
    router = StaticRouter(
        settings=Settings(),
        providers={ProviderTarget.LOCAL: local_only},
    )

    # Local task succeeds.
    route_local = router.resolve(TaskType.SUMMARY)
    assert route_local.target == ProviderTarget.LOCAL

    # Planning task must fail rather than downgrade to local.
    with pytest.raises(ProviderError):
        router.resolve(TaskType.SYSTEM_ARCHITECTURE)


def test_pipeline_schema_repair_retry() -> None:
    """Pipeline performs one repair retry on schema failure and accumulates tokens."""
    fake = _FakeProvider(
        [
            '{"summary": "missing count"}',
            '{"summary": "fixed", "count": 2}',
        ]
    )
    router = StaticRouter(settings=Settings(), providers={ProviderTarget.GROQ: fake})
    pipeline = InferencePipeline(router)

    result, metrics = pipeline.generate(
        task_type=TaskType.REQUIREMENTS,
        output_schema=_SampleOut,
        input_data={"topic": "auth"},
    )
    assert result == _SampleOut(summary="fixed", count=2)
    assert metrics.repaired is True
    assert metrics.input_tokens == 20
    assert metrics.output_tokens == 10
    assert fake.calls == 2

    # Second failure raises ValidationFailedError.
    always_bad = _FakeProvider(["not json", "still bad"])
    bad_router = StaticRouter(settings=Settings(), providers={ProviderTarget.GROQ: always_bad})
    with pytest.raises(ValidationFailedError):
        InferencePipeline(bad_router).generate(
            task_type=TaskType.REQUIREMENTS,
            output_schema=_SampleOut,
            input_data={"topic": "auth"},
        )


def test_adapter_honours_429_retry_after() -> None:
    """HTTP 429 honours retry-after header up to max_retries."""
    attempts = 0
    slept: list[float] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            return httpx.Response(429, headers={"retry-after": "2"})
        return httpx.Response(
            200,
            json={
                "model": "llama-3.3-70b-versatile",
                "choices": [{"message": {"content": json.dumps({"summary": "ok", "count": 1})}}],
                "usage": {"prompt_tokens": 12, "completion_tokens": 4},
            },
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    adapter = OpenAICompatibleAdapter(
        base_url="https://api.groq.com/openai/v1",
        api_key="test-key",
        timeout_seconds=5.0,
        max_retries=2,
        client=client,
        sleep_fn=slept.append,
    )
    resp = adapter.complete(system_prompt="sys", user_prompt="usr", model="m")
    assert slept == [2.0]
    assert resp.input_tokens == 12

    # Exceeding max_retries raises RateLimitError.
    always_429 = httpx.Client(
        transport=httpx.MockTransport(lambda _r: httpx.Response(429, headers={"retry-after": "1"}))
    )
    limited = OpenAICompatibleAdapter(
        base_url="https://api.groq.com/openai/v1",
        api_key="test-key",
        timeout_seconds=5.0,
        max_retries=1,
        client=always_429,
        sleep_fn=lambda _s: None,
    )
    with pytest.raises(RateLimitError):
        limited.complete(system_prompt="sys", user_prompt="usr", model="m")
