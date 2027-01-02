"""Deterministic document chunking that preserves source location metadata."""

from __future__ import annotations

import re
from dataclasses import dataclass

_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*\S)\s*$")
_WHITESPACE_RE = re.compile(r"[ \t]+")


@dataclass(frozen=True)
class DocumentChunk:
    """One bounded slice of a document with heading and line provenance."""

    index: int
    section: str
    content: str
    char_start: int
    char_end: int
    line_start: int
    line_end: int


def _split_long_line(line: str, limit: int) -> list[str]:
    if len(line) <= limit:
        return [line]
    pieces: list[str] = []
    remaining = line
    while len(remaining) > limit:
        window = remaining[:limit]
        cut = max(window.rfind(". "), window.rfind("; "), window.rfind(", "))
        if cut < limit // 3:
            cut = window.rfind(" ")
        if cut < limit // 3:
            cut = limit
        else:
            cut += 1
        pieces.append(remaining[:cut].strip())
        remaining = remaining[cut:].strip()
    if remaining:
        pieces.append(remaining)
    return pieces


def chunk_document(
    markdown: str,
    *,
    chunk_size: int = 1200,
    max_chunks: int = 200,
) -> list[DocumentChunk]:
    """Split Markdown into bounded chunks with heading path and line ranges.

    Chunking is deterministic and never drops content silently unless ``max_chunks``
    is reached. Headings remain attached to the first chunk of their section so
    retrieved excerpts can be attributed back to a document location.
    """
    if chunk_size < 120:
        raise ValueError("chunk_size must be at least 120 characters.")
    text = (markdown or "").replace("\r\n", "\n").replace("\r", "\n")
    if not text.strip():
        return []

    lines = text.split("\n")
    chunks: list[DocumentChunk] = []
    headings: list[str] = []

    current_lines: list[str] = []
    current_start_line = 1
    current_end_line = 1
    current_section = "Document"
    current_chars = 0

    def section_label() -> str:
        return " > ".join(headings[-3:]) if headings else "Document"

    def flush(*, next_line: int) -> None:
        nonlocal current_lines, current_start_line, current_end_line, current_section, current_chars
        if not current_lines:
            return
        raw = "\n".join(current_lines).strip()
        if not raw:
            current_lines = []
            current_chars = 0
            return
        start_offset = 0
        for preceding_line in lines[: current_start_line - 1]:
            start_offset += len(preceding_line) + 1
        end_offset = min(len(text), start_offset + len(raw) + 1)
        if len(chunks) < max_chunks:
            chunks.append(
                DocumentChunk(
                    index=len(chunks),
                    section=current_section,
                    content=raw,
                    char_start=start_offset,
                    char_end=end_offset,
                    line_start=current_start_line,
                    line_end=max(current_start_line, current_end_line),
                )
            )
        current_lines = []
        current_chars = 0
        current_start_line = next_line
        current_end_line = next_line

    for line_no, raw_line in enumerate(lines, start=1):
        line = _WHITESPACE_RE.sub(" ", raw_line.rstrip())
        heading_match = _HEADING_RE.match(line)
        if heading_match:
            flush(next_line=line_no)
            level = len(heading_match.group(1))
            heading_text = heading_match.group(2).strip()[:160]
            headings = headings[: max(0, level - 1)]
            headings.append(heading_text)
            current_section = section_label()
            current_start_line = line_no
            current_end_line = line_no
            current_lines.append(line)
            current_chars = len(line)
            continue

        if not line.strip():
            # Preserve paragraph breaks inside a chunk without growing unbounded.
            if current_lines and current_lines[-1] != "":
                current_lines.append("")
                current_chars += 1
            continue

        pieces = _split_long_line(line, max(200, chunk_size - 80))
        for piece in pieces:
            if not piece:
                continue
            if current_lines and current_chars + len(piece) + 1 > chunk_size:
                previous_section = current_section
                flush(next_line=line_no)
                current_section = previous_section
            if not current_lines:
                current_start_line = line_no
                current_section = section_label()
            current_lines.append(piece)
            current_end_line = line_no
            current_chars += len(piece) + 1
            if len(chunks) >= max_chunks:
                break
        if len(chunks) >= max_chunks:
            break

    flush(next_line=len(lines))
    return chunks
