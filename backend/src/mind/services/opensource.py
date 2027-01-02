"""Open Source Explorer service: GitHub search, pinned-commit persistence, and proposals."""

from __future__ import annotations

import json
import re
import uuid
from typing import Any

import httpx
from sqlalchemy.orm import Session

from mind.domain.errors import (
    InvalidStateError,
    NotFoundError,
    ProviderError,
    RateLimitError,
    ValidationFailedError,
)
from mind.inference.context_budget import (
    ContextManager,
    ContextSection,
    compress_history,
    deduplicate_records,
)
from mind.inference.port import TaskType
from mind.inference.routing import StaticRouter
from mind.repositories.integrations import IntegrationRepository
from mind.repositories.models import IntegrationProposalRecord, RepositoryImport
from mind.repositories.projects import ProjectRepository

_PRIORITY_MANIFEST_NAMES = (
    "README.md",
    "README.rst",
    "README.txt",
    "README",
    "pyproject.toml",
    "setup.py",
    "setup.cfg",
    "package.json",
    "requirements.txt",
    "Dockerfile",
    "docker-compose.yml",
)


class OpenSourceService:
    """Backend domain service for Open Source Explorer operations."""

    def __init__(self, session: Session, *, github_token: str | None = None) -> None:
        self._session = session
        self._repo = IntegrationRepository(session)
        self._projects = ProjectRepository(session)
        self._github_token = github_token

    def search_repositories(
        self,
        *,
        query: str,
        language: str | None = None,
        sort: str | None = None,
        page: int = 1,
    ) -> dict[str, Any]:
        """Search public GitHub repositories using server-side GitHub REST API."""
        q = query.strip()
        if language:
            q = f"{q} language:{language.strip()}"

        params: dict[str, str | int] = {"q": q, "per_page": 20, "page": page}
        if sort in {"stars", "updated"}:
            params["sort"] = sort

        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "Mind-Backend",
        }
        if self._github_token:
            headers["Authorization"] = f"Bearer {self._github_token}"

        try:
            with httpx.Client(timeout=12.0) as client:
                resp = client.get(
                    "https://api.github.com/search/repositories",
                    params=params,
                    headers=headers,
                )
        except httpx.HTTPError as exc:
            raise ProviderError(
                f"GitHub search request failed: {exc}",
                code="github_unavailable",
            ) from exc

        if resp.status_code == 429 or (
            resp.status_code == 403 and resp.headers.get("x-ratelimit-remaining") == "0"
        ):
            raise RateLimitError("GitHub rate limit reached. Try again shortly.")
        if resp.status_code >= 400:
            raise ProviderError(
                f"GitHub search returned HTTP {resp.status_code}.",
                code="github_error",
            )

        payload = resp.json()
        raw_items = payload.get("items", []) if isinstance(payload, dict) else []
        items = [
            {
                "id": str(item.get("id", "")),
                "fullName": item.get("full_name", ""),
                "owner": (item.get("owner") or {}).get("login", ""),
                "name": item.get("name", ""),
                "description": item.get("description") or "",
                "url": item.get("html_url", ""),
                "stars": item.get("stargazers_count", 0),
                "forks": item.get("forks_count", 0),
                "language": item.get("language") or "Unknown",
                "license": (item.get("license") or {}).get("spdx_id") or None,
                "defaultBranch": item.get("default_branch", "main"),
                "updatedAt": item.get("updated_at", ""),
                "topics": item.get("topics") or [],
            }
            for item in raw_items
            if isinstance(item, dict)
        ]
        return {
            "items": items,
            "total": payload.get("total_count", len(items)),
            "incomplete": bool(payload.get("incomplete_results", False)),
            "source": "GitHub REST API (FastAPI)",
        }

    def save_repository_import(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner: str,
        repo: str,
        commit_sha: str,
        license_spdx: str | None,
        analysis_payload: dict[str, Any],
    ) -> RepositoryImport:
        """Persist a pinned-commit repository analysis in PostgreSQL."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        record = self._repo.create_repo_import(
            project_id=project_id,
            owner=owner,
            repo=repo,
            commit_sha=commit_sha,
            license_spdx=license_spdx,
            analysis_payload=analysis_payload,
        )
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f"Analyzed {owner}/{repo}@{commit_sha[:7]}.",
        )
        self._session.commit()
        return record

    def list_repository_imports(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[RepositoryImport]:
        """List persisted repository imports for a project."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        return self._repo.list_repo_imports(project_id=project_id)

    def create_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        source_ref: str,
        proposal_payload: dict[str, Any],
    ) -> IntegrationProposalRecord:
        """Persist a pending open-source integration proposal."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self._repo.create_integration_proposal(
            project_id=project_id,
            kind="opensource",
            source_ref=source_ref,
            proposal_payload=proposal_payload,
        )
        self._session.commit()
        return record

    def decide_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        decision: str,
    ) -> IntegrationProposalRecord:
        """Approve, reject, or roll back a persisted open-source integration proposal."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self._repo.get_integration_proposal(
            project_id=project_id, proposal_id=proposal_id
        )
        if record is None or record.kind != "opensource":
            raise NotFoundError("Integration proposal not found.")
        if decision == "approved" and record.status != "pending":
            raise InvalidStateError(f"Cannot approve proposal in status '{record.status}'.")
        if decision == "rejected" and record.status != "pending":
            raise InvalidStateError(f"Cannot reject proposal in status '{record.status}'.")
        if decision == "rolled_back" and record.status != "approved":
            raise InvalidStateError(f"Cannot roll back proposal in status '{record.status}'.")

        updated = self._repo.set_proposal_status(record, status=decision)
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f"Open-source proposal ({record.source_ref}) marked {decision}.",
        )
        self._session.commit()
        return updated

    def list_proposals(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[IntegrationProposalRecord]:
        """List open-source integration proposals for a project."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        return self._repo.list_integration_proposals(project_id=project_id, kind="opensource")

    def _fetch_github_raw_file(
        self, *, owner: str, repo: str, commit_sha: str, path: str
    ) -> str | None:
        clean_path = path.lstrip("/")
        if not clean_path or ".." in clean_path.split("/"):
            return None
        url = f"https://raw.githubusercontent.com/{owner}/{repo}/{commit_sha}/{clean_path}"
        headers = {"User-Agent": "Mind-Backend"}
        if self._github_token:
            headers["Authorization"] = f"Bearer {self._github_token}"
        try:
            with httpx.Client(timeout=8.0, follow_redirects=True) as client:
                resp = client.get(url, headers=headers)
            if resp.status_code == 200 and len(resp.content) <= 250_000:
                return resp.text
        except httpx.HTTPError:
            return None
        return None

    def _select_candidate_paths(
        self,
        *,
        question: str,
        analysis: dict[str, Any],
        selected_node_id: str | None,
    ) -> list[str]:
        all_paths: list[str] = []
        seen: set[str] = set()

        def add_path(p: str) -> None:
            norm = p.strip().lstrip("/")
            if norm and norm not in seen:
                seen.add(norm)
                all_paths.append(norm)

        for name in _PRIORITY_MANIFEST_NAMES:
            add_path(name)

        raw_nodes = analysis.get("nodes")
        nodes: list[Any] = raw_nodes if isinstance(raw_nodes, list) else []
        raw_tree = analysis.get("fileTree")
        tree: list[Any] = raw_tree if isinstance(raw_tree, list) else []

        def walk_tree(entries: list[Any]) -> None:
            for item in entries:
                if not isinstance(item, dict):
                    continue
                if item.get("kind") == "file" and isinstance(item.get("path"), str):
                    add_path(item["path"])
                elif isinstance(item.get("children"), list):
                    walk_tree(item["children"])

        walk_tree(tree)
        for node in nodes:
            if isinstance(node, dict):
                fp = node.get("filePath") or node.get("path")
                if isinstance(fp, str):
                    add_path(fp)

        tokens = [t for t in re.findall(r"[a-z0-9_]{3,}", question.lower())]
        selected_paths: list[str] = []
        if selected_node_id:
            for node in nodes:
                if isinstance(node, dict) and node.get("id") == selected_node_id:
                    fp = node.get("filePath") or node.get("path")
                    if isinstance(fp, str):
                        selected_paths.append(fp)

        scored: list[tuple[int, str]] = []
        priority_lower = {p.lower() for p in _PRIORITY_MANIFEST_NAMES}
        for p in all_paths:
            low = p.lower()
            score = 0
            if low in priority_lower or low.startswith("readme"):
                score += 50
            if p in selected_paths:
                score += 40
            for tok in tokens:
                if tok in low:
                    score += 15
            if any(
                low.endswith(ext)
                for ext in (".py", ".ts", ".tsx", ".js", ".toml", ".json", ".cfg", ".rst", ".md")
            ):
                score += 5
            if "test" in low:
                score -= 2
            scored.append((score, p))

        scored.sort(key=lambda item: (-item[0], len(item[1])))
        return [p for _, p in scored[:12]]

    def ask_repository(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner: str,
        repo: str,
        commit_sha: str,
        question: str,
        history: list[dict[str, str]],
        selected_node_id: str | None,
        analysis: dict[str, Any] | None,
        retrieved_files: list[dict[str, str]],
        project_profile: dict[str, Any] | None,
        inference_router: StaticRouter | None,
    ) -> dict[str, Any]:
        """Answer a grounded repository question using intelligent retrieval + Groq."""
        cleaned_question = question.strip()
        if len(cleaned_question) < 2:
            raise ValidationFailedError("Ask a question about the repository.")

        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        resolved_analysis = analysis or {}
        if not resolved_analysis:
            imports = self._repo.list_repo_imports(project_id=project_id)
            match = next(
                (
                    imp
                    for imp in imports
                    if imp.owner.lower() == owner.lower()
                    and imp.repo.lower() == repo.lower()
                    and imp.commit_sha.startswith(commit_sha)
                ),
                None,
            )
            if match is not None:
                resolved_analysis = match.analysis_payload

        if inference_router is None:
            raise ProviderError("No inference router is configured on the backend.")
        selection = inference_router.resolve(TaskType.SYSTEM_ARCHITECTURE)

        file_map: dict[str, str] = {}
        for item in retrieved_files:
            p = str(item.get("path", "")).strip()
            c = item.get("content")
            if p and isinstance(c, str) and c:
                file_map[p] = c

        candidates = self._select_candidate_paths(
            question=cleaned_question,
            analysis=resolved_analysis,
            selected_node_id=selected_node_id,
        )

        # Fetch missing key manifests/docs/matched files directly from GitHub at pinned commit SHA.
        for path in candidates:
            if len(file_map) >= 12:
                break
            if path in file_map:
                continue
            fetched = self._fetch_github_raw_file(
                owner=owner, repo=repo, commit_sha=commit_sha, path=path
            )
            if fetched is not None:
                file_map[path] = fetched

        excerpts: list[dict[str, str]] = []
        for path in candidates:
            content = file_map.get(path)
            if content is None:
                continue
            lines = content.splitlines()[:110]
            numbered = "\n".join(f"L{idx + 1}: {line}" for idx, line in enumerate(lines))
            excerpts.append({"path": path, "excerpt": numbered[:2800]})
            if len(excerpts) >= 10:
                break

        # Include any extra retrieved_files not in candidates up to 10 total.
        if len(excerpts) < 10:
            used_paths = {e["path"] for e in excerpts}
            for path, content in file_map.items():
                if path in used_paths:
                    continue
                lines = content.splitlines()[:90]
                numbered = "\n".join(f"L{idx + 1}: {line}" for idx, line in enumerate(lines))
                excerpts.append({"path": path, "excerpt": numbered[:2400]})
                if len(excerpts) >= 10:
                    break

        raw_repo_meta = resolved_analysis.get("repository")
        repo_meta: dict[str, Any] = raw_repo_meta if isinstance(raw_repo_meta, dict) else {}
        raw_stack = resolved_analysis.get("stack")
        stack_info: dict[str, Any] = raw_stack if isinstance(raw_stack, dict) else {}
        raw_license = resolved_analysis.get("license")
        license_info: dict[str, Any] = raw_license if isinstance(raw_license, dict) else {}
        raw_nodes_list = resolved_analysis.get("nodes")
        raw_nodes: list[Any] = raw_nodes_list if isinstance(raw_nodes_list, list) else []
        node_summaries = deduplicate_records(
            [
                {
                    "id": n.get("id"),
                    "name": n.get("name"),
                    "type": n.get("type"),
                    "path": n.get("filePath") or n.get("path"),
                }
                for n in raw_nodes[:45]
                if isinstance(n, dict)
            ],
            ("id",),
        )

        system_prompt = (
            "You are Mind's Repository Assistant inside the Open Source Explorer. "
            "Answer the user's question using ONLY the provided repository metadata, "
            "graph nodes, retrieved file excerpts, and current Mind project profile. "
            "Distinguish clearly between: (1) Confirmed facts from retrieved files (cite "
            "file path and line numbers like L1-L20), (2) Reasonable inferences, and "
            "(3) Missing/unverified details. Never hallucinate dependencies or files. "
            "Return one JSON object with exact keys: "
            "answer (string, clear and structured), "
            "citations (array of {path, lineStart, label, nodeId}), "
            "followUps (array of 2-3 short follow-up questions)."
        )
        ctx_mgr = ContextManager()
        sections = [
            ContextSection(
                name="repository",
                priority=1,
                data={
                    "owner": owner,
                    "name": repo,
                    "commit_sha": commit_sha,
                    "description": str(repo_meta.get("description", ""))[:300],
                    "language": repo_meta.get("language", ""),
                    "stack": stack_info,
                    "license": license_info,
                },
            ),
            ContextSection(name="selected_node_id", priority=1, data=selected_node_id),
            ContextSection(name="retrieved_file_excerpts", priority=2, data=excerpts),
            ContextSection(name="graph_nodes_sample", priority=2, data=node_summaries),
            ContextSection(
                name="current_mind_project",
                priority=3,
                data={
                    "name": project.name,
                    "description": project.description[:300],
                    "template_id": project.template_id,
                    "profile": project_profile or {},
                },
            ),
            ContextSection(
                name="conversation_history",
                priority=3,
                data=compress_history(history),
            ),
        ]
        completion, _budgeted = ctx_mgr.complete_with_budget(
            provider=selection.provider,
            model=selection.model,
            system_prompt=system_prompt,
            user_question=cleaned_question,
            sections=sections,
        )
        try:
            parsed = json.loads(completion.content)
        except json.JSONDecodeError:
            parsed = {"answer": completion.content.strip(), "citations": [], "followUps": []}

        answer_text = str(parsed.get("answer") or "").strip() or (
            "No answer returned by the AI model."
        )
        valid_paths = set(file_map.keys())
        node_by_path = {
            str(n["path"]): str(n["id"])
            for n in node_summaries
            if n.get("path") and n.get("id")
        }
        raw_cites = parsed.get("citations") if isinstance(parsed.get("citations"), list) else []
        citations: list[dict[str, Any]] = []
        for c in raw_cites[:8]:
            if not isinstance(c, dict):
                continue
            c_path = str(c.get("path") or "").strip()
            if c_path and c_path not in valid_paths:
                continue
            c_line = c.get("lineStart") if isinstance(c.get("lineStart"), int) else None
            c_nid = c.get("nodeId") or node_by_path.get(c_path)
            c_label = str(c.get("label") or c_path or "Reference")
            if c_path or c_nid:
                citations.append(
                    {
                        "nodeId": c_nid,
                        "label": c_label,
                        "kind": "file",
                        "path": c_path or None,
                        "lineStart": c_line,
                    }
                )

        raw_followups = (
            parsed.get("followUps") if isinstance(parsed.get("followUps"), list) else []
        )
        follow_ups = [str(f).strip() for f in raw_followups[:3] if str(f).strip()]

        return {
            "answer": answer_text,
            "citations": citations,
            "followUps": follow_ups,
            "engine": {
                "mode": "model",
                "label": f"{selection.target.value.upper()} AI",
                "model": selection.model,
                "note": f"Grounded in {len(excerpts)} retrieved files at {commit_sha[:7]}.",
            },
        }

    def _collect_approved_integration_entries(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[dict[str, Any]]:
        """Collect approved open-source integrations from relational proposals and workspace_state."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        proposals = [
            p
            for p in self._repo.list_integration_proposals(project_id=project_id, kind="opensource")
            if p.status == "approved"
        ]
        entries: list[dict[str, Any]] = []
        seen_refs: set[str] = set()
        for p in proposals:
            payload = dict(p.proposal_payload or {})
            repo_info = payload.get("repository") or payload.get("source") or {}
            owner = str(repo_info.get("owner") or "").strip()
            repo = str(repo_info.get("repo") or "").strip()
            commit_sha = str(repo_info.get("commitSha") or repo_info.get("commit_sha") or "").strip()
            source_ref = p.source_ref or (f"{owner}/{repo}@{commit_sha[:7]}" if owner and repo else str(p.id))
            seen_refs.add(source_ref)
            entries.append(
                {
                    "id": str(p.id),
                    "source_ref": source_ref,
                    "status": p.status,
                    "decided_at": p.decided_at.isoformat() if p.decided_at else None,
                    "payload": payload,
                }
            )

        state = dict(project.workspace_state or {})
        for raw in state.get("openSourceIntegrations") or []:
            if not isinstance(raw, dict):
                continue
            repo_info = raw.get("repository") or raw.get("source") or {}
            owner = str(repo_info.get("owner") or "").strip()
            repo = str(repo_info.get("repo") or "").strip()
            commit_sha = str(repo_info.get("commitSha") or repo_info.get("commit_sha") or "").strip()
            source_ref = f"{owner}/{repo}@{commit_sha[:7]}" if owner and repo else str(raw.get("id") or "")
            if source_ref in seen_refs:
                continue
            seen_refs.add(source_ref)
            entries.append(
                {
                    "id": str(raw.get("id") or source_ref),
                    "source_ref": source_ref,
                    "status": "approved",
                    "decided_at": raw.get("appliedAt"),
                    "payload": raw,
                }
            )
        return entries

    def list_approved_integrations(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> dict[str, Any]:
        """List approved GitHub repository integrations and selected components for a project."""
        entries = self._collect_approved_integration_entries(
            workspace_id=workspace_id, project_id=project_id
        )
        imports = self._repo.list_repo_imports(project_id=project_id)
        items: list[dict[str, Any]] = []
        for entry in entries:
            payload = entry["payload"]
            repo_info = payload.get("repository") or payload.get("source") or {}
            files = payload.get("files") if isinstance(payload.get("files"), list) else []
            items.append(
                {
                    "id": entry["id"],
                    "source_ref": entry["source_ref"],
                    "status": entry["status"],
                    "decided_at": entry["decided_at"],
                    "repository": {
                        "owner": repo_info.get("owner"),
                        "repo": repo_info.get("repo"),
                        "full_name": repo_info.get("fullName")
                        or f"{repo_info.get('owner', '')}/{repo_info.get('repo', '')}",
                        "url": repo_info.get("url"),
                        "branch": repo_info.get("branch"),
                        "commit_sha": repo_info.get("commitSha") or repo_info.get("commit_sha"),
                    },
                    "license": payload.get("license") or {},
                    "selected": payload.get("selected") or [],
                    "requirements": payload.get("requirements") or {},
                    "file_count": len(files),
                    "file_paths": [
                        f.get("sourcePath") or f.get("targetPath")
                        for f in files
                        if isinstance(f, dict)
                    ],
                }
            )
        return {
            "project_id": str(project_id),
            "integrations": items,
            "count": len(items),
            "repository_imports": [
                {
                    "id": str(imp.id),
                    "owner": imp.owner,
                    "repo": imp.repo,
                    "commit_sha": imp.commit_sha,
                    "license_spdx": imp.license_spdx,
                    "created_at": imp.created_at.isoformat() if imp.created_at else None,
                }
                for imp in imports
            ],
        }

    def _resolve_relative_import_path(self, source_path: str, spec: str) -> list[str]:
        parts = source_path.split("/")[:-1]
        for seg in spec.split("/"):
            if not seg or seg == ".":
                continue
            if seg == "..":
                if parts:
                    parts.pop()
            else:
                parts.append(seg)
        base = "/".join(parts)
        if not base:
            return []
        if re.search(r"\.[a-z0-9]+$", base, re.IGNORECASE):
            return [base]
        return [
            f"{base}.js",
            f"{base}.jsx",
            f"{base}.ts",
            f"{base}.tsx",
            f"{base}/index.js",
            f"{base}/index.jsx",
            f"{base}/index.ts",
            f"{base}/index.tsx",
        ]

    def get_approved_integration(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        integration_id: str | None = None,
        source_ref: str | None = None,
        resolve_missing_deps: bool = True,
    ) -> dict[str, Any]:
        """Retrieve full source code, dependencies, and provenance for an approved GitHub integration."""
        entries = self._collect_approved_integration_entries(
            workspace_id=workspace_id, project_id=project_id
        )
        if not entries:
            raise NotFoundError(
                "No approved GitHub integrations found for this project.",
                details={"project_id": str(project_id)},
            )

        selected_entry: dict[str, Any] | None = None
        if integration_id:
            for e in entries:
                if e["id"] == integration_id or e["payload"].get("id") == integration_id:
                    selected_entry = e
                    break
        elif source_ref:
            for e in entries:
                if e["source_ref"] == source_ref or source_ref in e["source_ref"]:
                    selected_entry = e
                    break
        elif len(entries) == 1:
            selected_entry = entries[0]
        else:
            raise ValidationFailedError(
                "Multiple approved GitHub integrations exist; specify integration_id or source_ref.",
                details={"available": [e["source_ref"] for e in entries]},
            )

        if selected_entry is None:
            raise NotFoundError(
                "Approved GitHub integration not found.",
                details={
                    "integration_id": integration_id,
                    "source_ref": source_ref,
                    "available": [e["source_ref"] for e in entries],
                },
            )

        payload = dict(selected_entry["payload"])
        repo_info = payload.get("repository") or payload.get("source") or {}
        owner = str(repo_info.get("owner") or "").strip()
        repo = str(repo_info.get("repo") or "").strip()
        commit_sha = str(repo_info.get("commitSha") or repo_info.get("commit_sha") or "").strip()
        files = [
            dict(f)
            for f in (payload.get("files") or [])
            if isinstance(f, dict) and (f.get("sourcePath") or f.get("targetPath"))
        ]

        missing_deps: list[str] = []
        if resolve_missing_deps and owner and repo and commit_sha and files:
            existing_sources = {str(f.get("sourcePath") or "") for f in files}
            repo_slug = f"{owner}-{repo}".lower()
            queue = list(files)
            seen_candidates: set[str] = set()
            while queue and len(files) < 40:
                cur = queue.pop(0)
                content = str(cur.get("content") or "")
                src_path = str(cur.get("sourcePath") or "")
                if not content or not src_path:
                    continue
                specs = re.findall(r"""(?:from|import)\s+['"](\.[^'"]+)['"]""", content)
                for spec in specs:
                    for candidate in self._resolve_relative_import_path(src_path, spec):
                        if candidate in existing_sources or candidate in seen_candidates:
                            break
                        seen_candidates.add(candidate)
                        fetched = self._fetch_github_raw_file(
                            owner=owner, repo=repo, commit_sha=commit_sha, path=candidate
                        )
                        if fetched is not None:
                            dep_entry = {
                                "sourcePath": candidate,
                                "targetPath": f"integrations/{repo_slug}/{candidate}",
                                "bytes": len(fetched.encode("utf-8")),
                                "lines": len(fetched.splitlines()),
                                "truncated": False,
                                "content": fetched,
                                "dependencyOf": src_path,
                            }
                            files.append(dep_entry)
                            existing_sources.add(candidate)
                            queue.append(dep_entry)
                            break
                    else:
                        if spec not in missing_deps:
                            missing_deps.append(spec)

        return {
            "id": selected_entry["id"],
            "source_ref": selected_entry["source_ref"],
            "status": selected_entry["status"],
            "decided_at": selected_entry["decided_at"],
            "repository": {
                "owner": owner,
                "repo": repo,
                "full_name": repo_info.get("fullName") or f"{owner}/{repo}",
                "url": repo_info.get("url"),
                "branch": repo_info.get("branch"),
                "commit_sha": commit_sha,
            },
            "license": payload.get("license") or {},
            "selected": payload.get("selected") or [],
            "requirements": payload.get("requirements") or {},
            "files": files,
            "adaptations": payload.get("adaptations") or [],
            "notes": payload.get("notes") or [],
            "missing_dependencies": missing_deps,
        }
