"""Convert project documents (Markdown, HTML, text, PDF, Office) into bounded Markdown."""

from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass
from pathlib import Path

from markitdown import MarkItDown

from mind.domain.errors import ValidationFailedError


@dataclass(frozen=True)
class IngestedDocument:
    """Bounded Markdown output produced from an uploaded project document."""

    filename: str
    markdown: str
    char_count: int
    truncated: bool


def convert_document_to_markdown(
    *,
    filename: str,
    content_bytes: bytes,
    max_chars: int = 3000,
) -> IngestedDocument:
    """Convert raw document bytes to bounded Markdown using Microsoft MarkItDown."""
    cleaned_name = filename.strip()
    if not cleaned_name:
        raise ValidationFailedError("filename must not be blank.")
    if not content_bytes:
        raise ValidationFailedError("Document content must not be empty.")
    if max_chars < 100 or max_chars > 50000:
        raise ValidationFailedError("max_chars must be between 100 and 50000.")

    ext = Path(cleaned_name).suffix.lower() or ".txt"
    if ext in {".docx", ".xlsx", ".pptx"} and not zipfile.is_zipfile(io.BytesIO(content_bytes)):
        raise ValidationFailedError(
            f"Failed to convert document '{cleaned_name}': invalid Office archive."
        )
    if ext == ".pdf" and not content_bytes.lstrip().startswith(b"%PDF-"):
        raise ValidationFailedError(
            f"Failed to convert document '{cleaned_name}': invalid PDF header."
        )
    converter = MarkItDown()
    try:
        result = converter.convert_stream(io.BytesIO(content_bytes), file_extension=ext)
        text = (result.text_content or "").strip()
    except Exception as exc:
        raise ValidationFailedError(
            f"Failed to convert document '{cleaned_name}': {exc.__class__.__name__}.",
        ) from exc

    if not text:
        raise ValidationFailedError(f"Document '{cleaned_name}' produced empty text.")

    truncated = len(text) > max_chars
    bounded = text[:max_chars]
    return IngestedDocument(
        filename=cleaned_name,
        markdown=bounded,
        char_count=len(bounded),
        truncated=truncated,
    )
