"""Open Source Explorer service: GitHub search, pinned-commit persistence, and proposals."""

from __future__ import annotations

import uuid
from typing import Any

import httpx
from sqlalchemy.orm import Session

from mind.domain.errors import InvalidStateError, NotFoundError, ProviderError, RateLimitError
from mind.repositories.integrations import IntegrationRepository
from mind.repositories.models import IntegrationProposalRecord, RepositoryImport
from mind.repositories.projects import ProjectRepository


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
