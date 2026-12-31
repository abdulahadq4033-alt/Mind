"""Hybrid semantic + keyword retrieval service with optional Cross-Encoder reranking."""

from __future__ import annotations

import math
import re
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.intelligence.embeddings import EmbeddingService
from mind.intelligence.reranking import CrossEncoderReranker
from mind.repositories.models import CodeChunk
from mind.repositories.projects import ProjectRepository


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Compute cosine similarity between two equal-length float vectors."""
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


class SemanticRetrievalService:
    """Project-isolated semantic and hybrid code retrieval."""

    def __init__(
        self,
        session: Session,
        *,
        embedder: EmbeddingService | None = None,
        reranker: CrossEncoderReranker | None = None,
        embed_fn: Callable[[list[str]], list[list[float]]] | None = None,
    ) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._embedder = embedder or EmbeddingService()
        self._reranker = reranker or CrossEncoderReranker()
        self._embed_fn = embed_fn

    def _encode_query(self, query: str) -> list[float]:
        if self._embed_fn is not None:
            vecs = self._embed_fn([query])
            return vecs[0] if vecs else []
        try:
            vecs = self._embedder.embed_texts([query])
            return vecs[0] if vecs else []
        except Exception:
            return []

    def search(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        query: str,
        top_k: int = 10,
        language: str | None = None,
        file_prefix: str | None = None,
        use_reranker: bool = True,
    ) -> dict[str, Any]:
        """Retrieve relevant code chunks for query within project_id."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        if not query.strip():
            raise ValidationFailedError("Search query must not be empty.")

        stmt = select(CodeChunk).where(CodeChunk.project_id == project_id)
        if language:
            stmt = stmt.where(CodeChunk.language == language)
        if file_prefix:
            stmt = stmt.where(CodeChunk.file_path.startswith(file_prefix))
        chunks = list(self._session.scalars(stmt))

        query_vec = self._encode_query(query)
        terms = [t.lower() for t in re.split(r"\W+", query) if len(t) >= 2]

        scored: list[dict[str, Any]] = []
        for chunk in chunks:
            sem_score = cosine_similarity(query_vec, list(chunk.embedding)) if query_vec else 0.0
            haystack = f"{chunk.file_path} {chunk.symbol_name or ''} {chunk.content}".lower()
            kw_hits = sum(1 for t in terms if t in haystack)
            kw_score = kw_hits / max(len(terms), 1)
            combined = (0.7 * sem_score + 0.3 * kw_score) if query_vec else kw_score
            if combined <= 0.0 and not query_vec:
                continue
            scored.append(
                {
                    "chunk_id": str(chunk.id),
                    "file_path": chunk.file_path,
                    "language": chunk.language,
                    "symbol_name": chunk.symbol_name,
                    "symbol_kind": chunk.symbol_kind,
                    "start_line": chunk.start_line,
                    "end_line": chunk.end_line,
                    "content": chunk.content,
                    "semantic_score": round(sem_score, 4),
                    "keyword_score": round(kw_score, 4),
                    "score": round(combined, 4),
                }
            )

        scored.sort(key=lambda item: item["score"], reverse=True)
        candidates = scored[: max(top_k * 3, 20)]
        rerank_meta: dict[str, Any] = {"reranked": False, "latency_ms": 0.0}
        if use_reranker and candidates:
            results, rerank_meta = self._reranker.rerank(query, candidates, top_k=top_k)
        else:
            results = candidates[:top_k]

        return {
            "project_id": str(project_id),
            "query": query,
            "total_indexed_chunks": len(chunks),
            "results": results,
            "reranking": rerank_meta,
        }
