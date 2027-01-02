"""Unit tests for deterministic source-preserving document chunking."""

from __future__ import annotations

import pytest

from mind.ingestion.chunking import chunk_document


def test_chunk_document_preserves_heading_path_and_line_ranges() -> None:
    markdown = (
        "# Security\n"
        "- Require OAuth login\n"
        "- Rotate signing keys\n"
        "\n"
        "## Tokens\n"
        "Use short-lived JWT access tokens.\n"
    )
    chunks = chunk_document(markdown, chunk_size=200)
    assert len(chunks) >= 2
    assert chunks[0].section == "Security"
    assert "Require OAuth login" in chunks[0].content
    assert chunks[0].line_start == 1
    assert chunks[0].line_end >= 2
    token_chunk = next(chunk for chunk in chunks if "short-lived JWT" in chunk.content)
    assert token_chunk.section == "Security > Tokens"
    assert token_chunk.line_start == 5
    assert token_chunk.char_start < token_chunk.char_end


def test_chunk_document_is_deterministic_and_splits_long_lines() -> None:
    paragraph = " ".join(f"Sentence {index} about retrieval provenance." for index in range(30))
    markdown = f"# Long Section\n{paragraph}"
    first = chunk_document(markdown, chunk_size=240)
    second = chunk_document(markdown, chunk_size=240)
    assert first == second
    assert len(first) > 1
    assert all(len(chunk.content) <= 260 for chunk in first)
    assert all(chunk.section.startswith("Long Section") for chunk in first)
    assert [chunk.index for chunk in first] == list(range(len(first)))


def test_chunk_document_bounds_max_chunks_and_validates_inputs() -> None:
    markdown = "\n\n".join(f"Paragraph {index} with enough content to flush." for index in range(12))
    chunks = chunk_document(markdown, chunk_size=140, max_chunks=3)
    assert len(chunks) == 3
    assert chunks[-1].index == 2

    assert chunk_document("   \n") == []
    with pytest.raises(ValueError):
        chunk_document("# Title\ntext", chunk_size=100)
