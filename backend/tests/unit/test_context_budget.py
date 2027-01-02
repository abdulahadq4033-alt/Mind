"""Unit tests for centralized ContextManager, 413 retry, and adapter error mapping."""

from __future__ import annotations

from unittest.mock import MagicMock

import httpx
import pytest

from mind.domain.errors import PayloadTooLargeError, ProviderError
from mind.inference.adapters import OpenAICompatibleAdapter
from mind.inference.context_budget import (
    ContextManager,
    ContextSection,
    compress_history,
    deduplicate_records,
)
from mind.inference.port import ProviderResponse


def test_context_manager_enforces_budget_and_preserves_priority_1() -> None:
    """Oversized Priority 2/3 sections are trimmed while Priority 1 selection stays intact."""
    mgr = ContextManager(
        max_input_tokens=1200,
        reserved_output_tokens=300,
        max_payload_bytes=3800,
    )
    huge_nodes = [{"id": f"n-{i}", "name": f"Service {i}", "desc": "x" * 200} for i in range(60)]
    long_history = [{"role": "user", "content": f"Turn {i}: " + ("y" * 300)} for i in range(12)]
    sections = [
        ContextSection(
            name="selected_elements", priority=1, data=[{"id": "sel-1", "name": "UsersTable"}]
        ),
        ContextSection(name="architecture_nodes", priority=2, data=huge_nodes),
        ContextSection(
            name="conversation_history", priority=3, data=compress_history(long_history)
        ),
    ]

    budgeted = mgr.build_budgeted_prompt(
        system_prompt="You are Mind.",
        user_question="Explain UsersTable.",
        sections=sections,
    )
    assert budgeted.payload_bytes <= 3800
    assert "UsersTable" in budgeted.user_prompt
    assert "Explain UsersTable." in budgeted.user_prompt
    assert len(budgeted.trimmed_sections) >= 1


def test_deduplicate_and_compress_history() -> None:
    """Deduplication removes repeated IDs and history compression keeps recent turns."""
    deduped = deduplicate_records(
        [{"id": "a", "v": 1}, {"id": "a", "v": 2}, {"id": "b", "v": 3}],
        ("id",),
    )
    assert [d["id"] for d in deduped] == ["a", "b"]

    compressed = compress_history(
        [{"role": "user", "content": f"msg {i}"} for i in range(8)],
        max_verbatim=3,
    )
    assert len(compressed["recent_turns"]) == 3
    assert "msg 0" in compressed["older_summary"]


def test_complete_with_budget_retries_once_on_413() -> None:
    """On HTTP 413, ContextManager shrinks context and retries at most once."""
    provider = MagicMock()
    provider.complete.side_effect = [
        PayloadTooLargeError("too large"),
        ProviderResponse(content='{"answer":"ok"}', model="m", input_tokens=10, output_tokens=5),
    ]
    mgr = ContextManager(max_input_tokens=3000, reserved_output_tokens=500, max_payload_bytes=12000)
    resp, shrunk = mgr.complete_with_budget(
        provider=provider,
        model="m",
        system_prompt="Sys",
        user_question="Question?",
        sections=[
            ContextSection(name="selected", priority=1, data=[{"id": "1"}]),
            ContextSection(name="nodes", priority=2, data=[{"id": str(i)} for i in range(40)]),
        ],
    )
    assert resp.content == '{"answer":"ok"}'
    assert provider.complete.call_count == 2
    assert shrunk.payload_bytes <= 12000


def test_adapter_maps_413_401_500_and_timeout_distinctly() -> None:
    """OpenAICompatibleAdapter surfaces distinct typed errors for 413, 401, 500, timeout."""

    def _adapter_with_resp(status_code: int) -> OpenAICompatibleAdapter:
        client = MagicMock(spec=httpx.Client)
        resp = MagicMock(spec=httpx.Response)
        resp.status_code = status_code
        client.post.return_value = resp
        return OpenAICompatibleAdapter(
            base_url="https://api.groq.com/openai/v1",
            api_key="k",
            timeout_seconds=5.0,
            max_retries=0,
            client=client,
        )

    with pytest.raises(PayloadTooLargeError):
        _adapter_with_resp(413).complete(system_prompt="s", user_prompt="u", model="m")

    with pytest.raises(ProviderError, match="credentials"):
        _adapter_with_resp(401).complete(system_prompt="s", user_prompt="u", model="m")

    with pytest.raises(ProviderError, match="server error"):
        _adapter_with_resp(502).complete(system_prompt="s", user_prompt="u", model="m")

    timeout_client = MagicMock(spec=httpx.Client)
    timeout_client.post.side_effect = httpx.ReadTimeout("timed out")
    adapter = OpenAICompatibleAdapter(
        base_url="https://api.groq.com/openai/v1",
        api_key="k",
        timeout_seconds=5.0,
        max_retries=0,
        client=timeout_client,
    )
    with pytest.raises(ProviderError, match="timed out"):
        adapter.complete(system_prompt="s", user_prompt="u", model="m")
