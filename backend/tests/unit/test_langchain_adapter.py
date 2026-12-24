"""Unit tests for LangChainChatAdapter behind InferenceProvider."""

from __future__ import annotations

import json

import pytest
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

from mind.config import Settings
from mind.domain.errors import ProviderError, RateLimitError
from mind.inference.langchain_adapter import LangChainChatAdapter
from mind.inference.pipeline import InferencePipeline
from mind.inference.port import ProviderTarget, TaskType
from mind.inference.routing import StaticRouter
from mind.planning.capabilities import CapabilityOutput


def test_langchain_adapter_with_fake_chat_model() -> None:
    """LangChainChatAdapter integrates cleanly behind StaticRouter & InferencePipeline."""
    payload = {
        "summary": "Added requirement",
        "operations": [
            {
                "op": "create_node",
                "key": "REQ-LC-1",
                "type": "requirement",
                "title": "LangChain requirement",
            }
        ],
    }
    fake_llm = GenericFakeChatModel(
        messages=iter(
            [
                AIMessage(
                    content=json.dumps(payload),
                    usage_metadata={"input_tokens": 15, "output_tokens": 25, "total_tokens": 40},
                    response_metadata={"model_name": "llama-3.3-70b-versatile"},
                )
            ]
        )
    )
    adapter = LangChainChatAdapter(fake_llm, model_name="llama-3.3-70b-versatile")
    router = StaticRouter(settings=Settings(), providers={ProviderTarget.GROQ: adapter})

    result, metrics = InferencePipeline(router).generate(
        task_type=TaskType.REQUIREMENTS,
        output_schema=CapabilityOutput,
        input_data={"instruction": "Add requirement"},
    )
    assert result.summary == "Added requirement"
    assert metrics.input_tokens == 15
    assert metrics.output_tokens == 25
    assert metrics.model == "llama-3.3-70b-versatile"


def test_langchain_adapter_maps_errors() -> None:
    """Rate limit and generic provider errors map to RateLimitError / ProviderError."""

    class _RateLimitModel(GenericFakeChatModel):
        def _generate(self, messages: object, **kwargs: object) -> object:  # type: ignore[override]
            raise RuntimeError("HTTP 429 rate limit exceeded")

    class _BrokenModel(GenericFakeChatModel):
        def _generate(self, messages: object, **kwargs: object) -> object:  # type: ignore[override]
            raise RuntimeError("Connection reset")

    with pytest.raises(RateLimitError):
        LangChainChatAdapter(_RateLimitModel(messages=iter([])), model_name="m").complete(
            system_prompt="s", user_prompt="u", model="m"
        )

    with pytest.raises(ProviderError):
        LangChainChatAdapter(_BrokenModel(messages=iter([])), model_name="m").complete(
            system_prompt="s", user_prompt="u", model="m"
        )
