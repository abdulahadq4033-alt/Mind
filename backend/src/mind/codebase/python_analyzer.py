"""Grimp-backed Python import graph extraction and component drift detection."""

from __future__ import annotations

from dataclasses import dataclass

import grimp

from mind.domain.graph import EdgeType, NodeType
from mind.domain.proposals import NodeState
from mind.domain.verification import DriftItem


@dataclass(frozen=True)
class CodebaseDependencyGraph:
    """Extracted Python modules and direct module-to-module import edges."""

    package_name: str
    modules: set[str]
    dependencies: set[tuple[str, str]]  # (importer, imported)


def analyze_python_package(package_name: str) -> CodebaseDependencyGraph:
    """Build a Grimp import graph for an installed/importable Python package."""
    graph = grimp.build_graph(package_name)
    modules = set(graph.modules)
    deps: set[tuple[str, str]] = set()
    for mod in sorted(modules):
        for imported in sorted(graph.find_modules_directly_imported_by(mod)):
            if imported in modules:
                deps.add((mod, imported))
    return CodebaseDependencyGraph(
        package_name=package_name,
        modules=modules,
        dependencies=deps,
    )


def detect_codebase_drift(
    *,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
    codebase: CodebaseDependencyGraph,
) -> list[DriftItem]:
    """Compare approved component nodes/edges against live Python import dependencies."""
    drift: list[DriftItem] = []
    module_by_key: dict[str, str] = {}
    key_by_module: dict[str, str] = {}

    for node in sorted(nodes_by_key.values(), key=lambda n: n.key):
        if node.type != NodeType.COMPONENT or node.status == "retired":
            continue
        mod_name = str(node.data.get("module") or "").strip()
        if not mod_name:
            continue
        module_by_key[node.key] = mod_name
        key_by_module[mod_name] = node.key
        if mod_name not in codebase.modules:
            drift.append(
                DriftItem(
                    kind="missing_module",
                    node_key=node.key,
                    target=mod_name,
                    detail="Approved component module does not exist in Python package.",
                )
            )

    declared_deps: set[tuple[str, str]] = set()
    for src_key, tgt_key, raw_type in edges:
        if raw_type == EdgeType.DEPENDS_ON.value:
            if src_key in module_by_key and tgt_key in module_by_key:
                declared_deps.add((module_by_key[src_key], module_by_key[tgt_key]))

    # Check direct or submodule imports between mapped component prefixes.
    for importer, imported in sorted(codebase.dependencies):
        src_comp = _match_component_prefix(importer, key_by_module)
        tgt_comp = _match_component_prefix(imported, key_by_module)
        if src_comp is None or tgt_comp is None or src_comp == tgt_comp:
            continue
        if (src_comp, tgt_comp) not in declared_deps:
            drift.append(
                DriftItem(
                    kind="undocumented_dependency",
                    node_key=key_by_module[src_comp],
                    target=f"{src_comp} -> {tgt_comp}",
                    detail="Live Python import between mapped components lacks depends_on edge.",
                )
            )

    return drift


def _match_component_prefix(module_name: str, key_by_module: dict[str, str]) -> str | None:
    best: str | None = None
    for prefix in key_by_module:
        if module_name == prefix or module_name.startswith(f"{prefix}."):
            if best is None or len(prefix) > len(best):
                best = prefix
    return best
