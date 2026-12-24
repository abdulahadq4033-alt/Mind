"""Change proposal, atomic approval, rejection, and revision services."""

from __future__ import annotations

import uuid
from typing import Any

from pydantic import TypeAdapter
from sqlalchemy.orm import Session

from mind.domain.errors import (
    ConflictError,
    InvalidStateError,
    NotFoundError,
    StaleRevisionError,
    ValidationFailedError,
)
from mind.domain.graph import NodeStatus, NodeType, validate_node_data, validate_node_status
from mind.domain.impact import ImpactResult, compute_impact, seed_keys_from_operations
from mind.domain.proposals import (
    ActorType,
    ApprovalDecision,
    CreateEdgeOp,
    CreateNodeOp,
    DeleteEdgeOp,
    NodeState,
    ProposalOperation,
    ProposalStatus,
    RetireNodeOp,
    UpdateNodeOp,
    validate_operations_against_graph,
)
from mind.repositories.approvals import ApprovalRepository
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import Approval, ChangeProposal, Edge, Node, Project, Revision
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.repositories.proposals import ProposalRepository
from mind.repositories.revisions import RevisionRepository

_OPERATIONS_ADAPTER = TypeAdapter(list[ProposalOperation])


class ProposalService:
    """Transactional use cases for proposals, approvals, revisions, and decisions."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)
        self._proposals = ProposalRepository(session)
        self._revisions = RevisionRepository(session)
        self._approvals = ApprovalRepository(session)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def _load_graph_state(
        self, project_id: uuid.UUID
    ) -> tuple[dict[str, NodeState], set[tuple[str, str, str]], dict[uuid.UUID, str]]:
        nodes_list = self._nodes.list_all(project_id=project_id)
        nodes_by_key: dict[str, NodeState] = {}
        key_by_id: dict[uuid.UUID, str] = {}
        for n in nodes_list:
            key_by_id[n.id] = n.key
            nodes_by_key[n.key] = NodeState(
                key=n.key,
                type=NodeType(n.type),
                title=n.title,
                data=dict(n.data),
                status=n.status,
                provenance=n.provenance,
            )

        edges_list = self._edges.list_all(project_id=project_id)
        edge_keys: set[tuple[str, str, str]] = {
            (key_by_id[e.source_id], key_by_id[e.target_id], e.type) for e in edges_list
        }
        return nodes_by_key, edge_keys, key_by_id

    def create_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        base_revision: int,
        operations: list[ProposalOperation],
        rationale: str,
        actor: ActorType,
        idempotency_key: str,
    ) -> tuple[ChangeProposal, bool]:
        """Validate and persist a pending change proposal (idempotent by key)."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)

        cleaned_rationale = rationale.strip()
        if not cleaned_rationale:
            raise ValidationFailedError("Proposal rationale must not be blank.")
        cleaned_key = idempotency_key.strip()
        if not cleaned_key:
            raise ValidationFailedError("idempotency_key must not be blank.")

        serialized_ops = [op.model_dump(mode="json") for op in operations]

        existing = self._proposals.get_by_idempotency_key(
            project_id=project_id,
            idempotency_key=cleaned_key,
        )
        if existing is not None:
            if (
                existing.base_revision == base_revision
                and existing.operations == serialized_ops
                and existing.rationale == cleaned_rationale
                and existing.actor == actor.value
            ):
                return existing, False
            raise ConflictError(
                "Idempotency key already used with a different proposal payload.",
                details={"idempotency_key": cleaned_key},
            )

        if base_revision != project.current_revision:
            raise StaleRevisionError(
                "Proposal base_revision does not match current project revision.",
                details={
                    "base_revision": base_revision,
                    "current_revision": project.current_revision,
                },
            )

        existing_nodes, existing_edges, _ = self._load_graph_state(project_id)
        validate_operations_against_graph(
            operations,
            existing_nodes=existing_nodes,
            existing_edges=existing_edges,
            actor=actor,
        )

        proposal = ChangeProposal(
            project_id=project_id,
            base_revision=base_revision,
            operations=serialized_ops,
            rationale=cleaned_rationale,
            status=ProposalStatus.PENDING.value,
            actor=actor.value,
            idempotency_key=cleaned_key,
        )
        self._proposals.add(proposal)
        self._session.commit()
        return proposal, True

    def approve_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        decided_by: str,
        comment: str | None = None,
    ) -> tuple[ChangeProposal, Approval, Revision]:
        """Atomically lock project, validate, apply operations, and record revision."""
        cleaned_decider = decided_by.strip()
        if not cleaned_decider:
            raise ValidationFailedError("decided_by must not be blank.")

        project = self._projects.get_by_id_for_update(
            workspace_id=workspace_id,
            project_id=project_id,
        )
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        proposal = self._proposals.get_by_id_for_update(
            project_id=project_id,
            proposal_id=proposal_id,
        )
        if proposal is None:
            raise NotFoundError(
                "Proposal not found.",
                details={"project_id": str(project_id), "proposal_id": str(proposal_id)},
            )

        if proposal.status != ProposalStatus.PENDING.value:
            raise InvalidStateError(
                f"Cannot approve proposal in status '{proposal.status}'.",
                details={"status": proposal.status},
            )

        if proposal.base_revision != project.current_revision:
            proposal.status = ProposalStatus.STALE.value
            self._session.commit()
            raise StaleRevisionError(
                "Proposal is stale; project revision has advanced.",
                details={
                    "base_revision": proposal.base_revision,
                    "current_revision": project.current_revision,
                },
            )

        operations = _OPERATIONS_ADAPTER.validate_python(proposal.operations)
        existing_nodes, existing_edges, _ = self._load_graph_state(project_id)
        validate_operations_against_graph(
            operations,
            existing_nodes=existing_nodes,
            existing_edges=existing_edges,
            actor=ActorType.HUMAN,
        )

        self._apply_operations(project_id=project_id, operations=operations)

        project.current_revision += 1
        snapshot = self._build_snapshot(
            project_id=project_id,
            revision_number=project.current_revision,
        )
        revision = Revision(
            project_id=project_id,
            number=project.current_revision,
            proposal_id=proposal.id,
            snapshot=snapshot,
        )
        self._revisions.add(revision)

        proposal.status = ProposalStatus.APPROVED.value
        approval = Approval(
            proposal_id=proposal.id,
            decision=ApprovalDecision.APPROVED.value,
            decided_by=cleaned_decider,
            comment=comment.strip() if comment else None,
        )
        self._approvals.add(approval)
        self._session.commit()
        return proposal, approval, revision

    def _apply_operations(
        self,
        *,
        project_id: uuid.UUID,
        operations: list[ProposalOperation],
    ) -> None:
        nodes_by_key = {n.key: n for n in self._nodes.list_all(project_id=project_id)}

        for op in operations:
            if isinstance(op, CreateNodeOp):
                status = op.status or (
                    "todo" if op.type == NodeType.TASK else NodeStatus.ACTIVE.value
                )
                normalized_data = validate_node_data(op.type, op.data)
                node = Node(
                    project_id=project_id,
                    key=op.key,
                    type=op.type.value,
                    title=op.title,
                    data=normalized_data,
                    status=status,
                    provenance=op.provenance.value,
                )
                self._nodes.add(node)
                nodes_by_key[op.key] = node
            elif isinstance(op, UpdateNodeOp):
                node = nodes_by_key[op.key]
                node_type = NodeType(node.type)
                if op.title is not None:
                    node.title = op.title
                if op.data is not None:
                    node.data = validate_node_data(node_type, op.data)
                if op.status is not None:
                    node.status = validate_node_status(node_type, op.status)
                if op.provenance is not None:
                    node.provenance = op.provenance.value
                self._session.flush()
            elif isinstance(op, RetireNodeOp):
                node = nodes_by_key[op.key]
                node.status = NodeStatus.RETIRED.value
                self._session.flush()
            elif isinstance(op, CreateEdgeOp):
                src = nodes_by_key[op.source_key]
                tgt = nodes_by_key[op.target_key]
                edge = Edge(
                    project_id=project_id,
                    source_id=src.id,
                    target_id=tgt.id,
                    type=op.type.value,
                    provenance=op.provenance.value,
                )
                self._edges.add(edge)
            elif isinstance(op, DeleteEdgeOp):
                src = nodes_by_key[op.source_key]
                tgt = nodes_by_key[op.target_key]
                existing_edge = self._edges.get_by_endpoints(
                    project_id=project_id,
                    source_id=src.id,
                    target_id=tgt.id,
                    edge_type=op.type.value,
                )
                if existing_edge is None:
                    raise ValidationFailedError("Edge to delete does not exist.")
                self._edges.delete(existing_edge)

    def _build_snapshot(self, *, project_id: uuid.UUID, revision_number: int) -> dict[str, Any]:
        nodes_list = self._nodes.list_all(project_id=project_id)
        edges_list = self._edges.list_all(project_id=project_id)
        key_by_id = {n.id: n.key for n in nodes_list}
        return {
            "revision": revision_number,
            "nodes": [
                {
                    "id": str(n.id),
                    "key": n.key,
                    "type": n.type,
                    "title": n.title,
                    "data": n.data,
                    "status": n.status,
                    "provenance": n.provenance,
                }
                for n in nodes_list
            ],
            "edges": [
                {
                    "id": str(e.id),
                    "source_key": key_by_id[e.source_id],
                    "target_key": key_by_id[e.target_id],
                    "type": e.type,
                    "provenance": e.provenance,
                }
                for e in edges_list
            ],
        }

    def reject_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        decided_by: str,
        comment: str | None = None,
    ) -> tuple[ChangeProposal, Approval]:
        """Reject a pending proposal without modifying the graph or revision."""
        cleaned_decider = decided_by.strip()
        if not cleaned_decider:
            raise ValidationFailedError("decided_by must not be blank.")

        project = self._projects.get_by_id_for_update(
            workspace_id=workspace_id,
            project_id=project_id,
        )
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        proposal = self._proposals.get_by_id_for_update(
            project_id=project_id,
            proposal_id=proposal_id,
        )
        if proposal is None:
            raise NotFoundError(
                "Proposal not found.",
                details={"project_id": str(project_id), "proposal_id": str(proposal_id)},
            )

        if proposal.status != ProposalStatus.PENDING.value:
            raise InvalidStateError(
                f"Cannot reject proposal in status '{proposal.status}'.",
                details={"status": proposal.status},
            )

        proposal.status = ProposalStatus.REJECTED.value
        approval = Approval(
            proposal_id=proposal.id,
            decision=ApprovalDecision.REJECTED.value,
            decided_by=cleaned_decider,
            comment=comment.strip() if comment else None,
        )
        self._approvals.add(approval)
        self._session.commit()
        return proposal, approval

    def get_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
    ) -> ChangeProposal:
        """Fetch a single proposal scoped to workspace_id and project_id."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        proposal = self._proposals.get_by_id(project_id=project_id, proposal_id=proposal_id)
        if proposal is None:
            raise NotFoundError(
                "Proposal not found.",
                details={"project_id": str(project_id), "proposal_id": str(proposal_id)},
            )
        return proposal

    def list_proposals(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
        status: str | None = None,
    ) -> tuple[list[ChangeProposal], uuid.UUID | None]:
        """List proposals in a workspace-scoped project."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._proposals.list_page(
            project_id=project_id,
            limit=limit,
            cursor=cursor,
            status=status,
        )

    def list_revisions(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        limit: int = 50,
        cursor: int | None = None,
    ) -> tuple[list[Revision], int | None]:
        """List immutable revisions in a workspace-scoped project."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._revisions.list_page(project_id=project_id, limit=limit, cursor=cursor)

    def get_revision(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        revision_number: int,
    ) -> Revision:
        """Fetch a specific revision by number."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        revision = self._revisions.get_by_number(project_id=project_id, number=revision_number)
        if revision is None:
            raise NotFoundError(
                "Revision not found.",
                details={"project_id": str(project_id), "revision_number": revision_number},
            )
        return revision

    def list_decisions(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[Node], uuid.UUID | None]:
        """List decision (ADR) nodes in a workspace-scoped project."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._nodes.list_page(
            project_id=project_id,
            limit=limit,
            cursor=cursor,
            node_type=NodeType.DECISION.value,
        )

    def check_architecture_impact(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        base_revision: int,
        node_ids: list[uuid.UUID] | None = None,
        operations: list[ProposalOperation] | None = None,
    ) -> tuple[ImpactResult, int, dict[str, uuid.UUID]]:
        """Preview deterministic impact for existing node_ids or proposed operations."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        if base_revision != project.current_revision:
            raise StaleRevisionError(
                "base_revision does not match current project revision.",
                details={
                    "base_revision": base_revision,
                    "current_revision": project.current_revision,
                },
            )
        if (node_ids is None) == (operations is None):
            raise ValidationFailedError("Provide exactly one of node_ids or operations.")

        existing_nodes, existing_edges, key_by_id = self._load_graph_state(project_id)
        id_by_key = {key: nid for nid, key in key_by_id.items()}

        if node_ids is not None:
            if not node_ids:
                raise ValidationFailedError("node_ids must not be empty.")
            seed_keys: list[str] = []
            for nid in node_ids:
                key = key_by_id.get(nid)
                if key is None:
                    raise NotFoundError(
                        "Node not found in project.",
                        details={"node_id": str(nid), "project_id": str(project_id)},
                    )
                seed_keys.append(key)
            result = compute_impact(
                seed_keys=seed_keys,
                valid_node_keys=set(existing_nodes.keys()),
                edges=existing_edges,
                max_depth=5,
            )
            return result, project.current_revision, id_by_key

        assert operations is not None
        validate_operations_against_graph(
            operations,
            existing_nodes=existing_nodes,
            existing_edges=existing_edges,
            actor=ActorType.AGENT,
        )
        valid_keys = set(existing_nodes.keys()) | set(seed_keys_from_operations(operations))
        seed_keys = [k for k in seed_keys_from_operations(operations) if k in existing_nodes]
        if not seed_keys:
            return ImpactResult(items=[], truncated=False), project.current_revision, id_by_key
        result = compute_impact(
            seed_keys=seed_keys,
            valid_node_keys=valid_keys,
            edges=existing_edges,
            max_depth=5,
        )
        return result, project.current_revision, id_by_key
