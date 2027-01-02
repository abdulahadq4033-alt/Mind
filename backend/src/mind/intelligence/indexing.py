"""Incremental repository indexing service with secret/path-traversal protection."""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.intelligence.ast_parser import detect_language, parse_source_code
from mind.intelligence.embeddings import EmbeddingService
from mind.repositories.models import CodeChunk, IndexedFile
from mind.repositories.projects import ProjectRepository

IGNORED_DIRS: frozenset[str] = frozenset(
    {
        ".git",
        ".hg",
        ".svn",
        "node_modules",
        ".venv",
        "venv",
        "__pycache__",
        ".mypy_cache",
        ".pytest_cache",
        ".ruff_cache",
        ".next",
        "dist",
        "build",
        "coverage",
    }
)

IGNORED_FILE_PATTERNS: tuple[str, ...] = (
    ".env",
    ".env.local",
    ".env.production",
    "id_rsa",
    "id_ed25519",
)

MAX_FILE_BYTES = 512 * 1024


def _is_ignored(rel_path: Path) -> bool:
    for part in rel_path.parts:
        if part in IGNORED_DIRS:
            return True
    name = rel_path.name.lower()
    if name in IGNORED_FILE_PATTERNS or name.startswith(".env.") or name.endswith((".pem", ".key")):
        return True
    return False


def _load_gitignore_names(root: Path) -> set[str]:
    gitignore = root / ".gitignore"
    if not gitignore.is_file():
        return set()
    names: set[str] = set()
    try:
        for line in gitignore.read_text(encoding="utf-8", errors="ignore").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "*" in stripped:
                continue
            names.add(stripped.strip("/"))
    except OSError:
        return set()
    return names


class RepositoryIndexer:
    """Discovers, AST-parses, chunks, and incrementally indexes project source files."""

    def __init__(
        self,
        session: Session,
        *,
        embedder: EmbeddingService | None = None,
        embed_fn: Callable[[list[str]], list[list[float]]] | None = None,
    ) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._embedder = embedder or EmbeddingService()
        self._embed_fn = embed_fn

    def _encode(self, texts: list[str]) -> list[list[float]]:
        if self._embed_fn is not None:
            return self._embed_fn(texts)
        try:
            return self._embedder.embed_texts(texts)
        except Exception:
            # Allow AST/keyword indexing to succeed even if model weights are offline.
            return [[] for _ in texts]

    def index_directory(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        root_path: str | Path,
        full_reindex: bool = False,
    ) -> dict[str, Any]:
        """Incrementally index supported source files under root_path for project_id."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        root = Path(root_path).resolve()
        if not root.is_dir():
            raise ValidationFailedError(
                f"Repository path does not exist or is not a directory: {root_path}"
            )

        gitignore_names = _load_gitignore_names(root)
        existing_rows = list(
            self._session.scalars(select(IndexedFile).where(IndexedFile.project_id == project_id))
        )
        existing_by_path = {row.file_path: row for row in existing_rows}

        discovered: dict[str, Path] = {}
        for path in root.rglob("*"):
            if not path.is_file():
                continue
            try:
                resolved = path.resolve()
                rel = resolved.relative_to(root)
            except ValueError:
                continue
            if _is_ignored(rel) or any(part in gitignore_names for part in rel.parts):
                continue
            if detect_language(rel) is None:
                continue
            try:
                if resolved.stat().st_size > MAX_FILE_BYTES:
                    continue
            except OSError:
                continue
            discovered[rel.as_posix()] = resolved

        deleted_count = 0
        for rel_path, row in list(existing_by_path.items()):
            if full_reindex or rel_path not in discovered:
                self._session.delete(row)
                deleted_count += 1
        self._session.flush()
        if full_reindex:
            existing_by_path.clear()

        indexed_count = 0
        skipped_count = 0
        chunk_count = 0

        for rel_path, abs_path in sorted(discovered.items()):
            try:
                text = abs_path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
            existing = existing_by_path.get(rel_path)
            if existing is not None and existing.content_hash == content_hash:
                skipped_count += 1
                continue

            if existing is not None:
                self._session.delete(existing)
                self._session.flush()

            parsed = parse_source_code(rel_path, text)
            indexed_file = IndexedFile(
                project_id=project_id,
                file_path=rel_path,
                language=parsed.language,
                content_hash=content_hash,
                imports=parsed.imports,
                symbols=[
                    {
                        "name": s.name,
                        "kind": s.kind,
                        "start_line": s.start_line,
                        "end_line": s.end_line,
                    }
                    for s in parsed.symbols
                ],
                line_count=parsed.line_count,
            )
            self._session.add(indexed_file)
            self._session.flush()

            chunk_texts = [c.content for c in parsed.chunks]
            vectors = self._encode(chunk_texts) if chunk_texts else []
            for chunk, vec in zip(parsed.chunks, vectors, strict=True):
                self._session.add(
                    CodeChunk(
                        project_id=project_id,
                        indexed_file_id=indexed_file.id,
                        file_path=rel_path,
                        language=parsed.language,
                        symbol_name=chunk.symbol_name,
                        symbol_kind=chunk.symbol_kind,
                        start_line=chunk.start_line,
                        end_line=chunk.end_line,
                        content=chunk.content,
                        embedding=vec,
                    )
                )
                chunk_count += 1
            indexed_count += 1

        self._session.commit()
        return {
            "project_id": str(project_id),
            "indexed_files": indexed_count,
            "unchanged_files": skipped_count,
            "deleted_files": deleted_count,
            "chunks_created": chunk_count,
        }

    def get_status(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> dict[str, Any]:
        """Return indexing summary for a project."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        files = list(
            self._session.scalars(select(IndexedFile).where(IndexedFile.project_id == project_id))
        )
        chunks = list(
            self._session.scalars(select(CodeChunk.id).where(CodeChunk.project_id == project_id))
        )
        languages = sorted({f.language for f in files})
        return {
            "project_id": str(project_id),
            "indexed_file_count": len(files),
            "chunk_count": len(chunks),
            "languages": languages,
            "embedding_status": self._embedder.status,
        }
