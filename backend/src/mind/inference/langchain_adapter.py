"""LangChain chat-model adapter sitting behind Mind's InferenceProvider port."""

from __future__ import annotations

from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.prompts import ChatPromptTemplate

from mind.domain.errors import ProviderError, RateLimitError
from mind.inference.port import ProviderResponse


class LangChainChatAdapter:
    """Adapter wrapping a LangChain BaseChatModel behind Mind's InferenceProvider."""

    def __init__(self, chat_model: BaseChatModel, *, model_name: str) -> None:
        self._model = chat_model
        self._model_name = model_name

    @classmethod
    def for_groq(
        cls,
        *,
        api_key: str,
        model: str,
        timeout_seconds: float = 30.0,
        max_retries: int = 2,
    ) -> LangChainChatAdapter:
        """Construct a LangChainChatAdapter backed by ChatGroq."""
        from langchain_groq import ChatGroq
        from pydantic import SecretStr

        groq_model = ChatGroq(
            api_key=SecretStr(api_key),
            model=model,
            temperature=0.1,
            timeout=timeout_seconds,
            max_retries=max_retries,
        )
        return cls(groq_model, model_name=model)

    def complete(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        model: str,
    ) -> ProviderResponse:
        """Invoke the LangChain chat model and map output to ProviderResponse."""
        prompt = ChatPromptTemplate.from_messages(
            [
                ("system", "{system_prompt}"),
                ("human", "{user_prompt}"),
            ]
        )
        chain = prompt | self._model
        try:
            msg: Any = chain.invoke({"system_prompt": system_prompt, "user_prompt": user_prompt})
        except Exception as exc:
            err_text = str(exc).lower()
            if "429" in err_text or "rate" in err_text:
                raise RateLimitError(
                    "LangChain provider rate limit exceeded.",
                    details={"error": str(exc)},
                ) from exc
            raise ProviderError(
                f"LangChain provider invocation failed: {exc.__class__.__name__}.",
            ) from exc

        if isinstance(msg, AIMessage):
            content = msg.text if hasattr(msg, "text") else str(msg.content)
            usage: dict[str, Any] = dict(msg.usage_metadata or {})
            in_tok = int(usage.get("input_tokens", 0))
            out_tok = int(usage.get("output_tokens", 0))
            used_model = str(msg.response_metadata.get("model_name", self._model_name or model))
        else:
            content = str(msg)
            in_tok = 0
            out_tok = 0
            used_model = self._model_name or model

        return ProviderResponse(
            content=content,
            model=used_model,
            input_tokens=in_tok,
            output_tokens=out_tok,
        )
