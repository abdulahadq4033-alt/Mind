"""Unit tests for UI/UX directed-multigraph flow analysis."""

from __future__ import annotations

import uuid
from unittest.mock import MagicMock

from sqlalchemy.orm import Session

from mind.repositories.models import UiFlowGraphModel
from mind.services.flows import FlowGraphService


def test_flow_graph_supports_cyclic_and_acyclic_multigraph_analysis() -> None:
    """Directed multigraph analysis handles intentional cycles, dead ends, and unreachable pages."""
    flow_id = uuid.uuid4()
    project_id = uuid.uuid4()
    workspace_id = uuid.uuid4()

    record = UiFlowGraphModel(
        id=flow_id,
        project_id=project_id,
        name="Auth & Checkout Flow",
        graph_payload={
            "nodes": [
                {"id": "home", "category": "page", "name": "Home"},
                {"id": "login", "category": "auth", "name": "Login"},
                {"id": "checkout", "category": "page", "name": "Checkout"},
                {"id": "orphan", "category": "page", "name": "Orphan Page"},
            ],
            "edges": [
                {"sourceId": "home", "targetId": "login", "transitionType": "auth"},
                {"sourceId": "login", "targetId": "home", "transitionType": "back"},
                {"sourceId": "home", "targetId": "checkout", "transitionType": "navigate"},
            ],
        },
    )

    session = MagicMock(spec=Session)
    svc = FlowGraphService(session)
    svc.get_flow = MagicMock(return_value=record)  # type: ignore[method-assign]

    result = svc.analyze_flow(
        workspace_id=workspace_id,
        project_id=project_id,
        flow_id=flow_id,
    )

    assert result["node_count"] == 4
    assert result["edge_count"] == 3
    assert result["is_cyclic"] is True
    assert result["cycle_count"] == 1
    assert result["non_intentional_cycles"] == []
    assert "checkout" in result["dead_end_node_ids"]
    assert "orphan" in result["unreachable_page_ids"]
