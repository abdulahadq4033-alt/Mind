# Codebase Intelligence & Document Ingestion

## 1. Codebase Intelligence
- **Tree-sitter (`tree-sitter/tree-sitter`, MIT)**: Fast incremental AST parsing for Python and TypeScript to extract classes, functions, routes, and imports without running a full compiler.
- **Tach (`tach-org/tach`, MIT)**: Enforces Mind's own modular-monolith boundaries (`api -> services -> domain`, `repositories -> domain`) in CI via `tach.toml`.
- **Grimp (`python-grimp/grimp`, BSD-2-Clause)**: Programmatic Python import graph analysis to detect undeclared cross-module dependencies and compare code structure against `component` nodes.
- **Serena (`oraios/serena`, GPL-3.0-or-later; `solidlsp` MIT)**: Already active as an external dev MCP for coding agents; not embedded as a Python library due to GPL-3.0 licensing.
- **SCIP (`sourcegraph/scip`, Apache-2.0)**: Deferred to future cross-language symbol indexing when multi-repo precision is required.

### Incremental Drift Detection Path
1. **Current (`T5-001`)**: OpenAPI paths vs. `api_contract` nodes; PostgreSQL `inspect` vs. `data_entity` nodes.
2. **Next**: Python module/import graph (`grimp` + `tach`) vs. `component` nodes and `depends_on` edges.
3. **Later**: Tree-sitter route/model extraction for Python + TypeScript/Next.js projects.

## 2. Document Ingestion (`markitdown` / `docling`)
- **Primary**: [Microsoft MarkItDown](https://github.com/microsoft/markitdown) (MIT) to convert Markdown, PDFs, and specs into clean Markdown text.
- **Optional (heavy PDFs)**: [Docling](https://github.com/docling-project/docling) (MIT) only when complex table/layout extraction is needed.
- **Storage**: Extracted chunks/facts are stored in PostgreSQL and turned into `pending` `ChangeProposal`s via the Planning Agent — **no vector database** (`A-08` preserved).
