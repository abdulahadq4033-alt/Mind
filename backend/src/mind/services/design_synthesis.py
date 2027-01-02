"""AI Project Understanding & Design Synthesis Engine."""

from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.design.adapters import IdeaDesignAdapter
from mind.design.reconcile import reconcile_design_specs
from mind.design.spec import (
    DesignComponentSpec,
    DesignInteractionSpec,
    DesignPageSpec,
    DesignSpecV2,
)
from mind.domain.errors import NotFoundError
from mind.domain.graph import EdgeType, NodeType, Provenance
from mind.domain.proposals import ActorType, CreateEdgeOp, CreateNodeOp, ProposalOperation
from mind.inference.routing import StaticRouter
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.services.context_retrieval import ContextRetrievalService
from mind.services.designs import DesignService
from mind.services.opensource import OpenSourceService
from mind.services.proposals import ProposalService


class DesignSynthesisService:
    """Synthesizes project-specific DesignSpec + Project Context Graph proposals from intent and references."""

    def __init__(self, session: Session, *, router: StaticRouter | None = None) -> None:
        self._session = session
        self._router = router
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._designs = DesignService(session)
        self._opensource = OpenSourceService(session)
        self._proposals = ProposalService(session)

    def synthesize(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        prompt: str,
        design_ids: list[uuid.UUID] | None = None,
        auto_approve: bool = False,
    ) -> dict[str, Any]:
        """Retrieve project + design + repo context, synthesize design, and propose graph updates."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        all_nodes = self._nodes.list_all(project_id=project_id)
        existing_keys = {n.key for n in all_nodes}
        design_ctx = self._designs.get_project_design_context(
            workspace_id=workspace_id, project_id=project_id
        )
        gh_ctx = self._opensource.list_approved_integrations(
            workspace_id=workspace_id, project_id=project_id
        )
        retrieval = ContextRetrievalService(self._session).retrieve(
            workspace_id=workspace_id,
            project_id=project_id,
            query=prompt[:300],
            top_k=5,
            max_nodes=12,
            expand_depth=1,
            for_agent=False,
        )

        # Select relevant design references
        available_designs = design_ctx.get("designs") or []
        selected_designs = available_designs
        if design_ids:
            wanted = {str(d) for d in design_ids}
            selected_designs = [d for d in available_designs if d["id"] in wanted]
        elif re.search(r"\bsecond\b", prompt, re.I) and len(available_designs) >= 2:
            selected_designs = [available_designs[1]]

        idea_spec = IdeaDesignAdapter(self._router).extract(prompt, name=f"{project.name} Synthesis")
        reconcile_input = [
            *selected_designs,
            {"id": "prompt-intent", "name": "User Request", "kind": "idea", "spec": idea_spec.model_dump(mode="json")},
        ]
        reconciled_bundle = reconcile_design_specs(reconcile_input)
        synth_spec = DesignSpecV2.model_validate(reconciled_bundle["reconciled"])

        low = prompt.lower()
        wants_landing = "landing" in low or "scroll" in low
        wants_auth = any(w in low for w in ("auth", "supabase", "login", "sign in", "signup"))
        wants_dashboard = "dashboard" in low

        ops: list[ProposalOperation] = []
        affected_summary: list[str] = []

        def _add_node(key: str, ntype: NodeType, title: str, data: dict[str, Any]) -> None:
            if key in existing_keys:
                return
            existing_keys.add(key)
            ops.append(
                CreateNodeOp(
                    op="create_node",
                    key=key,
                    type=ntype,
                    title=title,
                    data=data,
                    provenance=Provenance.MODEL,
                )
            )
            affected_summary.append(f"{ntype.value}:{title}")

        def _add_edge(src: str, tgt: str, etype: EdgeType) -> None:
            if src in existing_keys and tgt in existing_keys and src != tgt:
                ops.append(
                    CreateEdgeOp(
                        op="create_edge",
                        source_key=src,
                        target_key=tgt,
                        type=etype,
                        provenance=Provenance.MODEL,
                    )
                )

        if wants_landing:
            synth_spec.pages = [
                DesignPageSpec(
                    id="page-landing",
                    name="Landing Page",
                    route="/",
                    layout="Scroll-animated vertical storytelling",
                    sections=[
                        {"id": "hero", "name": "Hero Section", "scrollTrigger": "viewport-enter"},
                        {"id": "features", "name": "Feature Showcase", "scrollTrigger": "pin-and-reveal"},
                        {"id": "demo", "name": "Product Demonstration", "scrollTrigger": "parallax"},
                        {"id": "cta", "name": "Final CTA & Footer", "scrollTrigger": "fade-up"},
                    ],
                    evidence="proposed",
                )
            ]
            synth_spec.interactions.append(
                DesignInteractionSpec(
                    name="LandingScrollTimeline",
                    trigger="scroll",
                    behavior="Progressive section reveal with IntersectionObserver/Motion and prefers-reduced-motion support.",
                    animation={"reverseOnScrollUp": True, "sections": ["hero", "features", "demo", "cta"]},
                    evidence="proposed",
                )
            )
            _add_node("page-landing", NodeType.UI_VIEW, "Landing Page", {"route": "/", "scroll": True})
            _add_node("sec-hero", NodeType.COMPONENT, "Hero Section", {"scrollTrigger": "viewport-enter"})
            _add_node("sec-features", NodeType.COMPONENT, "Feature Section", {"scrollTrigger": "pin-and-reveal"})
            _add_node("sec-cta", NodeType.COMPONENT, "CTA & Footer Section", {"scrollTrigger": "fade-up"})
            _add_edge("page-landing", "sec-hero", EdgeType.DEPENDS_ON)
            _add_edge("page-landing", "sec-features", EdgeType.DEPENDS_ON)
            _add_edge("page-landing", "sec-cta", EdgeType.DEPENDS_ON)

        if wants_dashboard:
            _add_node(
                "ui-dashboard-redesign",
                NodeType.UI_VIEW,
                "Redesigned Dashboard",
                {"route": "/dashboard", "preservesBackend": True},
            )

        if wants_auth:
            _add_node(
                "auth-supabase",
                NodeType.AUTH_RULE,
                "Supabase Authentication",
                {"provider": "supabase", "actor": "authenticated_user"},
            )
            _add_node(
                "ui-login",
                NodeType.UI_VIEW,
                "Login Page",
                {"route": "/login", "usesDesignSpec": True},
            )
            _add_edge("ui-login", "auth-supabase", EdgeType.DEPENDS_ON)
            if "be-api" in existing_keys:
                _add_edge("be-api", "auth-supabase", EdgeType.SECURES)

        # Ensure at least one design-spec node links to the synthesis
        _add_node(
            f"design-synth-{uuid.uuid4().hex[:6]}",
            NodeType.DECISION,
            f"Design Synthesis: {synth_spec.name[:80]}",
            {
                "context": prompt[:300],
                "choice": f"Synthesized DesignSpecV2 for {synth_spec.name[:80]}",
                "consequences": f"Updates {len(ops)} graph operations across project UI/architecture.",
                "prompt": prompt[:300],
                "references_used": [d["name"] for d in selected_designs],
                "github_integrations": [g["source_ref"] for g in (gh_ctx.get("integrations") or [])],
            },
        )

        # Run impact analysis on proposed operations
        impact, current_rev, _ = self._proposals.check_architecture_impact(
            workspace_id=workspace_id,
            project_id=project_id,
            base_revision=project.current_revision,
            operations=ops,
        )

        proposal_row, _ = self._proposals.create_proposal(
            workspace_id=workspace_id,
            project_id=project_id,
            base_revision=current_rev,
            operations=ops,
            rationale=f"Design synthesis for: {prompt[:200]}",
            actor=ActorType.AGENT,
            idempotency_key=f"synth-{uuid.uuid4().hex[:12]}",
        )

        design_record = self._designs.create_design(
            workspace_id=workspace_id,
            project_id=project_id,
            owner_id=owner_id,
            name=synth_spec.name[:180],
            kind="idea",
            spec_payload=synth_spec.model_dump(mode="json"),
            auto_approve=auto_approve,
        )

        approved_revision = project.current_revision
        if auto_approve:
            _, _, rev_row = self._proposals.approve_proposal(
                workspace_id=workspace_id,
                project_id=project_id,
                proposal_id=proposal_row.id,
                decided_by=str(owner_id),
            )
            approved_revision = rev_row.number

        return {
            "proposal_id": str(proposal_row.id),
            "proposal_status": "approved" if auto_approve else proposal_row.status,
            "design_id": str(design_record.id),
            "design_revision": design_record.current_revision,
            "graph_revision": approved_revision,
            "affected_nodes": [item.node_key for item in impact.items],
            "proposed_changes": affected_summary,
            "references_used": [d["name"] for d in selected_designs],
            "retrieval_node_ids": retrieval.get("node_ids", []),
            "conflicts": reconciled_bundle["conflicts"],
            "design_spec": synth_spec.model_dump(mode="json"),
        }
