"""Unit tests for documentation extraction, sanitization, and impact computation."""

from __future__ import annotations

import uuid

from mind.config import Settings
from mind.inference.port import ProviderResponse, ProviderTarget
from mind.inference.routing import StaticRouter
from mind.repositories.models import Edge, Node, Project
from mind.services.documentation import (
    _compute_impact,
    _deterministic_extract,
    _sanitize_extracted,
    _try_llm_extract,
)


class _FakeProvider:
    def __init__(self, content: str) -> None:
        self.content = content

    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        assert "untrusted data" in system_prompt
        assert model
        return ProviderResponse(content=self.content, model=model, input_tokens=10, output_tokens=5)


def _project(workspace_state: dict | None = None) -> Project:
    return Project(
        id=uuid.uuid4(),
        workspace_id=uuid.uuid4(),
        name="Doc Unit Project",
        workspace_state=workspace_state or {},
    )


def test_deterministic_extract_tags_source_confirmed_and_redacts_secrets() -> None:
    markdown = (
        "# Requirements\n"
        "- Support tenant isolation\n"
        "# Components\n"
        "- Auth Service: validates requests with sk-1234567890abcdefghij\n"
        "# Relationships\n"
        "- Auth Service -> PostgreSQL (depends_on)\n"
        "- PostgreSQL implements Tenant Isolation\n"
        "# API\n"
        "- POST /api/v1/tokens\n"
        "# Infrastructure\n"
        "- Redis cache for sessions\n"
    )
    extracted = _deterministic_extract(markdown, "architecture.md")
    assert extracted["content_origin"] == "source_confirmed"
    assert extracted["extraction_method"] == "deterministic_source_confirmed"
    assert extracted["filename"] == "architecture.md"
    assert any(req["origin"] == "source_confirmed" for req in extracted["requirements"])
    assert any(req["title"] == "Support tenant isolation" for req in extracted["requirements"])
    assert len(extracted["relationships"]) == 2
    assert extracted["relationships"][0] == {
        "source": "Auth Service",
        "target": "PostgreSQL",
        "type": "depends_on",
        "evidence": "Auth Service -> PostgreSQL (depends_on)",
        "origin": "source_confirmed",
    }
    assert extracted["relationships"][1]["type"] == "implements"
    assert any(endpoint["path"] == "/api/v1/tokens" for endpoint in extracted["endpoints"])
    assert extracted["components"]
    component_text = " ".join(str(comp) for comp in extracted["components"])
    assert "sk-1234567890abcdefghij" not in component_text
    assert "[REDACTED_SECRET]" in component_text


def test_sanitization_ignores_malformed_items_and_bounds_lists() -> None:
    raw = {
        "summary": 123,
        "requirements": [None, "plain string", {"title": ""}, {"title": "Valid", "detail": 5}],
        "components": [{"name": ""}, {"name": "API", "type": "invalid-type"}],
        "tables": [{"name": "users", "columns": "not-a-list"}],
        "endpoints": [{"method": "TRACE", "path": "no-slash"}, {"method": "post", "path": "/ok"}],
        "security": [{"control": "", "detail": ""}, {"control": "JWT"}],
        "infrastructure": [{"service": "Redis"}],
        "relationships": [
            {"source": "Same", "target": "same", "type": "depends_on"},
            {"source": "A", "target": "B", "type": "unknown"},
        ],
        "conflicts": [{"existing": "A"}],
    }
    sanitized = _sanitize_extracted(
        raw,
        filename="notes.md",
        origin="source_confirmed",
        default_summary="fallback",
    )
    assert sanitized["summary"] == "123"
    assert [req["title"] for req in sanitized["requirements"]] == ["Valid"]
    assert sanitized["components"][0]["type"] == "backend"
    assert sanitized["tables"][0]["columns"] == ["id uuid pk", "created_at timestamptz"]
    assert [ep["path"] for ep in sanitized["endpoints"]] == ["/ok"]
    assert sanitized["relationships"][0]["type"] == "depends_on"
    assert all(item.get("origin") == "source_confirmed" for item in sanitized["security"])
    assert sanitized["conflicts"][0]["existing"] == "A"


def test_llm_extract_uses_extraction_task_and_marks_ai_inferred() -> None:
    payload = (
        '{"summary": "AI proposal", "components": [{"name": "Worker", "type": "infra"}],'
        ' "requirements": [{"title": "Queue jobs", "detail": "Use ghp-1234567890abcdefghijkl"}],'
        ' "relationships": [{"source": "Worker", "target": "Database", "type": "depends_on"}]}'
    )
    router = StaticRouter(
        settings=Settings(),
        providers={ProviderTarget.LOCAL: _FakeProvider(payload)},
    )
    extracted = _try_llm_extract(router, "# Doc\nBody", "llm.md", _project())
    assert extracted is not None
    assert extracted["content_origin"] == "ai_inferred"
    assert extracted["extraction_method"] == "llm_ai_inferred"
    assert all(item["origin"] == "ai_inferred" for item in extracted["components"])
    assert "ghp-1234567890abcdefghijkl" not in str(extracted)
    assert "[REDACTED_SECRET]" in str(extracted)
    assert extracted["relationships"][0]["origin"] == "ai_inferred"

    broken = StaticRouter(
        settings=Settings(),
        providers={ProviderTarget.LOCAL: _FakeProvider("not valid json")},
    )
    assert _try_llm_extract(broken, "# Doc", "broken.md", _project()) is None


def test_compute_impact_reports_missing_graph_items_without_overwriting() -> None:
    project_id = uuid.uuid4()
    existing = Node(
        id=uuid.uuid4(),
        project_id=project_id,
        key="COMP-AUTH",
        type="backend",
        title="Auth Service",
        data={},
        status="active",
        provenance="human",
    )
    retired = Node(
        id=uuid.uuid4(),
        project_id=project_id,
        key="COMP-OLD",
        type="backend",
        title="Legacy Cache",
        data={},
        status="retired",
        provenance="human",
    )
    database = Node(
        id=uuid.uuid4(),
        project_id=project_id,
        key="COMP-DB",
        type="database",
        title="Database",
        data={},
        status="active",
        provenance="human",
    )
    edge = Edge(
        id=uuid.uuid4(),
        project_id=project_id,
        source_id=existing.id,
        target_id=database.id,
        type="depends_on",
        provenance="human",
    )
    extracted = _sanitize_extracted(
        {
            "components": [
                {"name": "Auth Service", "type": "frontend"},
                {"name": "Notification Service", "type": "backend"},
                {"name": "Legacy Cache", "type": "infra"},
            ],
            "relationships": [
                {"source": "Auth Service", "target": "Database", "type": "depends_on"},
                {"source": "Auth Service", "target": "Notification Service", "type": "depends_on"},
                {"source": "Auth Service", "target": "Legacy Cache", "type": "depends_on"},
            ],
        },
        filename="impact.md",
        origin="source_confirmed",
        default_summary="fallback",
    )
    impact = _compute_impact(
        _project(),
        extracted,
        graph_nodes=[existing, retired, database],
        graph_edges=[edge],
    )
    assert impact["existing_graph_node_count"] == 2
    assert "Auth Service" in impact["affected_components"]
    assert "Auth Service" not in impact["new_components"]
    assert any(node["name"] == "Notification Service" for node in impact["missing_nodes"])
    assert any(node["name"] == "Legacy Cache" for node in impact["missing_nodes"])
    assert impact["conflicts"]
    assert impact["conflicts"][0]["incoming"] == "Auth Service (frontend)"

    reasons = {
        (rel["source"], rel["target"], rel["type"]): rel["reason"]
        for rel in impact["missing_relationships"]
    }
    assert ("Auth Service", "Notification Service", "depends_on") in reasons
    assert reasons[("Auth Service", "Notification Service", "depends_on")] == "missing_target_node"
    assert reasons[("Auth Service", "Legacy Cache", "depends_on")] == "missing_target_node"
    # Existing edge Auth Service -> Database depends_on is not proposed again.
    assert ("Auth Service", "Database", "depends_on") not in reasons
