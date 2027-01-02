"""Design-to-Code selective proposal engine (Keep the engineering, apply the imported design)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.design.spec import normalize_design_spec
from mind.domain.errors import NotFoundError
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.services.designs import DesignService


class DesignProposalService:
    """Generates selective, non-destructive Design-to-Code integration proposals."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._designs = DesignService(session)

    def generate_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        design_id: uuid.UUID,
        selected_pages: list[str] | None = None,
        selected_components: list[str] | None = None,
        selected_assets: list[str] | None = None,
    ) -> dict[str, Any]:
        """Compare existing project architecture with DesignSpec and build a selective proposal."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        design_row = self._designs.get_design_in_project(
            workspace_id=workspace_id, project_id=project_id, design_id=design_id
        )
        spec = normalize_design_spec(
            design_row.spec_payload, name=design_row.name, kind=design_row.kind
        )
        existing_nodes = self._nodes.list_all(project_id=project_id)
        state = dict(project.workspace_state or {})
        planning = state.get("planning") if isinstance(state.get("planning"), dict) else {}
        existing_techs = [
            str(t.get("name") if isinstance(t, dict) else t)
            for t in (planning.get("technologies") or [])
            if t
        ]
        existing_routes = [
            str(ep.get("path"))
            for ep in ((state.get("plan") or {}).get("endpoints") or [])
            if isinstance(ep, dict) and ep.get("path")
        ]

        pages = [
            p.model_dump(mode="json")
            for p in spec.pages
            if not selected_pages or p.id in selected_pages or p.name in selected_pages
        ]
        components = [
            c.model_dump(mode="json")
            for c in spec.components
            if not selected_components
            or c.id in selected_components
            or c.name in selected_components
        ]
        assets = [
            a.model_dump(mode="json")
            for a in spec.assets
            if not selected_assets or a.id in selected_assets or a.name in selected_assets
        ]

        files_to_create = [
            f"src/styles/design-tokens-{design_row.kind}.css",
            *[
                f"src/components/design/{c['name'].replace(' ', '')}.tsx"
                for c in components[:12]
                if c.get("name")
            ],
        ]
        files_to_modify = ["src/styles.css", "src/App.tsx"]
        preserve = [
            f"{n.type}:{n.key} ({n.title})"
            for n in existing_nodes
            if n.type in {"api_contract", "data_entity", "auth_rule", "security_control"}
        ]

        proposal = {
            "design_id": str(design_row.id),
            "design_name": design_row.name,
            "design_revision": int(getattr(design_row, "current_revision", 1) or 1),
            "approved_revision": getattr(design_row, "approved_revision", None),
            "project_id": str(project_id),
            "existing_stack": existing_techs,
            "existing_api_routes": existing_routes,
            "existing_functionality_to_preserve": preserve,
            "selected_pages": pages,
            "selected_components": components,
            "selected_assets": assets,
            "token_changes": [t.model_dump(mode="json") for t in spec.tokens[:40]],
            "package_requirements": spec.requirements.packages,
            "files_to_create": files_to_create,
            "files_to_modify": files_to_modify,
            "conflicting_files": [],
            "adaptations": [
                "Map extracted DesignSpec tokens into CSS custom properties without altering API/database contracts.",
                "Preserve all existing backend endpoints, authentication, and data models.",
            ],
            "rollback_info": {
                "strategy": "git_revert_or_restore_previous_revision",
                "previous_approved_revision": getattr(design_row, "approved_revision", None),
            },
            "validation_requirements": [
                "Run frontend TypeScript check and production build.",
                "Verify responsive layouts at 1440px, 768px, and 390px.",
                "Run visual validation against approved DesignSpec revision.",
            ],
        }
        return proposal
