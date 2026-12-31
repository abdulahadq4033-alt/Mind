"""Managed SentenceTransformer embedding service with lazy caching and CPU support."""

from __future__ import annotations

import logging
from threading import Lock
from typing import Any

from mind.config import get_settings

logger = logging.getLogger("mind.intelligence.embeddings")

_MODEL_LOCK = Lock()
_EMBEDDER_CACHE: dict[tuple[str, str], Any] = {}


def resolve_device(configured: str) -> str:
    """Resolve 'auto' to 'cuda' if available, else 'cpu'."""
    if configured != "auto":
        return configured
    try:
        import torch

        return "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        return "cpu"


class EmbeddingService:
    """Lazy-loaded, cached embedding generator using sentence-transformers."""

    def __init__(
        self,
        *,
        model_name: str | None = None,
        device: str | None = None,
        cache_dir: str | None = None,
    ) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.mind_embedding_model
        self.device = resolve_device(device or settings.mind_inference_device)
        self.cache_dir = cache_dir if cache_dir is not None else settings.mind_model_cache_dir
        self.batch_size = settings.mind_indexing_batch_size
        self._last_error: str | None = None

    @property
    def status(self) -> dict[str, Any]:
        """Return initialization status without forcing a model download."""
        loaded = (self.model_name, self.device) in _EMBEDDER_CACHE
        return {
            "model": self.model_name,
            "device": self.device,
            "loaded": loaded,
            "error": self._last_error,
        }

    def _get_model(self) -> Any:
        key = (self.model_name, self.device)
        with _MODEL_LOCK:
            model = _EMBEDDER_CACHE.get(key)
            if model is not None:
                return model
            try:
                from sentence_transformers import SentenceTransformer

                kwargs: dict[str, Any] = {"device": self.device}
                if self.cache_dir:
                    kwargs["cache_folder"] = self.cache_dir
                model = SentenceTransformer(self.model_name, **kwargs)
                _EMBEDDER_CACHE[key] = model
                self._last_error = None
                return model
            except Exception as exc:
                self._last_error = str(exc)
                logger.warning("Failed to load embedding model %s: %s", self.model_name, exc)
                raise RuntimeError(f"Embedding model '{self.model_name}' unavailable: {exc}") from exc

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Encode texts into L2-normalized embedding vectors in batches."""
        if not texts:
            return []
        model = self._get_model()
        vectors = model.encode(
            texts,
            batch_size=self.batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return [vec.tolist() for vec in vectors]
