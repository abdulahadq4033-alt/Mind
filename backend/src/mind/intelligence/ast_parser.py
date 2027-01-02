"""Multi-language AST parser and structural code chunker powered by Tree-sitter."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

EXTENSION_TO_LANGUAGE: dict[str, str] = {
    ".py": "python",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".java": "java",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".hpp": "cpp",
    ".go": "go",
    ".rs": "rust",
    ".sql": "sql",
    ".json": "json",
    ".yml": "yaml",
    ".yaml": "yaml",
}

_SYMBOL_NODE_TYPES: dict[str, str] = {
    "function_definition": "function",
    "function_declaration": "function",
    "method_definition": "method",
    "method_declaration": "method",
    "class_definition": "class",
    "class_declaration": "class",
    "interface_declaration": "interface",
    "struct_item": "struct",
    "impl_item": "impl",
}

_IMPORT_NODE_TYPES: set[str] = {
    "import_statement",
    "import_from_statement",
    "import_declaration",
    "use_declaration",
    "preproc_include",
}


@dataclass(frozen=True)
class ParsedSymbol:
    """Extracted symbol (function, class, method, etc.) with line range."""

    name: str
    kind: str
    start_line: int
    end_line: int


@dataclass(frozen=True)
class ParsedChunk:
    """Structurally meaningful code chunk for embedding and retrieval."""

    symbol_name: str | None
    symbol_kind: str
    start_line: int
    end_line: int
    content: str


@dataclass(frozen=True)
class ParsedFileResult:
    """Complete AST extraction result for one source file."""

    language: str
    line_count: int
    imports: list[str] = field(default_factory=list)
    symbols: list[ParsedSymbol] = field(default_factory=list)
    chunks: list[ParsedChunk] = field(default_factory=list)


def detect_language(file_path: str | Path) -> str | None:
    """Return supported language name for file_path, or None if unsupported."""
    return EXTENSION_TO_LANGUAGE.get(Path(file_path).suffix.lower())


def _extract_identifier(node: Any, source_bytes: bytes) -> str | None:
    for child in getattr(node, "children", []):
        if child.type in {"identifier", "type_identifier", "property_identifier", "name"}:
            return source_bytes[child.start_byte : child.end_byte].decode("utf-8", errors="replace")
    return None


def parse_source_code(file_path: str | Path, content: str) -> ParsedFileResult:
    """Parse source code with Tree-sitter and extract imports, symbols, and structural chunks."""
    language = detect_language(file_path) or "text"
    lines = content.splitlines()
    line_count = len(lines)
    if not content.strip():
        return ParsedFileResult(language=language, line_count=line_count)

    imports: list[str] = []
    symbols: list[ParsedSymbol] = []
    chunks: list[ParsedChunk] = []

    try:
        from tree_sitter import Parser
        from tree_sitter_language_pack import get_language

        parser = Parser(get_language(language))  # type: ignore[arg-type]
        source_bytes = content.encode("utf-8")
        tree = parser.parse(source_bytes)
        root = tree.root_node

        stack = [root]
        while stack:
            node = stack.pop()
            ntype = node.type
            if ntype in _IMPORT_NODE_TYPES:
                raw_imp = source_bytes[node.start_byte : node.end_byte].decode(
                    "utf-8", errors="replace"
                ).strip()
                if raw_imp:
                    imports.append(raw_imp[:200])
            elif ntype in _SYMBOL_NODE_TYPES:
                kind = _SYMBOL_NODE_TYPES[ntype]
                name = _extract_identifier(node, source_bytes) or kind
                start_line = node.start_point[0] + 1
                end_line = node.end_point[0] + 1
                symbols.append(
                    ParsedSymbol(name=name, kind=kind, start_line=start_line, end_line=end_line)
                )
                snippet = source_bytes[node.start_byte : node.end_byte].decode(
                    "utf-8", errors="replace"
                )
                if snippet.strip():
                    chunks.append(
                        ParsedChunk(
                            symbol_name=name,
                            symbol_kind=kind,
                            start_line=start_line,
                            end_line=end_line,
                            content=snippet[:4000],
                        )
                    )
                continue
            for child in reversed(getattr(node, "children", [])):
                stack.append(child)
    except Exception:
        # Fallback to module-level chunking if grammar is unavailable for a file type.
        pass

    if not chunks:
        # Create bounded line-window chunks so every file is searchable.
        window = 80
        for start in range(0, max(line_count, 1), window):
            end = min(start + window, line_count)
            segment = "\n".join(lines[start:end]).strip()
            if segment:
                chunks.append(
                    ParsedChunk(
                        symbol_name=Path(file_path).name,
                        symbol_kind="module",
                        start_line=start + 1,
                        end_line=max(end, start + 1),
                        content=segment[:4000],
                    )
                )

    return ParsedFileResult(
        language=language,
        line_count=line_count,
        imports=imports,
        symbols=symbols,
        chunks=chunks,
    )
