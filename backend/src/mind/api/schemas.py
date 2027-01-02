"""Pydantic request and response schemas for workspaces and projects."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from mind.domain.errors import ValidationFailedError
from mind.domain.proposals import ActorType, ProposalOperation
from mind.inference.port import TaskType
from mind.planning.capabilities import CapabilityName


def parse_cursor(cursor: str | None) -> uuid.UUID | None:
    """Parse an optional UUID cursor query parameter."""
    if cursor is None:
        return None
    try:
        return uuid.UUID(cursor)
    except ValueError as exc:
        raise ValidationFailedError(
            "Invalid pagination cursor.",
            details={"cursor": cursor},
        ) from exc


class WorkspaceCreate(BaseModel):
    """Payload to create a workspace."""

    name: str = Field(min_length=1, max_length=200)


class WorkspaceResponse(BaseModel):
    """Serialized workspace representation."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class WorkspaceListResponse(BaseModel):
    """Paginated list of workspaces."""

    items: list[WorkspaceResponse]
    next_cursor: str | None = None


class ProjectCreate(BaseModel):
    """Payload to create a project inside a workspace."""

    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    template_id: str = Field(default="blank", max_length=64)
    status: str = Field(default="Active", max_length=32)
    category: str | None = Field(default=None, max_length=120)
    workspace_state: dict[str, Any] = Field(default_factory=dict)


class ProjectUpdate(BaseModel):
    """Payload to update project metadata or workspace state."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    status: str | None = Field(default=None, max_length=32)
    category: str | None = Field(default=None, max_length=120)
    workspace_state: dict[str, Any] | None = None
    touch_accessed: bool = False
    activity_kind: str | None = Field(default=None, max_length=32)
    activity_message: str | None = Field(default=None, max_length=500)


class ProjectResponse(BaseModel):
    """Serialized project representation."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    description: str = ""
    template_id: str = "blank"
    status: str = "Active"
    category: str | None = None
    workspace_state: dict[str, Any] = Field(default_factory=dict)
    current_revision: int
    created_at: datetime | None = None
    updated_at: datetime | None = None
    last_accessed_at: datetime | None = None


class ActivityEventResponse(BaseModel):
    """Serialized activity log entry."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    kind: str
    message: str
    created_at: datetime


class ActivityListResponse(BaseModel):
    """List of recent workspace activity events."""

    items: list[ActivityEventResponse]


class ProjectListResponse(BaseModel):
    """Paginated list of projects."""

    items: list[ProjectResponse]
    next_cursor: str | None = None


class NodeResponse(BaseModel):
    """Serialized graph node."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    key: str
    type: str
    title: str
    data: dict[str, Any]
    status: str
    provenance: str


class NodeListResponse(BaseModel):
    """Paginated list of graph nodes."""

    items: list[NodeResponse]
    next_cursor: str | None = None


class EdgeResponse(BaseModel):
    """Serialized graph edge."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    source_id: uuid.UUID
    target_id: uuid.UUID
    type: str
    provenance: str


class EdgeListResponse(BaseModel):
    """Paginated list of graph edges."""

    items: list[EdgeResponse]
    next_cursor: str | None = None


class ProposalCreate(BaseModel):
    """Payload to create a graph change proposal."""

    base_revision: int = Field(ge=0)
    operations: list[ProposalOperation] = Field(min_length=1)
    rationale: str = Field(min_length=1)
    actor: ActorType = ActorType.HUMAN
    idempotency_key: str = Field(min_length=1, max_length=200)


class ProposalResponse(BaseModel):
    """Serialized change proposal."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    base_revision: int
    operations: list[dict[str, Any]]
    rationale: str
    status: str
    actor: str
    idempotency_key: str


class ProposalListResponse(BaseModel):
    """Paginated list of change proposals."""

    items: list[ProposalResponse]
    next_cursor: str | None = None


class DecisionActionRequest(BaseModel):
    """Payload to approve or reject a change proposal."""

    decided_by: str = Field(min_length=1, max_length=120)
    comment: str | None = None


class ApprovalResponse(BaseModel):
    """Serialized approval or rejection record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    proposal_id: uuid.UUID
    decision: str
    decided_by: str
    comment: str | None
    decided_at: datetime


class RevisionResponse(BaseModel):
    """Serialized immutable revision snapshot."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    number: int
    proposal_id: uuid.UUID | None
    snapshot: dict[str, Any]
    created_at: datetime


class RevisionListResponse(BaseModel):
    """Paginated list of revisions."""

    items: list[RevisionResponse]
    next_cursor: str | None = None


class ApprovalResultResponse(BaseModel):
    """Response returned when a proposal is approved."""

    proposal: ProposalResponse
    approval: ApprovalResponse
    revision: RevisionResponse


class RejectionResultResponse(BaseModel):
    """Response returned when a proposal is rejected."""

    proposal: ProposalResponse
    approval: ApprovalResponse


class PlanningDraftRequest(BaseModel):
    """Request to draft a change proposal using the configured inference pipeline."""

    task_type: TaskType
    prompt: str = Field(min_length=1, max_length=4000)
    idempotency_key: str = Field(min_length=1, max_length=200)


class InferenceMetricsResponse(BaseModel):
    """Telemetry returned alongside a drafted proposal."""

    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    latency_ms: int
    repaired: bool


class PlanningDraftResponse(BaseModel):
    """Response containing the pending proposal and inference metrics."""

    proposal: ProposalResponse
    metrics: InferenceMetricsResponse


class TraceabilityItemResponse(BaseModel):
    """A task reachable from a requirement node."""

    task_key: str
    task_title: str
    task_status: str
    distance: int
    path: list[str]


class TraceabilityResponse(BaseModel):
    """Requirement-to-task traceability response."""

    requirement_key: str
    tasks: list[TraceabilityItemResponse]


class DriftCheckRequest(BaseModel):
    """Request to compare approved graph nodes against OpenAPI paths and DB schema."""

    openapi_paths: dict[str, dict[str, Any]] | None = None
    check_db_schema: bool = True


class CodebaseDriftRequest(BaseModel):
    """Request to compare approved component nodes against a Python package."""

    package_name: str = Field(min_length=1, max_length=120)


class DriftItemResponse(BaseModel):
    """Single detected API or schema discrepancy."""

    kind: str
    node_key: str | None
    target: str
    detail: str


class DriftCheckResponse(BaseModel):
    """List of detected drift items."""

    items: list[DriftItemResponse]


class ContextPackRequest(BaseModel):
    """Request to build a budgeted context pack around seed node keys."""

    seed_keys: list[str] = Field(min_length=1, max_length=20)
    max_nodes: int = Field(default=20, ge=1, le=200)
    max_chars: int = Field(default=4000, ge=100, le=50000)


class ContextPackResponse(BaseModel):
    """Budgeted subgraph package."""

    nodes: list[dict[str, Any]]
    edges: list[dict[str, str]]
    total_chars: int
    truncated: bool


class CriticalNodeResponse(BaseModel):
    """Node ranked by NetworkX centrality and degree."""

    key: str
    node_type: str
    title: str
    in_degree: int
    out_degree: int
    centrality: float


class GraphSummaryResponse(BaseModel):
    """Project-wide NetworkX structural analysis summary."""

    node_count: int
    edge_count: int
    cycles: list[list[str]]
    task_dag_valid: bool
    task_cycles: list[list[str]]
    disconnected_components: list[list[str]]
    critical_nodes: list[CriticalNodeResponse]


class NodeImpactAnalysisResponse(BaseModel):
    """Direct vs. transitive impact, upstream/downstream, and shortest paths."""

    seed_key: str
    direct_affected: list[str]
    transitive_affected: list[str]
    upstream_dependencies: list[str]
    downstream_dependents: list[str]
    shortest_paths: dict[str, list[str]]


class SelectionItemInput(BaseModel):
    """Selected workspace element passed by the unified frontend SelectionContext."""

    id: str = Field(min_length=1, max_length=220)
    kind: str = Field(min_length=1, max_length=64)
    module: str = Field(default="architecture", max_length=64)
    name: str = Field(min_length=1, max_length=300)
    description: str | None = Field(default=None, max_length=2000)
    metadata: dict[str, Any] = Field(default_factory=dict)


class GraphQueryRequest(BaseModel):
    """Grounded natural-language query or modification request over Project Context Graph."""

    prompt: str = Field(min_length=1, max_length=2000)
    nodes: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    edges: list[dict[str, Any]] = Field(default_factory=list, max_length=1000)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=20)
    selections: list[SelectionItemInput] = Field(default_factory=list, max_length=20)
    pending_proposal: dict[str, Any] | None = None


class GraphQueryEngineInfo(BaseModel):
    """Metadata describing which engine answered a graph query."""

    mode: str
    label: str
    note: str
    model: str | None = None


class GraphQueryResponse(BaseModel):
    """Structured answer referencing matching graph node and edge IDs."""

    answer: str
    node_ids: list[str] = Field(default_factory=list)
    edge_ids: list[str] = Field(default_factory=list)
    proposal: dict[str, Any] | None = None
    action_proposal: dict[str, Any] | None = None
    engine: GraphQueryEngineInfo


class PlanningSessionCreateRequest(BaseModel):
    """Request to create and execute a Planning Agent session."""

    objective: str = Field(min_length=1, max_length=4000)
    requested_capabilities: list[CapabilityName] | None = None


class PlanningSessionResponse(BaseModel):
    """Serialized Planning Agent session with execution metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    objective: str
    status: str
    base_revision: int
    selected_capabilities: list[str]
    completed_capabilities: list[str]
    execution_log: list[dict[str, Any]]
    proposal_id: uuid.UUID | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class PlanningSessionListResponse(BaseModel):
    """Paginated list of planning sessions."""

    items: list[PlanningSessionResponse]
    next_cursor: str | None = None


class PlanningIngestRequest(BaseModel):
    """Request to ingest a base64-encoded document and run a planning session."""

    filename: str = Field(min_length=1, max_length=255)
    content_base64: str = Field(min_length=1)
    objective: str = Field(min_length=1, max_length=1000)
    requested_capabilities: list[CapabilityName] | None = None


class PlanningIngestResponse(BaseModel):
    """Response containing the resulting planning session and ingestion metadata."""

    session: PlanningSessionResponse
    filename: str
    ingested_char_count: int
    truncated: bool
