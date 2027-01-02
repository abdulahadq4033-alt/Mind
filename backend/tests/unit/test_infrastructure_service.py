"""Unit tests for InfrastructureService: conditional derivation, Compose parsing, IaC, NL edits."""

from __future__ import annotations

import uuid
from unittest.mock import MagicMock

from mind.repositories.models import Project
from mind.services.infrastructure import InfrastructureService, parse_docker_compose


def test_conditional_blueprint_excludes_backend_db_on_frontend_only() -> None:
    """Frontend-only projects receive static CDN/DNS, never backend/DB/Redis."""
    session = MagicMock()
    ws_id, proj_id = uuid.uuid4(), uuid.uuid4()
    proj = Project(
        id=proj_id,
        workspace_id=ws_id,
        name="Portfolio",
        description="A simple static portfolio website.",
        category="frontend_application",
        workspace_state={"items": [{"id": "n1", "type": "frontend"}]},
    )
    svc = InfrastructureService(session)
    svc._projects = MagicMock()
    svc._projects.get_by_id.return_value = proj

    bp = svc.get_blueprint(workspace_id=ws_id, project_id=proj_id)
    types = {r["resource_type"] for r in bp["resources"]}
    assert "frontend_hosting" in types
    assert "database_server" not in types
    assert "redis_cache" not in types


def test_parse_docker_compose_and_nl_modification() -> None:
    """Parse real docker-compose.yml and apply NL Redis + Load Balancer modifications."""
    compose = (
        "services:\n"
        "  api:\n"
        "    image: python:3.12\n"
        "    ports:\n"
        "      - \"8000:8000\"\n"
        "    depends_on:\n"
        "      - db\n"
        "  db:\n"
        "    image: postgres:17\n"
        "    ports:\n"
        "      - \"5432:5432\"\n"
    )
    parsed = parse_docker_compose(compose)
    assert len(parsed["resources"]) == 2
    assert len(parsed["connections"]) == 1
    assert parsed["connections"][0]["target"] == "compose-db"

    session = MagicMock()
    ws_id, proj_id = uuid.uuid4(), uuid.uuid4()
    proj = Project(
        id=proj_id,
        workspace_id=ws_id,
        name="MERN",
        description="Full-stack app with Postgres",
        category="fullstack_application",
        workspace_state={},
    )
    svc = InfrastructureService(session)
    svc._projects = MagicMock()
    svc._projects.get_by_id.return_value = proj

    res = svc.apply_nl_modification(
        workspace_id=ws_id,
        project_id=proj_id,
        instruction="Add Redis caching and a load balancer",
    )
    assert res["modified"] is True
    rtypes = {r["resource_type"] for r in res["blueprint"]["resources"]}
    assert {"redis_cache", "load_balancer"}.issubset(rtypes)

    iac = svc.generate_iac(workspace_id=ws_id, project_id=proj_id, target="docker-compose")
    assert iac["valid"] is True
    assert "redis:7-alpine" in iac["content"]
