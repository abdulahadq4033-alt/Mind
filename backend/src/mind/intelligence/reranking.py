"""Cross-Encoder reranking service with lazy initialization, batching, and CPU fallback."""

from __future__ import annotations

import logging
import time
from threading import Lock
from typing import Any

from mind.config import get_settings
from mind.intelligence.embeddings import resolve_device

logger = logging.getLogger("mind.intelligence.reranking")

_RERANK_LOCK = Lock()
_RERANKER_CACHE: dict[tuple[str, str], Any] = {}


class CrossEncoderReranker:
    """Reranks semantic retrieval candidates using a Cross-Encoder model."""

    def __init__(
        self,
        *,
        model_name: str | None = None,
        device: str | None = None,
        enabled: bool | None = None,
    ) -> None:
        settings = get_settings()
        self.enabled = settings.mind_reranker_enabled if enabled is None else enabled
        self.model_name = model_name or settings.mind_reranker_model
        self.device = resolve_device(device or settings.mind_inference_device)
        self._last_error: str | None = None

    @property
    def status(self) -> dict[str, Any]:
        """Return reranker status without forcing model download."""
        return {
            "enabled": self.enabled,
            "model": self.model_name,
            "device": self.device,
            "loaded": (self.model_name, self.device) in _RERANKER_CACHE,
            "error": self._last_error,
        }

    def _get_model(self) -> Any:
        key = (self.model_name, self.device)
        with _RERANK_LOCK:
            model = _RERANKER_CACHE.get(key)
            if model is not None:
                return model
            from sentence_transformers import CrossEncoder

            model = CrossEncoder(self.model_name, device=self.device)
            _RERANKER_CACHE[key] = model
            self._last_error = None
            return model

    def rerank(
        self,
        query: str,
        candidates: list[dict[str, Any]],
        *,
        top_k: int = 10,
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        """Score and sort candidates; gracefully degrades to original order on failure."""
        if not candidates or not self.enabled:
            return candidates[:top_k], {"reranked": False, "latency_ms": 0.0}

        started = time.perf_counter()
        try:
            model = self._get_model()
            pairs = [(query, str(c.get("content", ""))) for c in candidates]
            scores = model.predict(pairs, show_progress_bar=False)
            scored = []
            for item, score in zip(candidates, scores, strict=True):
                copy = dict(item)
                copy["rerank_score"] = float(score)
                scored.append(copy)
            scored.sort(key=lambda x: x["rerank_score"], reverse=True)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            return scored[:top_k], {"reranked": True, "latency_ms": round(elapsed_ms, 2)}
        except Exception as exc:
            self._last_error = str(exc)
            logger.warning("Cross-encoder reranking unavailable; returning base order: %s", exc)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            return candidates[:top_k], {
                "reranked": False,
                "latency_ms": round(elapsed_ms, 2),
                "error": str(exc),
            }
