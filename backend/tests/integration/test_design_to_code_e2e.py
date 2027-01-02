"""End-to-end tests for Universal Design-to-Code, reconciliation, SSRF, MCP, and synthesis."""

from __future__ import annotations

import asyncio
import json
import os
import struct
import uuid
import zlib
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from mcp.types import CallToolResult, TextContent
from sqlalchemy.orm import Session, sessionmaker

from mind.config import get_settings
from mind.design.adapters import (
    IdeaDesignAdapter,
    ImageDesignAdapter,
    MarkdownDesignAdapter,
    WebsiteDesignAdapter,
    assert_safe_public_url,
)
from mind.design.reconcile import reconcile_design_specs
from mind.domain.errors import ValidationFailedError
from mind.mcp.server import create_mcp_server
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import User
from mind.services.design_proposals import DesignProposalService
from mind.services.design_synthesis import DesignSynthesisService
from mind.services.designs import DesignService
from mind.services.projects import ProjectService
from mind.services.visual_validation import VisualValidationService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    settings = get_settings()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))

    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings.test_database_url
    try:
        command.upgrade(alembic_cfg, "head")
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous

    engine = create_db_engine(settings.test_database_url)
    factory = create_session_factory(engine)
    yield factory
    engine.dispose()


def _parse_result(raw: Any) -> tuple[dict[str, Any], bool]:
    if isinstance(raw, CallToolResult):
        first = raw.content[0]
        assert isinstance(first, TextContent)
        return json.loads(first.text), bool(raw.isError)
    if isinstance(raw, tuple):
        first = raw[0][0]
        assert isinstance(first, TextContent)
        payload = json.loads(first.text)
        return payload, not payload.get("ok", False)
    first = raw[0]
    assert isinstance(first, TextContent)
    payload = json.loads(first.text)
    return payload, not payload.get("ok", False)


def _minimal_png(width: int = 1280, height: int = 720) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    def chunk(ctype: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", zlib.crc32(ctype + data) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IEND", b"")


def test_ssrf_protection_blocks_private_and_metadata_urls() -> None:
    for bad in [
        "http://localhost:8000",
        "http://127.0.0.1:5433",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/admin",
        "http://user:pass@example.com",
        "file:///etc/passwd",
    ]:
        with pytest.raises(ValidationFailedError):
            assert_safe_public_url(bad)


def test_adapters_and_reconciliation() -> None:
    img_spec = ImageDesignAdapter().extract(_minimal_png(1440, 900), filename="ref.png")
    assert img_spec.source.kind == "image"
    assert any(t.value == "1440px" for t in img_spec.tokens)

    md_spec = MarkdownDesignAdapter().extract(
        "# Polar Tokens\n--bg: #0b0b0d;\n## Navigation\nWCAG AA contrast required.\n",
        filename="DESIGN.md",
    )
    assert md_spec.source.kind == "markdown"
    assert any(t.value == "#0b0b0d" for t in md_spec.tokens)

    idea_spec = IdeaDesignAdapter().extract(
        "Create a minimalist dark finance application with a compact sidebar and high-density transaction table."
    )
    assert any(c.name == "CompactSidebar" for c in idea_spec.components)
    assert any(c.name == "HighDensityTable" for c in idea_spec.components)

    rec = reconcile_design_specs(
        [
            {"id": "d1", "name": "Markdown", "kind": "markdown", "spec": md_spec.model_dump(mode="json")},
            {"id": "d2", "name": "Image", "kind": "image", "spec": img_spec.model_dump(mode="json")},
        ]
    )
    assert len(rec["reconciled"]["tokens"]) >= 3


def test_design_persistence_revisions_synthesis_validation_and_mcp(
    pg_factory: sessionmaker[Session], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MIND_DOCUMENT_STORAGE_DIR", str(tmp_path))

    with pg_factory() as session:
        user = User(
            email=f"d2c-{uuid.uuid4().hex[:8]}@example.com",
            password_hash="test-hash",
            name="D2C Tester",
        )
        session.add(user)
        session.flush()
        ws = WorkspaceService(session).create_workspace(
            name=f"D2C WS {uuid.uuid4().hex[:6]}", owner_id=user.id
        )
        project = ProjectService(session).create_project(
            workspace_id=ws.id,
            name="Expense Tracker D2C",
            description="Mini expense tracker",
            workspace_state={
                "items": [{"id": "be-api", "kind": "node", "type": "api", "name": "Expenses API"}],
                "edges": [],
                "plan": {"endpoints": [{"method": "GET", "path": "/api/expenses"}]},
                "planning": {"technologies": ["React + Vite", "FastAPI"]},
            },
        )
        ws_id, pid, uid = ws.id, project.id, user.id

        # Create, update, approve design + save asset
        md_spec = MarkdownDesignAdapter().extract(
            "# Reference\n--bg: #0b0b0d;\n## ExpenseLedger\n", filename="DESIGN.md"
        )
        dsvc = DesignService(session)
        rec = dsvc.create_design(
            workspace_id=ws_id,
            project_id=pid,
            owner_id=uid,
            name="Reference Design",
            kind="markdown",
            spec_payload=md_spec.model_dump(mode="json"),
        )
        assert rec.current_revision == 1
        rec = dsvc.update_design(
            workspace_id=ws_id,
            project_id=pid,
            owner_id=uid,
            design_id=rec.id,
            spec_payload=md_spec.model_dump(mode="json"),
            change_summary="Added ledger section",
        )
        assert rec.current_revision == 2
        rec = dsvc.approve_design(
            workspace_id=ws_id, project_id=pid, owner_id=uid, design_id=rec.id
        )
        assert rec.approved_revision == 2
        assert len(dsvc.list_revisions(workspace_id=ws_id, project_id=pid, design_id=rec.id)) == 2

        asset = dsvc.save_asset(
            workspace_id=ws_id,
            project_id=pid,
            design_id=rec.id,
            name="ref.png",
            mime_type="image/png",
            content=_minimal_png(),
        )
        assert Path(asset.storage_path).exists()

        # Selective proposal
        prop = DesignProposalService(session).generate_proposal(
            workspace_id=ws_id, project_id=pid, design_id=rec.id
        )
        assert prop["design_revision"] == 2
        assert len(prop["existing_functionality_to_preserve"]) >= 1

        # Scenario A + D: Synthesis updates Project Context Graph
        synth = DesignSynthesisService(session).synthesize(
            workspace_id=ws_id,
            project_id=pid,
            owner_id=uid,
            prompt="Create a scroll-animated landing page and add Supabase authentication with a modern login page.",
            auto_approve=True,
        )
        assert synth["proposal_status"] == "approved"
        assert synth["graph_revision"] >= 2
        design_id = rec.id

    mcp = create_mcp_server(session_factory=pg_factory, allowed_project_ids={str(pid)})

    async def _check_mcp() -> None:
        for tool, args in [
            ("list_designs", {"project_id": str(pid)}),
            ("get_page_specification", {"project_id": str(pid), "design_id": str(design_id)}),
            ("get_component_specification", {"project_id": str(pid), "design_id": str(design_id)}),
            ("get_design_tokens", {"project_id": str(pid), "design_id": str(design_id)}),
            ("list_design_assets", {"project_id": str(pid), "design_id": str(design_id)}),
            ("get_design_integration", {"project_id": str(pid), "design_id": str(design_id)}),
            (
                "report_design_implementation",
                {
                    "project_id": str(pid),
                    "design_id": str(design_id),
                    "outcome": "completed",
                    "files_changed": ["src/styles.css"],
                    "components_implemented": ["ExpenseLedger"],
                    "observed_tokens": {"--bg": "#0b0b0d"},
                },
            ),
        ]:
            raw = await mcp.call_tool(tool, args)
            body, err = _parse_result(raw)
            assert not err, f"{tool} failed: {body}"
            assert body["ok"] is True

    asyncio.run(_check_mcp())
