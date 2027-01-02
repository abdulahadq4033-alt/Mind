"""Extensible research boundary for future Graph Neural Network (GNN) integration.

PyTorch Geometric is intentionally NOT a required dependency until sufficient
labeled graph telemetry justifies learned node/edge representations.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(frozen=True)
class GnnNodeEmbedding:
    """Learned structural representation for a software module node."""

    node_key: str
    embedding: list[float]
    model_version: str


class GraphNeuralNetworkAdapter(Protocol):
    """Stable interface for future PyTorch Geometric / GNN models."""

    def is_available(self) -> bool:
        """Return True only when a trained GNN checkpoint is loaded."""
        ...

    def encode_graph(
        self,
        *,
        nodes: list[dict[str, Any]],
        edges: list[dict[str, str]],
    ) -> list[GnnNodeEmbedding]:
        """Encode project topology into learned node embeddings."""
        ...


class UnconfiguredGnnAdapter:
    """Default no-op adapter communicating that GNN inference is not yet trained."""

    def is_available(self) -> bool:
        return False

    def encode_graph(
        self,
        *,
        nodes: list[dict[str, Any]],
        edges: list[dict[str, str]],
    ) -> list[GnnNodeEmbedding]:
        return []
