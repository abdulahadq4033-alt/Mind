"""Integration tests for project documentation ingestion and central context proposals."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings, get_settings
from mind.inference.port import ProviderResponse, ProviderTarget
from mind.inference.routing import StaticRouter
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import (
    ContextAttachment,
    DocumentContextProposal,
    Node,
    Project,
    ProjectDocument,
)
from mind.services.context_retrieval import ContextRetrievalService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to head and yield a session factory."""
    settings = get_settings()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))

    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings.test_database_url
    try:
        command.upgrade(alembic_cfg, "head")
        engine = create_db_engine(settings.test_database_url)
        try:
            yield create_session_factory(engine)
        finally:
            engine.dispose()
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous


def _insert_node(
    pg_factory: sessionmaker[Session],
    project_id: str,
    *,
    key: str,
    title: str,
    status: str = "active",
    node_type: str = "component",
) -> str:
    with pg_factory() as session:
        node = Node(
            project_id=uuid.UUID(project_id),
            key=key,
            type=node_type,
            title=title,
            data={"description": title},
            status=status,
            provenance="human",
        )
        session.add(node)
        session.commit()
        return str(node.id)


class _FakeExtractionProvider:
    def __init__(self, content: str) -> None:
        self.content = content

    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        assert model
        return ProviderResponse(content=self.content, model=model, input_tokens=12, output_tokens=8)


def _register_and_create_project(client: TestClient) -> tuple[str, str, dict[str, str]]:
    demo = client.post("/api/v1/auth/demo")
    assert demo.status_code == 200, demo.text
    csrf = client.cookies.get("mind_csrf") or ""
    headers = {"X-CSRF-Token": csrf}
    ws_id = client.get("/api/v1/workspaces").json()["items"][0]["id"]
    proj = client.post(
        f"/api/v1/workspaces/{ws_id}/projects",
        json={"name": f"Doc Test {uuid.uuid4().hex[:6]}", "description": "Testing documentation ingestion"},
        headers=headers,
    )
    assert proj.status_code == 201, proj.text
    return ws_id, proj.json()["id"], headers


def test_documentation_upload_validation_and_approval_flow(
    pg_factory: sessionmaker[Session],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MIND_DOCUMENT_STORAGE_DIR", str(tmp_path))
    settings = get_settings()
    app = create_app(
        Settings(database_url=settings.test_database_url, environment="test", enable_demo_auth=True),
        session_factory=pg_factory,
    )
    with TestClient(app) as client:
        ws_id, proj_id, headers = _register_and_create_project(client)
        base = f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/documents"

        # 1. Unsupported extension rejected
        bad_ext = client.post(
            f"{base}/upload",
            files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
            headers=headers,
        )
        assert bad_ext.status_code == 422

        # 2. Empty file rejected
        empty_res = client.post(
            f"{base}/upload",
            files={"file": ("empty.md", b"", "text/markdown")},
            headers=headers,
        )
        assert empty_res.status_code == 422

        # 3. Valid Markdown upload succeeds and creates pending proposal
        spec_md = (
            "# Security & Authentication\n"
            "- Support Google OAuth 2.0 login and JWT session tokens\n"
            "# Database\n"
            "- Table `oauth_accounts` stores provider and subject IDs\n"
            "# API\n"
            "- POST /api/v1/auth/oauth/google\n"
            "# Components\n"
            "- Notification Service: handles email and webhook alerts\n"
        ).encode("utf-8")

        up = client.post(
            f"{base}/upload",
            files={"file": ("oauth-spec.md", spec_md, "text/markdown")},
            headers=headers,
        )
        assert up.status_code == 201, up.text
        body = up.json()
        doc = body["document"]
        prop = body["proposal"]
        assert doc["filename"] == "oauth-spec.md"
        assert doc["ingestion_status"] == "processed"
        assert doc["version"] == 1
        assert prop is not None
        assert prop["status"] == "pending"
        assert "security" in prop["impact_analysis"]["affected_workspaces"]

        # 4. Duplicate upload rejected
        dup = client.post(
            f"{base}/upload",
            files={"file": ("oauth-spec.md", spec_md, "text/markdown")},
            headers=headers,
        )
        assert dup.status_code == 422

        # 5. Reprocess increments version and creates new proposal
        reproc = client.post(f"{base}/{doc['id']}/reprocess", headers=headers)
        assert reproc.status_code == 200, reproc.text
        assert reproc.json()["document"]["version"] == 2
        prop_v2 = reproc.json()["proposal"]
        assert prop_v2 is not None

        # 6. Reject v1 proposal leaves project workspace_state untouched
        rej = client.post(f"{base}/proposals/{prop['id']}/reject", headers=headers)
        assert rej.status_code == 200
        assert rej.json()["proposal"]["status"] == "rejected"

        # 7. Approve v2 proposal updates central Project.workspace_state + ContextAttachment
        app_res = client.post(f"{base}/proposals/{prop_v2['id']}/approve", json={}, headers=headers)
        assert app_res.status_code == 200, app_res.text
        assert app_res.json()["proposal"]["status"] == "approved"
        assert len(app_res.json()["proposal"]["applied_items"]) > 0

        with pg_factory() as session:
            proj_row = session.get(Project, uuid.UUID(proj_id))
            assert proj_row is not None
            plan = (proj_row.workspace_state or {}).get("plan") or {}
            assert any("oauth" in str(s).lower() for s in (plan.get("security") or []))
            assert any(e.get("path") == "/api/v1/auth/oauth/google" for e in (plan.get("endpoints") or []))
            assert any("oauth-spec.md" in str(d.get("title", "")) for d in (plan.get("docs") or []))

        # 8. Delete document removes it cleanly
        del_res = client.delete(f"{base}/{doc['id']}", headers=headers)
        assert del_res.status_code == 204
        listed = client.get(base).json()
        assert listed["documents"] == []


def test_documentation_retrieval_provenance_approval_update_and_delete(
    pg_factory: sessionmaker[Session],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MIND_DOCUMENT_STORAGE_DIR", str(tmp_path))
    monkeypatch.setenv("MIND_RETRIEVAL_RERANK_ENABLED", "false")
    monkeypatch.setattr(ContextRetrievalService, "_encode_query", lambda self, q: [1.0, 0.0])
    monkeypatch.setattr(
        ContextRetrievalService,
        "_embed_texts",
        lambda self, texts: [[1.0, 0.0] for _ in texts],
    )
    settings = get_settings()
    app = create_app(
        Settings(
            database_url=settings.test_database_url,
            environment="test",
            enable_demo_auth=True,
        ),
        session_factory=pg_factory,
    )
    with TestClient(app) as client:
        ws_id, proj_id, headers = _register_and_create_project(client)
        active_node_id = _insert_node(
            pg_factory, proj_id, key="COMP-AUTH", title="Auth Service"
        )
        base = f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/documents"
        retrieve_url = f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/context/retrieve"

        spec_md = (
            "# Requirements\n"
            "- Support tenant OAuth login with JWT tokens\n"
            "# Components\n"
            "- Auth Service: validates JWT tokens\n"
            "- Notification Service: sends security alerts\n"
            "# Relationships\n"
            "- Notification Service -> Auth Service (depends_on)\n"
            "- Auth Service -> Missing Queue (depends_on)\n"
            "# Security\n"
            "- Rotate signing keys; api_key=sk-1234567890abcdefghij\n"
            "# Database\n"
            "- Table `oauth_accounts` stores provider identities\n"
            "# API\n"
            "- POST /api/v1/auth/oauth/google\n"
            "# Infrastructure\n"
            "- Redis queue for alerts\n"
        ).encode("utf-8")
        up = client.post(
            f"{base}/upload",
            files={"file": ("architecture.md", spec_md, "text/markdown")},
            headers=headers,
        )
        assert up.status_code == 201, up.text
        doc = up.json()["document"]
        prop = up.json()["proposal"]
        assert doc["version"] == 1
        assert prop["status"] == "pending"
        assert prop["content_origin"] == "source_confirmed"
        assert prop["extraction_method"] == "deterministic_source_confirmed"
        assert "sk-1234567890abcdefghij" not in up.text
        assert prop["extracted_data"]["content_origin"] == "source_confirmed"
        assert all(
            item["origin"] == "source_confirmed"
            for item in prop["extracted_data"]["security"]
        )
        impact = prop["impact_analysis"]
        assert any(node["name"] == "Notification Service" for node in impact["missing_nodes"])
        assert any(
            rel["source"] == "Auth Service"
            and rel["target"] == "Missing Queue"
            and rel["reason"] == "missing_target_node"
            for rel in impact["missing_relationships"]
        )
        assert any(conflict["incoming"] == "Auth Service (auth)" for conflict in impact["conflicts"])

        # Duplicate content rejected even under a different filename.
        dup_other = client.post(
            f"{base}/upload",
            files={"file": ("copy.md", spec_md, "text/markdown")},
            headers=headers,
        )
        assert dup_other.status_code == 422

        # Pending document is retrievable with provenance and pending review state.
        pending_retrieval = client.post(
            retrieve_url,
            json={
                "query": "OAuth JWT security",
                "expected_revision": 0,
                "use_reranker": False,
            },
            headers=headers,
        )
        assert pending_retrieval.status_code == 200, pending_retrieval.text
        pending_data = pending_retrieval.json()
        assert "sk-1234567890abcdefghij" not in pending_retrieval.text
        pending_docs = [
            item
            for item in pending_data["documents"]
            if item["document_id"] == doc["id"]
        ]
        assert pending_docs
        assert pending_docs[0]["review_state"] == "pending_proposal"
        assert pending_docs[0]["proposal_origin"] == "source_confirmed"
        assert pending_docs[0]["location"].startswith("lines ")
        assert pending_docs[0]["citations"][0]["source"].startswith(
            "document:architecture.md:v1#"
        )
        assert not any(
            att.get("external_ref") == f"document://{doc['id']}"
            for att in pending_data["attachments"]
        )
        assert any(
            "pending human approval" in note
            for note in pending_data["uncertainty"]["notes"]
        )

        # Invalid category selections fail validation.
        invalid_cat = client.post(
            f"{base}/proposals/{prop['id']}/approve",
            json={"selected_categories": ["unknown"]},
            headers=headers,
        )
        assert invalid_cat.status_code == 422
        empty_cat = client.post(
            f"{base}/proposals/{prop['id']}/approve",
            json={"selected_categories": []},
            headers=headers,
        )
        assert empty_cat.status_code == 422

        # Approve applies workspace state, relationships, docs, and attachment.
        approved = client.post(
            f"{base}/proposals/{prop['id']}/approve",
            json={},
            headers=headers,
        )
        assert approved.status_code == 200, approved.text
        approved_prop = approved.json()["proposal"]
        assert approved_prop["status"] == "approved"
        assert "context_attachment:attached" in approved_prop["applied_items"]
        assert any(item.startswith("relationship:") for item in approved_prop["applied_items"])

        with pg_factory() as session:
            project_row = session.get(Project, uuid.UUID(proj_id))
            assert project_row is not None
            plan = (project_row.workspace_state or {}).get("plan") or {}
            assert any(
                "Notification Service -> Auth Service (depends_on)" == rel
                for rel in (plan.get("relationships") or [])
            )
            assert any(
                doc_entry.get("id") == f"doc-{doc['id']}"
                for doc_entry in (plan.get("docs") or [])
            )
            attachments = list(
                session.scalars(
                    select(ContextAttachment).where(
                        ContextAttachment.project_id == uuid.UUID(proj_id),
                        ContextAttachment.external_ref == f"document://{doc['id']}",
                    )
                )
            )
            assert len(attachments) == 1
            att = attachments[0]
            assert att.attachment_type == "technical_documentation"
            assert att.node_id == uuid.UUID(active_node_id)
            assert att.provenance == "imported"
            assert att.metadata_payload["content_origin"] == "source_document"
            assert att.metadata_payload["extraction_origin"] == "source_confirmed"
            assert att.metadata_payload["review_state"] == "approved_proposal"
            assert "sk-1234567890abcdefghij" not in (att.content or "")
            assert "[REDACTED_SECRET]" in (att.content or "")

        # Re-approval is idempotent and does not duplicate attachments.
        again = client.post(
            f"{base}/proposals/{prop['id']}/approve", json={}, headers=headers
        )
        assert again.status_code == 200
        with pg_factory() as session:
            attachments = list(
                session.scalars(
                    select(ContextAttachment).where(
                        ContextAttachment.project_id == uuid.UUID(proj_id),
                        ContextAttachment.external_ref == f"document://{doc['id']}",
                    )
                )
            )
            assert len(attachments) == 1

        # Approved document chunk and attachment are retrievable with distinct provenance.
        approved_retrieval = client.post(
            retrieve_url,
            json={
                "query": "OAuth JWT security",
                "expected_revision": 0,
                "use_reranker": False,
            },
            headers=headers,
        )
        assert approved_retrieval.status_code == 200, approved_retrieval.text
        approved_data = approved_retrieval.json()
        assert "sk-1234567890abcdefghij" not in approved_retrieval.text
        approved_doc = next(
            item
            for item in approved_data["documents"]
            if item["document_id"] == doc["id"]
        )
        assert approved_doc["review_state"] == "approved_proposal"
        assert approved_doc["proposal_origin"] == "source_confirmed"
        approved_att = next(
            att
            for att in approved_data["attachments"]
            if att.get("external_ref") == f"document://{doc['id']}"
        )
        assert approved_att["metadata"]["extraction_origin"] == "source_confirmed"
        assert approved_att["content_origin"] == "source_document"
        assert approved_att["review_state"] == "approved_proposal"
        assert approved_att["citations"][0]["review_state"] == "approved_proposal"

        # Reprocess creates version 2 and updates the existing attachment on approval.
        reproc = client.post(f"{base}/{doc['id']}/reprocess", headers=headers)
        assert reproc.status_code == 200, reproc.text
        assert reproc.json()["document"]["version"] == 2
        prop_v2 = reproc.json()["proposal"]
        assert prop_v2["status"] == "pending"

        # Rejected proposals cannot be approved.
        reject = client.post(
            f"{base}/proposals/{prop_v2['id']}/reject", headers=headers
        )
        assert reject.status_code == 200
        rejected_approve = client.post(
            f"{base}/proposals/{prop_v2['id']}/approve", json={}, headers=headers
        )
        assert rejected_approve.status_code == 409

        # Reprocess again and approve v3 to exercise idempotent attachment update.
        reproc3 = client.post(f"{base}/{doc['id']}/reprocess", headers=headers)
        assert reproc3.status_code == 200, reproc3.text
        assert reproc3.json()["document"]["version"] == 3
        prop_v3 = reproc3.json()["proposal"]
        approve_v3 = client.post(
            f"{base}/proposals/{prop_v3['id']}/approve", json={}, headers=headers
        )
        assert approve_v3.status_code == 200, approve_v3.text
        assert "context_attachment:updated" in approve_v3.json()["proposal"]["applied_items"]
        with pg_factory() as session:
            attachments = list(
                session.scalars(
                    select(ContextAttachment).where(
                        ContextAttachment.project_id == uuid.UUID(proj_id),
                        ContextAttachment.external_ref == f"document://{doc['id']}",
                    )
                )
            )
            assert len(attachments) == 1
            assert attachments[0].metadata_payload["version"] == 3
            assert attachments[0].version >= 2

        # Delete cascades attachments, proposals, plan docs, and retrieval results.
        deleted = client.delete(f"{base}/{doc['id']}", headers=headers)
        assert deleted.status_code == 204
        with pg_factory() as session:
            assert session.get(ProjectDocument, uuid.UUID(doc["id"])) is None
            assert (
                list(
                    session.scalars(
                        select(DocumentContextProposal).where(
                            DocumentContextProposal.document_id == uuid.UUID(doc["id"])
                        )
                    )
                )
                == []
            )
            assert (
                list(
                    session.scalars(
                        select(ContextAttachment).where(
                            ContextAttachment.project_id == uuid.UUID(proj_id),
                            ContextAttachment.external_ref == f"document://{doc['id']}",
                        )
                    )
                )
                == []
            )
            project_row = session.get(Project, uuid.UUID(proj_id))
            assert project_row is not None
            plan = (project_row.workspace_state or {}).get("plan") or {}
            assert not any(
                doc_entry.get("id") == f"doc-{doc['id']}"
                for doc_entry in (plan.get("docs") or [])
            )
        after_delete = client.post(
            retrieve_url,
            json={"query": "OAuth JWT security", "use_reranker": False},
            headers=headers,
        )
        assert after_delete.status_code == 200
        data_after = after_delete.json()
        assert not any(
            item["document_id"] == doc["id"] for item in data_after["documents"]
        )
        assert not any(
            att.get("external_ref") == f"document://{doc['id']}"
            for att in data_after["attachments"]
        )


def test_documentation_retired_node_skip_failed_upload_and_llm_origin(
    pg_factory: sessionmaker[Session],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MIND_DOCUMENT_STORAGE_DIR", str(tmp_path))
    settings = get_settings()
    app = create_app(
        Settings(
            database_url=settings.test_database_url,
            environment="test",
            enable_demo_auth=True,
        ),
        session_factory=pg_factory,
    )
    with TestClient(app) as client:
        ws_id, proj_id, headers = _register_and_create_project(client)
        _insert_node(
            pg_factory,
            proj_id,
            key="COMP-OLD",
            title="Retired Service",
            status="retired",
        )
        base = f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/documents"

        # Failed conversion marks the document failed without a proposal.
        broken = client.post(
            f"{base}/upload",
            files={"file": ("broken.docx", b"not-a-real-docx", "application/octet-stream")},
            headers=headers,
        )
        assert broken.status_code == 201, broken.text
        broken_doc = broken.json()["document"]
        assert broken_doc["ingestion_status"] == "failed"
        assert broken_doc["error_message"]
        assert broken.json()["proposal"] is None

        retired_doc = (
            "# Requirements\n"
            "- Keep legacy access path working\n"
            "# Components\n"
            "- Retired Service: legacy access path\n"
        ).encode("utf-8")
        up = client.post(
            f"{base}/upload",
            files={"file": ("retired.md", retired_doc, "text/markdown")},
            headers=headers,
        )
        assert up.status_code == 201, up.text
        prop = up.json()["proposal"]
        assert any(
            node["name"] == "Retired Service"
            for node in prop["impact_analysis"]["missing_nodes"]
        )
        assert prop["impact_analysis"]["existing_graph_node_count"] == 0

        approved = client.post(
            f"{base}/proposals/{prop['id']}/approve", json={}, headers=headers
        )
        assert approved.status_code == 200, approved.text
        assert (
            "context_attachment:skipped_no_active_node"
            in approved.json()["proposal"]["applied_items"]
        )
        with pg_factory() as session:
            attachments = list(
                session.scalars(
                    select(ContextAttachment).where(
                        ContextAttachment.project_id == uuid.UUID(proj_id)
                    )
                )
            )
            assert attachments == []

        # LLM extraction is marked ai_inferred and attaches with model provenance.
        llm_payload = (
            '{"summary": "AI extraction", "components": [{"name": "AI Worker", "type": "ai"}],'
            ' "requirements": [{"title": "Use queues", "detail": "Secret ghp-1234567890abcdefghijkl"}],'
            ' "relationships": [{"source": "AI Worker", "target": "Queue", "type": "depends_on"}]}'
        )
        app.state.inference_router = StaticRouter(
            settings=settings,
            providers={ProviderTarget.LOCAL: _FakeExtractionProvider(llm_payload)},
        )
        active_node_id = _insert_node(
            pg_factory, proj_id, key="COMP-AI", title="AI Worker"
        )
        llm_doc = b"# AI architecture\nQueue workers process documents.\n"
        llm_up = client.post(
            f"{base}/upload",
            files={"file": ("ai-notes.md", llm_doc, "text/markdown")},
            headers=headers,
        )
        assert llm_up.status_code == 201, llm_up.text
        llm_prop = llm_up.json()["proposal"]
        assert llm_prop["content_origin"] == "ai_inferred"
        assert llm_prop["extraction_method"] == "llm_ai_inferred"
        assert "ghp-1234567890abcdefghijkl" not in llm_up.text
        assert all(
            item["origin"] == "ai_inferred"
            for item in llm_prop["extracted_data"]["components"]
        )
        llm_approve = client.post(
            f"{base}/proposals/{llm_prop['id']}/approve", json={}, headers=headers
        )
        assert llm_approve.status_code == 200, llm_approve.text
        assert llm_approve.json()["proposal"]["status"] == "approved"
        with pg_factory() as session:
            att = session.scalar(
                select(ContextAttachment).where(
                    ContextAttachment.project_id == uuid.UUID(proj_id),
                    ContextAttachment.external_ref
                    == f"document://{llm_up.json()['document']['id']}",
                )
            )
            assert att is not None
            assert att.node_id == uuid.UUID(active_node_id)
            assert att.provenance == "model"
            assert att.metadata_payload["extraction_origin"] == "ai_inferred"
