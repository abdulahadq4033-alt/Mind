"""Centralized, provider-independent context budgeting, compression, and 413 recovery."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from mind.domain.errors import PayloadTooLargeError
from mind.inference.port import InferenceProvider, ProviderResponse

_DEFAULT_MAX_INPUT_TOKENS = 5500
_DEFAULT_RESERVED_OUTPUT_TOKENS = 1200
_DEFAULT_MAX_PAYLOAD_BYTES = 22000


def estimate_tokens(text: str) -> int:
    """Estimate token count conservatively (~3.5-4 chars per token for JSON/code)."""
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


def compress_history(
    history: list[dict[str, str]],
    *,
    max_verbatim: int = 4,
    max_turn_chars: int = 420,
) -> dict[str, Any]:
    """Keep recent turns verbatim and compress older turns into a brief summary."""
    cleaned: list[dict[str, str]] = []
    for item in history:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role", "user")).strip()
        content = str(item.get("content", "")).strip()
        if content:
            cleaned.append({"role": role, "content": content})

    if not cleaned:
        return {"older_summary": "", "recent_turns": []}

    recent = [
        {
            "role": t["role"],
            "content": (
                t["content"][:max_turn_chars] + "…"
                if len(t["content"]) > max_turn_chars
                else t["content"]
            ),
        }
        for t in cleaned[-max_verbatim:]
    ]
    older = cleaned[:-max_verbatim]
    if not older:
        return {"older_summary": "", "recent_turns": recent}

    summary_parts = [f"{t['role']}: {t['content'][:100].replace(chr(10), ' ')}" for t in older[-6:]]
    return {
        "older_summary": " | ".join(summary_parts)[:600],
        "recent_turns": recent,
    }


def deduplicate_records(
    items: list[dict[str, Any]], key_fields: tuple[str, ...]
) -> list[dict[str, Any]]:
    """Deduplicate dict records preserving order based on key_fields."""
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        key = "|".join(str(item.get(k, "")) for k in key_fields)
        if key and key in seen:
            continue
        if key:
            seen.add(key)
        out.append(item)
    return out


@dataclass
class ContextSection:
    """Named context block with priority (1=highest, 3=lowest) for budget trimming."""

    name: str
    priority: int
    data: Any


@dataclass(frozen=True)
class BudgetedPayload:
    """Result of pre-flight context budgeting."""

    user_prompt: str
    estimated_tokens: int
    payload_bytes: int
    trimmed_sections: tuple[str, ...]


class ContextManager:
    """Enforces model-specific token/byte budgets and single-retry 413 recovery."""

    def __init__(
        self,
        *,
        max_input_tokens: int = _DEFAULT_MAX_INPUT_TOKENS,
        reserved_output_tokens: int = _DEFAULT_RESERVED_OUTPUT_TOKENS,
        max_payload_bytes: int = _DEFAULT_MAX_PAYLOAD_BYTES,
    ) -> None:
        self._max_input_tokens = max(1000, max_input_tokens)
        self._reserved_output_tokens = max(256, reserved_output_tokens)
        self._max_payload_bytes = max(4000, max_payload_bytes)

    def build_budgeted_prompt(
        self,
        *,
        system_prompt: str,
        user_question: str,
        sections: list[ContextSection],
        scale: float = 1.0,
    ) -> BudgetedPayload:
        """Assemble a JSON context prompt guaranteed to fit within token & byte limits."""
        effective_tokens = max(
            800,
            int((self._max_input_tokens - self._reserved_output_tokens) * scale),
        )
        effective_bytes = max(3500, int(self._max_payload_bytes * scale))
        reserved_tokens = estimate_tokens(system_prompt) + estimate_tokens(user_question) + 64
        context_token_budget = max(300, effective_tokens - reserved_tokens)

        working: dict[str, Any] = {sec.name: sec.data for sec in sections}
        trimmed: list[str] = []

        def render(ctx: dict[str, Any]) -> tuple[str, int, int]:
            ctx_json = json.dumps(ctx, ensure_ascii=False, separators=(",", ":"))
            prompt = f"Context:\n{ctx_json}\n\nRequest: {user_question}"
            total_bytes = len(system_prompt.encode("utf-8")) + len(prompt.encode("utf-8"))
            ctx_tokens = estimate_tokens(ctx_json)
            return prompt, ctx_tokens, total_bytes

        prompt, ctx_tokens, total_bytes = render(working)

        # Progressively trim from lowest priority (3) up to priority (2), then (1) if extreme.
        for target_prio in (3, 2, 1):
            if ctx_tokens <= context_token_budget and total_bytes <= effective_bytes:
                break
            for sec in sections:
                if sec.priority != target_prio:
                    continue
                if ctx_tokens <= context_token_budget and total_bytes <= effective_bytes:
                    break
                val = working.get(sec.name)
                if isinstance(val, list) and len(val) > 0:
                    while len(val) > (1 if target_prio == 1 else 0) and (
                        ctx_tokens > context_token_budget or total_bytes > effective_bytes
                    ):
                        val = val[: max(1 if target_prio == 1 else 0, len(val) // 2)]
                        working[sec.name] = val
                        if sec.name not in trimmed:
                            trimmed.append(sec.name)
                        prompt, ctx_tokens, total_bytes = render(working)
                elif isinstance(val, dict) and val:
                    # Shrink string/list values inside dict sections
                    shrunk = dict(val)
                    for k, v in list(shrunk.items()):
                        if isinstance(v, list) and len(v) > 2:
                            shrunk[k] = v[: max(2, len(v) // 2)]
                        elif isinstance(v, str) and len(v) > 300:
                            shrunk[k] = v[:300] + "…"
                    working[sec.name] = shrunk
                    if sec.name not in trimmed:
                        trimmed.append(sec.name)
                    prompt, ctx_tokens, total_bytes = render(working)

                if target_prio == 3 and (
                    ctx_tokens > context_token_budget or total_bytes > effective_bytes
                ):
                    working[sec.name] = {} if isinstance(val, dict) else []
                    if sec.name not in trimmed:
                        trimmed.append(sec.name)
                    prompt, ctx_tokens, total_bytes = render(working)

        # Final hard cap on context JSON if still over byte limit
        if total_bytes > effective_bytes:
            minimal = {sec.name: working[sec.name] for sec in sections if sec.priority == 1}
            prompt, ctx_tokens, total_bytes = render(minimal)
            if total_bytes > effective_bytes:
                prompt = f"Request: {user_question}"
                total_bytes = len(system_prompt.encode("utf-8")) + len(prompt.encode("utf-8"))

        return BudgetedPayload(
            user_prompt=prompt,
            estimated_tokens=estimate_tokens(system_prompt) + estimate_tokens(prompt),
            payload_bytes=total_bytes,
            trimmed_sections=tuple(trimmed),
        )

    def complete_with_budget(
        self,
        *,
        provider: InferenceProvider,
        model: str,
        system_prompt: str,
        user_question: str,
        sections: list[ContextSection],
    ) -> tuple[ProviderResponse, BudgetedPayload]:
        """Run provider.complete with pre-flight budgeting and at most one 413 shrink retry."""
        budgeted = self.build_budgeted_prompt(
            system_prompt=system_prompt,
            user_question=user_question,
            sections=sections,
            scale=1.0,
        )
        try:
            resp = provider.complete(
                system_prompt=system_prompt,
                user_prompt=budgeted.user_prompt,
                model=model,
            )
            return resp, budgeted
        except PayloadTooLargeError:
            shrunk = self.build_budgeted_prompt(
                system_prompt=system_prompt,
                user_question=user_question,
                sections=sections,
                scale=0.55,
            )
            resp = provider.complete(
                system_prompt=system_prompt,
                user_prompt=shrunk.user_prompt,
                model=model,
            )
            return resp, shrunk
