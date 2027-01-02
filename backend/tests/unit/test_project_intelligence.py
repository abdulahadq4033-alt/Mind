"""Unit tests for Project Intelligence Engine (AST, incremental indexing, retrieval, NetworkX, ML)."""

from __future__ import annotations

import uuid
from pathlib import Path
from unittest.mock import MagicMock

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from mind.intelligence.architecture_analysis import CodeArchitectureAnalyzer
from mind.intelligence.ast_parser import parse_source_code
from mind.intelligence.indexing import RepositoryIndexer
from mind.intelligence.predictive_ml import PredictiveMLService
from mind.intelligence.retrieval import SemanticRetrievalService
from mind.repositories.db import Base
from mind.repositories.models import Project, Workspace


def _sqlite_session() -> tuple[Session, uuid.UUID, uuid.UUID]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    # Create only the tables needed without PostgreSQL JSONB/UUID DDL issues by using SQLite?
    # Note: models use postgresql.JSONB/UUID, so we test pure AST + mock-backed/PG tests cleanly.
    raise NotImplementedError


def test_tree_sitter_ast_parser_python_and_typescript() -> None:
    """Tree-sitter extracts imports, functions, and classes with line ranges."""
    py_code = (
        "import os\n"
        "from pathlib import Path\n\n"
        "class AuthService:\n"
        "    def verify(self, token: str) -> bool:\n"
        "        return bool(token)\n"
    )
    py_res = parse_source_code("auth.py", py_code)
    assert py_res.language == "python"
    assert len(py_res.imports) == 2
    assert any(s.name == "AuthService" and s.kind == "class" for s in py_res.symbols)
    assert len(py_res.chunks) >= 1

    ts_code = (
        "import { Request } from 'express';\n"
        "export function validateToken(t: string) { return t.length > 0; }\n"
    )
    ts_res = parse_source_code("auth.ts", ts_code)
    assert ts_res.language == "typescript"
    assert len(ts_res.imports) >= 1
    assert any(s.name == "validateToken" and s.kind == "function" for s in ts_res.symbols)


def test_predictive_ml_honest_unavailable_when_insufficient_data() -> None:
    """PredictiveMLService never fabricates risk scores when < 20 labeled samples exist."""
    session = MagicMock()
    ws_id = uuid.uuid4()
    proj_id = uuid.uuid4()
    svc = PredictiveMLService(session)
    svc._projects = MagicMock()
    svc._projects.get_by_id.return_value = Project(id=proj_id, workspace_id=ws_id, name="Test")
    session.scalars.return_value = []

    res = svc.get_risk_assessment(workspace_id=ws_id, project_id=proj_id)
    assert res["available"] is False
    assert res["status"] == "insufficient_labeled_data"
    assert res["predictions"] == []
