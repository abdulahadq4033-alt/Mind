"""Documentation ingestion, impact analysis, and central project context update service."""

from __future__ import annotations

import hashlib
import json
import os
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.inference.port import TaskType
from mind.inference.routing import StaticRouter
from mind.ingestion.converter import convert_document_to_markdown
from mind.repositories.models import (
    AuditEvent,
    ContextAttachment,
    DocumentContextProposal,
    Node,
    Project,
    ProjectDocument,
)
from mind.services.context_registry import ContextRegistryService

ALLOWED_EXTENSIONS: frozenset[str] = frozenset({".pdf", ".docx", ".md", ".markdown", ".txt"})
MAX_FILE_BYTES: int = 10 * 1024 * 1024  # 10 MB


def _default_storage_root() -> Path:
    env_dir = os.environ.get("MIND_DOCUMENT_STORAGE_DIR")
    if env_dir:
        return Path(env_dir).resolve()
    return (Path.cwd() / ".data" / "documents").resolve()


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _deterministic_extract(markdown: str, filename: str) -> dict[str, Any]:
    """Extract structured engineering items deterministically from Markdown headings and bullets."""
    requirements: list[dict[str, str]] = []
    components: list[dict[str, Any]] = []
    tables: list[dict[str, Any]] = []
    endpoints: list[dict[str, str]] = []
    security: list[dict[str, str]] = []
    infrastructure: list[dict[str, str]] = []

    lines = [line.strip() for line in markdown.splitlines() if line.strip()]
    current_section = "general"

    for line in lines:
        lower = line.lower()
        if line.startswith("#"):
            heading = line.lstrip("#").strip()
            h_lower = heading.lower()
            if any(k in h_lower for k in ("security", "auth", "oauth", "rbac", "permission")):
                current_section = "security"
            elif any(k in h_lower for k in ("database", "schema", "table", "data model", "entity")):
                current_section = "database"
            elif any(k in h_lower for k in ("api", "endpoint", "route", "contract")):
                current_section = "apis"
            elif any(k in h_lower for k in ("infra", "deploy", "docker", "kubernetes", "cache", "queue")):
                current_section = "infrastructure"
            elif any(k in h_lower for k in ("component", "service", "architecture", "module")):
                current_section = "components"
            elif any(k in h_lower for k in ("requirement", "feature", "scope", "goal")):
                current_section = "requirements"
            continue

        # Endpoint pattern: GET /api/...
        ep_match = re.search(r"\b(GET|POST|PUT|PATCH|DELETE)\s+(/[A-Za-z0-9_./{}-]+)", line)
        if ep_match:
            endpoints.append(
                {
                    "method": ep_match.group(1),
                    "path": ep_match.group(2),
                    "summary": line[:180],
                    "evidence": line[:240],
                }
            )
            continue

        clean = re.sub(r"^[-*•\d.)]+\s*", "", line).strip()
        if len(clean) < 6:
            continue

        if current_section == "security" or any(
            k in lower for k in ("oauth", "jwt", "authentication", "authorization", "encryption", "mfa")
        ):
            security.append({"control": clean[:120], "detail": clean[:240], "evidence": line[:240]})
        elif current_section == "database" or any(
            k in lower for k in ("table ", "foreign key", "primary key", "postgres", "column ")
        ):
            table_match = re.search(r"(?:table|entity)\s+[`'\"]?([a-zA-Z_][a-zA-Z0-9_]*)[`'\"]?", clean, re.I)
            t_name = table_match.group(1).lower() if table_match else re.sub(r"[^a-z0-9_]+", "_", clean[:24].lower()).strip("_") or "entity"
            tables.append({"name": t_name, "columns": ["id uuid pk", "created_at timestamptz"], "detail": clean[:240], "evidence": line[:240]})
        elif current_section == "infrastructure" or any(
            k in lower for k in ("redis", "docker", "kubernetes", "worker", "queue", "cdn", "nginx")
        ):
            infrastructure.append({"service": clean[:80], "detail": clean[:240], "evidence": line[:240]})
        elif current_section == "components" or any(
            k in lower for k in ("service", "gateway", "engine", "module", "dashboard")
        ):
            comp_name = clean.split(":")[0].split("-")[0].strip()[:60]
            comp_type = "backend"
            if any(k in lower for k in ("ui", "frontend", "react", "next", "dashboard")):
                comp_type = "frontend"
            elif any(k in lower for k in ("auth", "oauth", "identity")):
                comp_type = "auth"
            elif any(k in lower for k in ("db", "database", "postgres", "mongo")):
                comp_type = "database"
            elif any(k in lower for k in ("ai", "ml", "llm", "embedding", "rag")):
                comp_type = "ai"
            elif any(k in lower for k in ("redis", "queue", "docker", "infra")):
                comp_type = "infra"
            components.append(
                {
                    "name": comp_name,
                    "type": comp_type,
                    "description": clean[:220],
                    "dependencies": [],
                    "evidence": line[:240],
                }
            )
        else:
            requirements.append(
                {
                    "title": clean[:100],
                    "kind": "functional" if current_section == "requirements" else "specification",
                    "detail": clean[:260],
                    "evidence": line[:240],
                }
            )

    # Bound counts cleanly
    return {
        "summary": f"Extracted engineering context from {filename}.",
        "requirements": requirements[:15],
        "components": components[:10],
        "tables": tables[:10],
        "endpoints": endpoints[:12],
        "security": security[:10],
        "infrastructure": infrastructure[:10],
        "conflicts": [],
    }


def _try_llm_extract(
    router: StaticRouter | None,
    markdown: str,
    filename: str,
    project: Project,
) -> dict[str, Any] | None:
    """Attempt structured extraction using configured LLM router; return None if unavailable."""
    if router is None:
        return None
    ws_state = project.workspace_state or {}
    existing_items = [
        str(item.get("name", ""))
        for item in (ws_state.get("items") or [])
        if isinstance(item, dict) and item.get("name")
    ]
    plan = ws_state.get("plan") or {}
    existing_reqs = [str(r) for r in (plan.get("requirements") or [])[:12]]
    prompt = (
        "Analyze this project document and extract structured engineering context updates as strict JSON.\n"
        f"Project: {project.name}\n"
        f"Existing components: {', '.join(existing_items) or 'None'}\n"
        f"Existing requirements: {', '.join(existing_reqs) or 'None'}\n\n"
        "Return ONLY valid JSON with keys:\n"
        "- summary (string)\n"
        "- requirements (list of {title, kind, detail, evidence})\n"
        "- components (list of {name, type (frontend|backend|database|auth|api|infra|external|ai), description, dependencies, evidence})\n"
        "- tables (list of {name, columns (list of strings), detail, evidence})\n"
        "- endpoints (list of {method, path, summary, evidence})\n"
        "- security (list of {control, detail, evidence})\n"
        "- infrastructure (list of {service, detail, evidence})\n"
        "- conflicts (list of {existing, incoming, reason})\n\n"
        f"Document ({filename}):\n{markdown[:8000]}"
    )
    try:
        selection = router.resolve(TaskType.PLANNING)
        resp = selection.provider.complete(
            model=selection.model,
            messages=[
                {"role": "system", "content": "You are Mind's software architecture analyst. Output only valid JSON."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.1,
            max_tokens=1600,
        )
        raw = (resp.content or "").strip()
        match = re.search(r"\{[\s\S]*\}", raw)
        if not match:
            return None
        parsed = json.loads(match.group(0))
        if not isinstance(parsed, dict):
            return None
        return {
            "summary": str(parsed.get("summary") or f"Extracted context from {filename}."),
            "requirements": list(parsed.get("requirements") or []),
            "components": list(parsed.get("components") or []),
            "tables": list(parsed.get("tables") or []),
            "endpoints": list(parsed.get("endpoints") or []),
            "security": list(parsed.get("security") or []),
            "infrastructure": list(parsed.get("infrastructure") or []),
            "conflicts": list(parsed.get("conflicts") or []),
        }
    except Exception:
        return None


def _compute_impact(project: Project, extracted: dict[str, Any]) -> dict[str, Any]:
    """Compute affected workspaces, components, and conflicts against current project state."""
    ws_state = project.workspace_state or {}
    existing_items = [
        item for item in (ws_state.get("items") or []) if isinstance(item, dict) and item.get("kind") == "node"
    ]
    existing_names = {str(item.get("name", "")).strip().lower(): str(item.get("name", "")) for item in existing_items}

    new_components: list[str] = []
    affected_components: list[str] = []
    for comp in extracted.get("components") or []:
        if not isinstance(comp, dict):
            continue
        name = str(comp.get("name") or "").strip()
        if not name:
            continue
        if name.lower() in existing_names:
            affected_components.append(existing_names[name.lower()])
        else:
            new_components.append(name)

    affected_workspaces: list[str] = []
    if new_components or affected_components or extracted.get("requirements"):
        affected_workspaces.extend(["architecture", "graph"])
    if extracted.get("tables"):
        affected_workspaces.append("database")
    if extracted.get("endpoints"):
        affected_workspaces.append("apis")
    if extracted.get("security"):
        affected_workspaces.append("security")
    if extracted.get("infrastructure"):
        affected_workspaces.append("infrastructure")

    # Deduplicate preserving order
    seen: set[str] = set()
    ordered_workspaces = [w for w in affected_workspaces if not (w in seen or seen.add(w))]

    evidence: list[str] = []
    for bucket in ("requirements", "components", "tables", "endpoints", "security", "infrastructure"):
        for entry in extracted.get(bucket) or []:
            if isinstance(entry, dict) and entry.get("evidence"):
                evidence.append(str(entry["evidence"]))
            if len(evidence) >= 6:
                break
        if len(evidence) >= 6:
            break

    return {
        "affected_workspaces": ordered_workspaces,
        "new_components": new_components,
        "affected_components": affected_components,
        "conflicts": list(extracted.get("conflicts") or []),
        "evidence": evidence,
    }


class DocumentIngestionService:
    """Manages document upload, extraction, impact analysis, and central context updates."""

    def __init__(
        self,
        session: Session,
        *,
        router: StaticRouter | None = None,
        storage_root: Path | None = None,
    ) -> None:
        self._session = session
        self._router = router
        self._storage_root = (storage_root or _default_storage_root()).resolve()

    def _require_project(self, project_id: uuid.UUID) -> Project:
        project = self._session.get(Project, project_id)
        if project is None:
            raise NotFoundError(f"Project {project_id} not found.")
        return project

    def list_documents_and_proposals(
        self, *, project_id: uuid.UUID
    ) -> tuple[list[ProjectDocument], list[DocumentContextProposal]]:
        self._require_project(project_id)
        docs = list(
            self._session.scalars(
                select(ProjectDocument)
                .where(ProjectDocument.project_id == project_id)
                .order_by(ProjectDocument.created_at.desc())
            )
        )
        proposals = list(
            self._session.scalars(
                select(DocumentContextProposal)
                .where(DocumentContextProposal.project_id == project_id)
                .order_by(DocumentContextProposal.created_at.desc())
            )
        )
        return docs, proposals

    def ingest_upload(
        self,
        *,
        project_id: uuid.UUID,
        filename: str,
        content_bytes: bytes,
    ) -> tuple[ProjectDocument, DocumentContextProposal | None]:
        project = self._require_project(project_id)
        safe_name = Path(filename.strip()).name
        if not safe_name:
            raise ValidationFailedError("Filename must not be blank.")
        ext = Path(safe_name).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise ValidationFailedError(
                f"Unsupported file format '{ext or 'none'}'. Supported formats: PDF, DOCX, Markdown, TXT."
            )
        if not content_bytes:
            raise ValidationFailedError("Uploaded file is empty.")
        if len(content_bytes) > MAX_FILE_BYTES:
            raise ValidationFailedError("File exceeds maximum allowed size of 10 MB.")

        content_hash = hashlib.sha256(content_bytes).hexdigest()
        existing = self._session.scalar(
            select(ProjectDocument).where(
                ProjectDocument.project_id == project_id,
                ProjectDocument.content_hash == content_hash,
            )
        )
        if existing is not None:
            raise ValidationFailedError(
                f"Document '{existing.filename}' with identical content is already ingested (v{existing.version}). Use Reprocess to analyze it again."
            )

        doc_id = uuid.uuid4()
        project_dir = (self._storage_root / str(project_id)).resolve()
        project_dir.mkdir(parents=True, exist_ok=True)
        dest_path = (project_dir / f"{doc_id}{ext}").resolve()
        if not str(dest_path).startswith(str(project_dir)):
            raise ValidationFailedError("Invalid storage path.")
        dest_path.write_bytes(content_bytes)

        doc = ProjectDocument(
            id=doc_id,
            project_id=project_id,
            filename=safe_name,
            file_ext=ext,
            content_hash=content_hash,
            file_size_bytes=len(content_bytes),
            storage_path=str(dest_path),
            extracted_markdown="",
            ingestion_status="processing",
            version=1,
        )
        self._session.add(doc)
        self._session.flush()

        proposal = self._process_document_record(project=project, doc=doc, content_bytes=content_bytes)
        self._session.commit()
        self._session.refresh(doc)
        if proposal is not None:
            self._session.refresh(proposal)
        return doc, proposal

    def _process_document_record(
        self,
        *,
        project: Project,
        doc: ProjectDocument,
        content_bytes: bytes,
    ) -> DocumentContextProposal | None:
        try:
            converted = convert_document_to_markdown(
                filename=doc.filename,
                content_bytes=content_bytes,
                max_chars=25000,
            )
        except ValidationFailedError as exc:
            doc.ingestion_status = "failed"
            doc.error_message = str(exc)
            doc.last_processed_at = _utc_now()
            return None

        doc.extracted_markdown = converted.markdown
        doc.ingestion_status = "processed"
        doc.error_message = None
        doc.last_processed_at = _utc_now()

        extracted = _try_llm_extract(self._router, converted.markdown, doc.filename, project)
        if extracted is None:
            extracted = _deterministic_extract(converted.markdown, doc.filename)

        impact = _compute_impact(project, extracted)
        proposal = DocumentContextProposal(
            project_id=project.id,
            document_id=doc.id,
            status="pending",
            summary=str(extracted.get("summary") or f"Proposed context update from {doc.filename} (v{doc.version})."),
            extracted_data=extracted,
            impact_analysis=impact,
            applied_items=[],
        )
        self._session.add(proposal)
        return proposal

    def reprocess_document(
        self, *, project_id: uuid.UUID, document_id: uuid.UUID
    ) -> tuple[ProjectDocument, DocumentContextProposal | None]:
        project = self._require_project(project_id)
        doc = self._session.get(ProjectDocument, document_id)
        if doc is None or doc.project_id != project_id:
            raise NotFoundError(f"Document {document_id} not found.")

        path = Path(doc.storage_path)
        if path.exists():
            content_bytes = path.read_bytes()
        elif doc.extracted_markdown:
            content_bytes = doc.extracted_markdown.encode("utf-8")
        else:
            raise ValidationFailedError("Stored document file is missing and cannot be reprocessed.")

        doc.version += 1
        doc.ingestion_status = "processing"
        proposal = self._process_document_record(project=project, doc=doc, content_bytes=content_bytes)
        self._session.commit()
        self._session.refresh(doc)
        if proposal is not None:
            self._session.refresh(proposal)
        return doc, proposal

    def delete_document(self, *, project_id: uuid.UUID, document_id: uuid.UUID) -> None:
        self._require_project(project_id)
        doc = self._session.get(ProjectDocument, document_id)
        if doc is None or doc.project_id != project_id:
            raise NotFoundError(f"Document {document_id} not found.")
        path = Path(doc.storage_path)
        if path.exists():
            try:
                path.unlink()
            except OSError:
                pass
        self._session.delete(doc)
        self._session.commit()

    def approve_proposal(
        self,
        *,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        actor_id: uuid.UUID | None = None,
        selected_categories: list[str] | None = None,
    ) -> DocumentContextProposal:
        project = self._require_project(project_id)
        proposal = self._session.get(DocumentContextProposal, proposal_id)
        if proposal is None or proposal.project_id != project_id:
            raise NotFoundError(f"Proposal {proposal_id} not found.")
        if proposal.status == "approved":
            return proposal

        doc = self._session.get(ProjectDocument, proposal.document_id)
        doc_name = doc.filename if doc else "document"
        doc_ver = doc.version if doc else 1
        extracted = proposal.extracted_data or {}

        allowed = set(selected_categories) if selected_categories else {
            "requirements",
            "components",
            "tables",
            "endpoints",
            "security",
            "infrastructure",
        }

        ws_state = dict(project.workspace_state or {})
        plan = dict(ws_state.get("plan") or {})
        items = list(ws_state.get("items") or [])
        applied: list[str] = []

        # 1. Requirements
        if "requirements" in allowed:
            existing_reqs = list(plan.get("requirements") or [])
            req_lower = {str(r).strip().lower() for r in existing_reqs}
            for req in extracted.get("requirements") or []:
                text = str(req.get("detail") or req.get("title") or "").strip() if isinstance(req, dict) else str(req).strip()
                if text and text.lower() not in req_lower:
                    existing_reqs.append(text)
                    req_lower.add(text.lower())
                    applied.append(f"requirement:{text[:48]}")
            plan["requirements"] = existing_reqs

        # 2. Components -> CanvasNodes (idempotent by name)
        if "components" in allowed:
            existing_node_names = {
                str(i.get("name", "")).strip().lower()
                for i in items
                if isinstance(i, dict) and i.get("kind") == "node"
            }
            valid_types = {"frontend", "backend", "database", "auth", "api", "infra", "external", "ai"}
            node_count = sum(1 for i in items if isinstance(i, dict) and i.get("kind") == "node")
            for comp in extracted.get("components") or []:
                if not isinstance(comp, dict):
                    continue
                name = str(comp.get("name") or "").strip()
                if not name or name.lower() in existing_node_names:
                    continue
                ctype = str(comp.get("type") or "backend").lower()
                if ctype not in valid_types:
                    ctype = "backend"
                col = node_count % 3
                row = node_count // 3
                items.append(
                    {
                        "id": f"node-doc-{uuid.uuid4().hex[:8]}",
                        "kind": "node",
                        "type": ctype,
                        "name": name,
                        "description": str(comp.get("description") or f"Added from {doc_name}"),
                        "x": 140 + col * 240,
                        "y": 140 + row * 140,
                    }
                )
                existing_node_names.add(name.lower())
                node_count += 1
                applied.append(f"component:{name}")

        # 3. Database tables
        if "tables" in allowed:
            existing_tables = list(plan.get("tables") or [])
            table_names = {str(t.get("name", "")).strip().lower() for t in existing_tables if isinstance(t, dict)}
            for tbl in extracted.get("tables") or []:
                if not isinstance(tbl, dict):
                    continue
                tname = str(tbl.get("name") or "").strip()
                if not tname or tname.lower() in table_names:
                    continue
                cols = [str(c) for c in (tbl.get("columns") or ["id uuid pk", "created_at timestamptz"])]
                existing_tables.append({"name": tname, "columns": cols})
                table_names.add(tname.lower())
                applied.append(f"table:{tname}")
            plan["tables"] = existing_tables

        # 4. API endpoints
        if "endpoints" in allowed:
            existing_eps = list(plan.get("endpoints") or [])
            ep_keys = {
                f"{str(e.get('method', 'GET')).upper()} {str(e.get('path', '')).strip()}"
                for e in existing_eps
                if isinstance(e, dict)
            }
            for ep in extracted.get("endpoints") or []:
                if not isinstance(ep, dict):
                    continue
                method = str(ep.get("method") or "GET").upper()
                path = str(ep.get("path") or "").strip()
                key = f"{method} {path}"
                if not path or key in ep_keys:
                    continue
                existing_eps.append(
                    {"method": method, "path": path, "summary": str(ep.get("summary") or f"From {doc_name}")}
                )
                ep_keys.add(key)
                applied.append(f"endpoint:{key}")
            plan["endpoints"] = existing_eps

        # 5. Security controls
        if "security" in allowed:
            existing_sec = list(plan.get("security") or [])
            sec_lower = {str(s).strip().lower() for s in existing_sec}
            for sec in extracted.get("security") or []:
                text = str(sec.get("control") or sec.get("detail") or "").strip() if isinstance(sec, dict) else str(sec).strip()
                if text and text.lower() not in sec_lower:
                    existing_sec.append(text)
                    sec_lower.add(text.lower())
                    applied.append(f"security:{text[:48]}")
            plan["security"] = existing_sec

        # 6. Infrastructure
        if "infrastructure" in allowed:
            existing_infra = list(plan.get("infrastructure") or [])
            infra_lower = {str(x).strip().lower() for x in existing_infra}
            for inf in extracted.get("infrastructure") or []:
                text = str(inf.get("service") or inf.get("detail") or "").strip() if isinstance(inf, dict) else str(inf).strip()
                if text and text.lower() not in infra_lower:
                    existing_infra.append(text)
                    infra_lower.add(text.lower())
                    applied.append(f"infrastructure:{text[:48]}")
            plan["infrastructure"] = existing_infra

        # 7. Keep plan.docs synchronized with ingested doc summary
        existing_docs = [d for d in (plan.get("docs") or []) if isinstance(d, dict) and d.get("id") != f"doc-{proposal.document_id}"]
        existing_docs.append(
            {
                "id": f"doc-{proposal.document_id}",
                "title": f"{doc_name} (v{doc_ver})",
                "body": proposal.summary,
            }
        )
        plan["docs"] = existing_docs

        ws_state["plan"] = plan
        ws_state["items"] = items
        project.workspace_state = ws_state

        # 8. Persist into central ContextRegistry (ContextAttachment) for MCP + Chatbot traceability
        target_node = self._session.scalar(
            select(Node).where(Node.project_id == project_id).order_by(Node.id.asc())
        )
        if target_node is not None:
            ctx_service = ContextRegistryService(self._session)
            ctx_service.attach_context(
                project_id=project_id,
                node_id=target_node.id,
                attachment_type="technical_documentation",
                source=f"document:{doc_name}:v{doc_ver}",
                content={
                    "document_id": str(proposal.document_id),
                    "proposal_id": str(proposal.id),
                    "filename": doc_name,
                    "version": doc_ver,
                    "summary": proposal.summary,
                    "applied_items": applied,
                    "extracted": extracted,
                },
                provenance={
                    "origin": "documentation_ingestion",
                    "document_id": str(proposal.document_id),
                    "proposal_id": str(proposal.id),
                    "filename": doc_name,
                },
                actor_type="human",
                actor_id=actor_id,
                reason=f"Approved context update from ingested document {doc_name}",
            )

        proposal.status = "approved" if len(allowed) >= 6 else "partially_approved"
        proposal.applied_items = applied
        proposal.reviewed_by = actor_id
        proposal.reviewed_at = _utc_now()

        self._session.add(
            AuditEvent(
                project_id=project_id,
                actor_id=actor_id,
                action="documentation.proposal.approved",
                details={
                    "proposal_id": str(proposal.id),
                    "document_id": str(proposal.document_id),
                    "filename": doc_name,
                    "applied_count": len(applied),
                },
            )
        )
        self._session.commit()
        self._session.refresh(proposal)
        return proposal

    def reject_proposal(
        self,
        *,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        actor_id: uuid.UUID | None = None,
    ) -> DocumentContextProposal:
        self._require_project(project_id)
        proposal = self._session.get(DocumentContextProposal, proposal_id)
        if proposal is None or proposal.project_id != project_id:
            raise NotFoundError(f"Proposal {proposal_id} not found.")
        proposal.status = "rejected"
        proposal.reviewed_by = actor_id
        proposal.reviewed_at = _utc_now()
        self._session.add(
            AuditEvent(
                project_id=project_id,
                actor_id=actor_id,
                action="documentation.proposal.rejected",
                details={
                    "proposal_id": str(proposal.id),
                    "document_id": str(proposal.document_id),
                },
            )
        )
        self._session.commit()
        self._session.refresh(proposal)
        return proposal
