"""Deterministic sequential orchestrator for the Mind Planning Agent."""

from __future__ import annotations

import logging
import sys
from dataclasses import dataclass
from typing import Any

from pydantic import TypeAdapter
from sqlalchemy.orm import Session

from mind.domain.errors import MindError, ValidationFailedError
from mind.domain.graph import EdgeType, NodeStatus, NodeType, validate_node_data
from mind.domain.proposals import (
    ActorType,
    CreateEdgeOp,
    CreateNodeOp,
    DeleteEdgeOp,
    NodeState,
    ProposalOperation,
    RetireNodeOp,
    UpdateNodeOp,
    validate_operations_against_graph,
)
from mind.inference.pipeline import InferencePipeline
from mind.inference.routing import StaticRouter
from mind.planning.capabilities import (
    CAPABILITY_REGISTRY,
    CapabilityName,
    CapabilityOutput,
    CapabilitySpec,
)
from mind.planning.context import assemble_bounded_context
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import PlanningSession, Project
from mind.repositories.nodes import NodeRepository
from mind.repositories.planning_sessions import PlanningSessionRepository
from mind.repositories.proposals import ProposalRepository
from mind.services.proposals import ProposalService

logging.basicConfig(stream=sys.stderr, level=logging.INFO)
logger = logging.getLogger("mind.planning.orchestrator")

_OPS_ADAPTER = TypeAdapter(list[ProposalOperation])


@dataclass(frozen=True)
class CapabilityExecutionRecord:
    """Structured metadata recorded for each capability execution."""

    session_id: str
    capability: str
    capability_version: str
    prompt_version: str
    model: str | None
    status: str
    validation_passed: bool
    context_refs: list[dict[str, Any]]
    error: str | None = None


def apply_operations_overlay(
    operations: list[ProposalOperation],
    *,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
) -> None:
    """Apply validated operations to an in-memory working graph overlay."""
    for op in operations:
        if isinstance(op, CreateNodeOp):
            status = op.status or ("todo" if op.type == NodeType.TASK else NodeStatus.ACTIVE.value)
            nodes_by_key[op.key] = NodeState(
                key=op.key,
                type=op.type,
                title=op.title,
                data=validate_node_data(op.type, op.data),
                status=status,
                provenance=op.provenance.value,
            )
        elif isinstance(op, UpdateNodeOp):
            node = nodes_by_key[op.key]
            if op.title is not None:
                node.title = op.title
            if op.data is not None:
                node.data = validate_node_data(node.type, op.data)
            if op.status is not None:
                node.status = op.status
            if op.provenance is not None:
                node.provenance = op.provenance.value
        elif isinstance(op, RetireNodeOp):
            nodes_by_key[op.key].status = NodeStatus.RETIRED.value
        elif isinstance(op, CreateEdgeOp):
            edges.add((op.source_key, op.target_key, op.type.value))
        elif isinstance(op, DeleteEdgeOp):
            edges.discard((op.source_key, op.target_key, op.type.value))


def validate_capability_output(
    *,
    spec: CapabilitySpec,
    output: CapabilityOutput,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
) -> None:
    """Validate capability output for schema, graph refs, types, and decision conflicts."""
    validate_operations_against_graph(
        output.operations,
        existing_nodes=nodes_by_key,
        existing_edges=edges,
        actor=ActorType.MODEL,
    )

    # Identify nodes constrained by active approved decisions.
    decision_constrained: dict[str, list[str]] = {}
    for src, tgt, etype in edges:
        if etype == EdgeType.CONSTRAINS.value:
            src_node = nodes_by_key.get(src)
            if src_node is not None and src_node.type == NodeType.DECISION:
                decision_constrained.setdefault(tgt, []).append(src)

    creates_decision = any(
        isinstance(op, CreateNodeOp) and op.type == NodeType.DECISION for op in output.operations
    )

    for op in output.operations:
        if isinstance(op, CreateNodeOp):
            if op.type not in spec.allowed_output_types:
                raise ValidationFailedError(
                    f"Capability '{spec.name.value}' cannot create node type '{op.type.value}'.",
                    details={"capability": spec.name.value, "node_type": op.type.value},
                )
            if op.type == NodeType.DECISION and op.data.get("decision_status") == "accepted":
                raise ValidationFailedError(
                    "Model-proposed decisions must start as 'proposed', not 'accepted'."
                )
        elif isinstance(op, RetireNodeOp):
            if op.key in decision_constrained and not creates_decision:
                raise ValidationFailedError(
                    f"Cannot retire '{op.key}' without addressing constraining decision(s).",
                    details={
                        "key": op.key,
                        "decisions": decision_constrained[op.key],
                    },
                )


class PlanningOrchestrator:
    """Deterministic sequential orchestrator with checkpointing and resume."""

    def __init__(self, session: Session, *, router: StaticRouter) -> None:
        self._session = session
        self._pipeline = InferencePipeline(router)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)
        self._proposals = ProposalRepository(session)
        self._sessions = PlanningSessionRepository(session)
        self._proposal_service = ProposalService(session)

    def execute_session(
        self,
        *,
        workspace_id: Any,
        project: Project,
        planning_session: PlanningSession,
    ) -> PlanningSession:
        """Execute remaining capabilities sequentially and create one pending proposal."""
        planning_session.status = "running"
        planning_session.error_message = None
        self._session.commit()

        # Load approved graph state + replay already-completed draft operations for resume.
        db_nodes = self._nodes.list_all(project_id=project.id)
        key_by_id = {n.id: n.key for n in db_nodes}
        node_ids_by_key = {n.key: str(n.id) for n in db_nodes}
        nodes_by_key = {
            n.key: NodeState(
                key=n.key,
                type=NodeType(n.type),
                title=n.title,
                data=dict(n.data),
                status=n.status,
                provenance=n.provenance,
            )
            for n in db_nodes
        }
        edges: set[tuple[str, str, str]] = {
            (key_by_id[e.source_id], key_by_id[e.target_id], e.type)
            for e in self._edges.list_all(project_id=project.id)
        }

        prior_ops_raw = list(planning_session.draft_operations)
        if prior_ops_raw:
            prior_ops = _OPS_ADAPTER.validate_python(prior_ops_raw)
            apply_operations_overlay(prior_ops, nodes_by_key=nodes_by_key, edges=edges)

        pending_props, _ = self._proposals.list_page(
            project_id=project.id, limit=5, status="pending"
        )
        pending_rationales = [p.rationale for p in pending_props]

        completed = list(planning_session.completed_capabilities)
        exec_log = list(planning_session.execution_log)

        for cap_raw in planning_session.selected_capabilities:
            if cap_raw in completed:
                continue
            cap_name = CapabilityName(cap_raw)
            spec = CAPABILITY_REGISTRY[cap_name]
            ctx = assemble_bounded_context(
                objective=planning_session.objective,
                project_name=project.name,
                base_revision=planning_session.base_revision,
                capability=spec,
                nodes_by_key=nodes_by_key,
                node_ids_by_key=node_ids_by_key,
                edges=edges,
                pending_proposal_rationales=pending_rationales,
                prior_operations=prior_ops_raw,
            )
            refs_dicts = [
                {
                    "node_id": r.node_id,
                    "key": r.key,
                    "node_type": r.node_type,
                    "source": r.source,
                }
                for r in ctx.references
            ]

            model_id: str | None = None
            try:
                output, metrics = self._pipeline.generate(
                    task_type=spec.task_type,
                    output_schema=CapabilityOutput,
                    input_data=ctx.payload,
                    prompt_version=spec.prompt_version,
                )
                model_id = metrics.model
                validate_capability_output(
                    spec=spec,
                    output=output,
                    nodes_by_key=nodes_by_key,
                    edges=edges,
                )
                apply_operations_overlay(output.operations, nodes_by_key=nodes_by_key, edges=edges)
                prior_ops_raw.extend(op.model_dump(mode="json") for op in output.operations)
                completed.append(cap_raw)
                exec_log.append(
                    CapabilityExecutionRecord(
                        session_id=str(planning_session.id),
                        capability=spec.name.value,
                        capability_version=spec.version,
                        prompt_version=spec.prompt_version,
                        model=model_id,
                        status="completed",
                        validation_passed=True,
                        context_refs=refs_dicts,
                    ).__dict__
                )
                planning_session.completed_capabilities = list(completed)
                planning_session.draft_operations = list(prior_ops_raw)
                planning_session.execution_log = list(exec_log)
                self._session.commit()
            except MindError as exc:
                exec_log.append(
                    CapabilityExecutionRecord(
                        session_id=str(planning_session.id),
                        capability=spec.name.value,
                        capability_version=spec.version,
                        prompt_version=spec.prompt_version,
                        model=model_id,
                        status="failed",
                        validation_passed=False,
                        context_refs=refs_dicts,
                        error=f"{exc.code}: {exc.message}",
                    ).__dict__
                )
                planning_session.execution_log = list(exec_log)
                planning_session.status = "failed"
                planning_session.error_message = f"{exc.code}: {exc.message}"
                self._session.commit()
                logger.warning(
                    "planning_session=%s capability=%s failed=%s",
                    planning_session.id,
                    spec.name.value,
                    exc.code,
                )
                return planning_session

        # All selected capabilities succeeded -> create one consolidated pending proposal.
        consolidated_ops = _OPS_ADAPTER.validate_python(prior_ops_raw)
        rationale = f"[planning_session:{planning_session.id}] {planning_session.objective[:1800]}"
        try:
            proposal, _created = self._proposal_service.create_proposal(
                workspace_id=workspace_id,
                project_id=project.id,
                base_revision=planning_session.base_revision,
                operations=consolidated_ops,
                rationale=rationale,
                actor=ActorType.MODEL,
                idempotency_key=f"planning-session-{planning_session.id}",
            )
        except MindError as exc:
            planning_session.status = "failed"
            planning_session.error_message = f"{exc.code}: {exc.message}"
            self._session.commit()
            return planning_session

        planning_session.proposal_id = proposal.id
        planning_session.status = "completed"
        self._session.commit()
        return planning_session
