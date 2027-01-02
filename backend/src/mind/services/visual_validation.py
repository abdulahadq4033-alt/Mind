"""PicassoWeb-inspired visual & architectural validation service."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.design.spec import normalize_design_spec
from mind.domain.errors import NotFoundError
from mind.repositories.models import DesignValidationResultModel
from mind.repositories.projects import ProjectRepository
from mind.services.designs import DesignService


class VisualValidationService:
    """Compare implemented UI/screenshots against an approved DesignSpec revision."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._designs = DesignService(session)

    def validate_implementation(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        design_id: uuid.UUID,
        observed_tokens: dict[str, str] | None = None,
        observed_components: list[str] | None = None,
        observed_routes: list[str] | None = None,
        reference_screenshots: list[dict[str, Any]] | None = None,
        implementation_screenshots: list[dict[str, Any]] | None = None,
    ) -> DesignValidationResultModel:
        """Compare observed implementation properties against DesignSpec and persist result."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        design = self._designs.get_design_in_project(
            workspace_id=workspace_id, project_id=project_id, design_id=design_id
        )
        rev = int(getattr(design, "approved_revision", None) or getattr(design, "current_revision", 1) or 1)
        spec = normalize_design_spec(design.spec_payload, name=design.name, kind=design.kind)

        deviations: list[dict[str, Any]] = []
        instructions: list[str] = []
        obs_tokens = {k.lower(): v.lower() for k, v in (observed_tokens or {}).items()}
        obs_comps = {c.lower() for c in (observed_components or [])}
        obs_routes = set(observed_routes or [])

        if obs_tokens:
            for tok in spec.tokens[:30]:
                if tok.evidence != "observed":
                    continue
                tname = tok.name.lower()
                if tname in obs_tokens and obs_tokens[tname] != tok.value.lower():
                    deviations.append(
                        {
                            "category": "token",
                            "name": tok.name,
                            "expected": tok.value,
                            "observed": obs_tokens[tname],
                        }
                    )
                    instructions.append(
                        f"Update token '{tok.name}' from '{obs_tokens[tname]}' to '{tok.value}'."
                    )

        if observed_components is not None:
            for cmp in spec.components[:25]:
                if cmp.evidence == "observed" and cmp.name.lower() not in obs_comps:
                    deviations.append(
                        {
                            "category": "missing_component",
                            "name": cmp.name,
                            "expected": cmp.role or cmp.kind,
                        }
                    )
                    instructions.append(f"Implement missing component '{cmp.name}' ({cmp.kind}).")

        if observed_routes is not None:
            for page in spec.pages:
                if page.route not in obs_routes:
                    deviations.append(
                        {"category": "missing_route", "route": page.route, "page": page.name}
                    )
                    instructions.append(f"Add missing route '{page.route}' for page '{page.name}'.")

        status = "passed" if not deviations else "deviations_found"
        row = DesignValidationResultModel(
            design_id=design.id,
            project_id=project_id,
            design_revision=rev,
            status=status,
            reference_screenshots=reference_screenshots or [],
            implementation_screenshots=implementation_screenshots or [],
            deviations=deviations,
            correction_instructions=instructions,
            report_payload={
                "design_name": design.name,
                "revision": rev,
                "deviation_count": len(deviations),
                "status": status,
            },
        )
        self._session.add(row)
        self._session.commit()
        self._session.refresh(row)
        return row

    def list_validations(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, design_id: uuid.UUID | None = None
    ) -> list[DesignValidationResultModel]:
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        stmt = select(DesignValidationResultModel).where(
            DesignValidationResultModel.project_id == project_id
        )
        if design_id is not None:
            stmt = stmt.where(DesignValidationResultModel.design_id == design_id)
        return list(self._session.scalars(stmt.order_by(DesignValidationResultModel.created_at.desc())))
