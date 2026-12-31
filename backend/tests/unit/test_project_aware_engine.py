"""Unit tests for project-aware classification, conditional architecture, and research."""

from __future__ import annotations

from mind.services.architecture_engine import (
    ArchitectureGeneratorService,
    ArchitectureValidatorService,
    GeneratedNodeSpec,
)
from mind.services.project_classifier import ProjectClassifierService
from mind.services.workspace_research import WorkspaceResearchService


def test_test_a_frontend_only_portfolio_excludes_backend_and_db() -> None:
    """Test A: Frontend-only portfolio must not receive backend/database/infra nodes."""
    spec = WorkspaceResearchService().generate_workspace_specification(
        description="Build a simple frontend-only portfolio website using React.",
        project_name="Portfolio",
        enable_live_github=False,
    )
    assert spec["workspace_type"] == "frontend_application"
    node_types = {n["node_type"] for n in spec["nodes"]}
    assert "data_entity" not in node_types
    assert "api_contract" not in node_types
    assert "infrastructure" not in node_types
    assert "auth_rule" not in node_types
    assert "ui_view" in node_types
    assert spec["validation"]["valid"] is True


def test_test_b_mern_task_management_with_auth() -> None:
    """Test B: MERN task management app includes frontend, backend, MongoDB, auth, and tests."""
    spec = WorkspaceResearchService().generate_workspace_specification(
        description="Build a MERN task management application with authentication.",
        project_name="TaskFlow MERN",
        enable_live_github=False,
    )
    assert spec["workspace_type"] == "mern_application"
    keys = {n["key"] for n in spec["nodes"]}
    assert {"fe-pages", "be-api", "be-services", "auth-core", "db-schema", "qa-tests"}.issubset(
        keys
    )
    stack = spec["classification"]["required_stack"]
    assert "MongoDB" in stack
    assert "Express.js" in stack
    assert "React" in stack


def test_test_c_database_schema_design_tool() -> None:
    """Test C: Database schema design tool gets DrawDB research + ERD + schema nodes."""
    spec = WorkspaceResearchService().generate_workspace_specification(
        description="Build a database schema design tool.",
        project_name="SchemaCraft",
        enable_live_github=False,
    )
    assert spec["workspace_type"] == "database_application"
    keys = {n["key"] for n in spec["nodes"]}
    assert "fe-erd-canvas" in keys
    assert "db-schema" in keys
    repo_names = {r["name"] for r in spec["repository_references"]}
    assert "drawdb-io/drawdb" in repo_names


def test_validator_prunes_irrelevant_nodes_and_duplicate_edges() -> None:
    """ArchitectureValidatorService must strip excluded nodes and repair edges."""
    classification = ProjectClassifierService().classify(
        "Build a simple frontend-only portfolio website using React."
    )
    arch = ArchitectureGeneratorService().generate(classification, project_name="Portfolio")
    arch["nodes"].append(
        GeneratedNodeSpec(
            key="rogue-db",
            node_type="data_entity",
            category="database",
            title="Rogue DB",
            description="Should be pruned",
            position_3d={"x": 0, "y": 0, "z": 0},
        )
    )
    arch["edges"].append({"source": "fe-pages", "target": "rogue-db", "type": "depends_on"})

    revised, report = ArchitectureValidatorService().validate_and_revise(arch, classification)
    assert "rogue-db" in report.pruned_keys
    assert all(n.key != "rogue-db" for n in revised["nodes"])
    assert all(e["target"] != "rogue-db" for e in revised["edges"])
