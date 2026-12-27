"""HTTP adapters for Groq and local OpenAI-compatible inference endpoints."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

import httpx

from mind.config import Settings
from mind.domain.errors import PayloadTooLargeError, ProviderError, RateLimitError
from mind.inference.port import InferenceProvider, ProviderResponse, ProviderTarget


class OpenAICompatibleAdapter:
    """HTTP adapter for Groq and local Ollama/llama.cpp OpenAI-compatible APIs."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str | None,
        timeout_seconds: float,
        max_retries: int,
        client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout = timeout_seconds
        self._max_retries = max_retries
        self._client = client
        self._sleep = sleep_fn

    def complete(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        model: str,
    ) -> ProviderResponse:
        """Call /chat/completions with timeout and bounded 429 retry-after handling."""
        headers: dict[str, str] = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        payload: dict[str, Any] = {
            "model": model,
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }

        url = f"{self._base_url}/chat/completions"
        attempts = 0
        while True:
            try:
                if self._client is not None:
                    resp = self._client.post(url, json=payload, headers=headers)
                else:
                    with httpx.Client(timeout=self._timeout) as owned_client:
                        resp = owned_client.post(url, json=payload, headers=headers)
            except httpx.TimeoutException as exc:
                raise ProviderError(
                    "Inference provider timed out before responding.",
                    code="provider_timeout",
                ) from exc
            except httpx.HTTPError as exc:
                raise ProviderError(
                    f"Inference provider request failed: {exc.__class__.__name__}.",
                    code="provider_network_error",
                ) from exc

            if resp.status_code == 413:
                raise PayloadTooLargeError(
                    "Inference request exceeded the provider payload limit (HTTP 413).",
                    details={"status_code": 413},
                )

            if resp.status_code in (401, 403):
                raise ProviderError(
                    "Inference provider rejected the configured API credentials.",
                    code="provider_auth_failed",
                    details={"status_code": resp.status_code},
                )

            if resp.status_code == 429:
                if attempts >= self._max_retries:
                    raise RateLimitError(
                        "Inference provider rate limit exceeded.",
                        details={"retries": attempts},
                    )
                retry_after = float(resp.headers.get("retry-after", "1"))
                self._sleep(max(0.0, min(retry_after, 30.0)))
                attempts += 1
                continue

            if resp.status_code >= 500:
                raise ProviderError(
                    f"Inference provider server error (HTTP {resp.status_code}).",
                    code="provider_server_error",
                    details={"status_code": resp.status_code},
                )

            if resp.status_code >= 400:
                raise ProviderError(
                    f"Inference provider returned HTTP {resp.status_code}.",
                    details={"status_code": resp.status_code},
                )

            data = resp.json()
            try:
                content = str(data["choices"][0]["message"]["content"])
                usage = data.get("usage") or {}
                in_tok = int(usage.get("prompt_tokens", 0))
                out_tok = int(usage.get("completion_tokens", 0))
                used_model = str(data.get("model", model))
            except (KeyError, IndexError, TypeError, ValueError) as exc:
                raise ProviderError("Malformed response from inference provider.") from exc

            return ProviderResponse(
                content=content,
                model=used_model,
                input_tokens=in_tok,
                output_tokens=out_tok,
            )


def build_configured_providers(settings: Settings) -> dict[ProviderTarget, InferenceProvider]:
    """Build adapters only for providers configured in Settings."""
    providers: dict[ProviderTarget, InferenceProvider] = {}
    if settings.groq_api_key:
        providers[ProviderTarget.GROQ] = OpenAICompatibleAdapter(
            base_url=settings.groq_base_url,
            api_key=settings.groq_api_key,
            timeout_seconds=settings.inference_timeout_seconds,
            max_retries=settings.inference_max_retries,
        )
    if settings.local_model_url:
        providers[ProviderTarget.LOCAL] = OpenAICompatibleAdapter(
            base_url=settings.local_model_url,
            api_key=None,
            timeout_seconds=settings.inference_timeout_seconds,
            max_retries=settings.inference_max_retries,
        )
    return providers
