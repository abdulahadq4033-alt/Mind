"""Pydantic schemas for NLP-driven project planning and workspace generation."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field

Confidence = Literal["high", "medium", "low"]
RequirementSource = Literal["confirmed", "assumed", "recommended"]
Priority = Literal["P0", "P1", "P2"]
ComplexityLevel = Literal["low", "medium", "high"]
RecommendationStatus = Literal["recommended", "accepted", "rejected", "replaced"]
DecisionStatus = Literal["proposed", "accepted", "rejected"]
Severity = Literal["info", "warning", "error"]


class TechAlternative(BaseModel):
    """Alternative technology option with its trade-off."""

    name: str
    why: str = ""


class TechnologyRecommendation(BaseModel):
    """One project-specific technology recommendation."""

    id: str
    category: str
    name: str
    role: str
    purpose: str
    why: str
    advantages: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    alternatives: list[TechAlternative] = Field(default_factory=list)
    compatibility: list[str] = Field(default_factory=list)
    hosting_cost_implications: str = ""
    documentation_url: str | None = None
    confidence: Confidence = "medium"
    uncertainty_note: str | None = None
    status: RecommendationStatus = "recommended"
    replacement_name: str | None = None
    replaced_from: str | None = None


class StackCompatibilityReport(BaseModel):
    """Result of deterministic tech stack compatibility validation."""

    compatible: bool = True
    issues: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class TechStackPlan(BaseModel):
    """Recommended and user-decided technology stack."""

    recommendations: list[TechnologyRecommendation] = Field(default_factory=list)
    compatibility: StackCompatibilityReport = Field(default_factory=StackCompatibilityReport)
    decision_history: list[dict[str, str]] = Field(default_factory=list)


class FunctionalRequirement(BaseModel):
    """Functional requirement extracted from the idea or derived from the category."""

    id: str
    title: str
    description: str
    priority: Priority = "P1"
    source: RequirementSource = "confirmed"
    acceptance_criteria: list[str] = Field(default_factory=list)
    feature: str | None = None


class NonFunctionalRequirement(BaseModel):
    """Non-functional requirement with category and rationale."""

    id: str
    category: str
    requirement: str
    rationale: str
    priority: Priority = "P1"
    source: RequirementSource = "assumed"


class UserRole(BaseModel):
    """An expected user role of the application."""

    name: str
    description: str
    goals: list[str] = Field(default_factory=list)


class ComplexityEstimate(BaseModel):
    """Deterministic complexity estimate with reasons."""

    level: ComplexityLevel = "medium"
    score: int = 0
    reasons: list[str] = Field(default_factory=list)


class PlanOverview(BaseModel):
    """Project overview section of the plan."""

    objective: str
    problem: str
    target_users: list[str] = Field(default_factory=list)
    core_functionality: list[str] = Field(default_factory=list)
    expected_outcome: str


class PlanNode(BaseModel):
    """Architecture graph node inside a plan."""

    key: str
    node_type: str
    category: str
    title: str
    description: str
    position_3d: dict[str, float] = Field(default_factory=lambda: {"x": 0.0, "y": 0.0, "z": 0.0})
    dimensions_3d: dict[str, float] = Field(
        default_factory=lambda: {"w": 18.0, "h": 12.0, "d": 12.0}
    )
    dependencies: list[str] = Field(default_factory=list)
    recommended_tools: list[str] = Field(default_factory=list)
    validation_requirements: list[str] = Field(default_factory=list)
    metadata: dict[str, object] = Field(default_factory=dict)


class PlanEdge(BaseModel):
    """Directed relationship between architecture nodes."""

    source: str
    target: str
    type: str = "depends_on"


class ArchitecturePlan(BaseModel):
    """Architecture section of the plan."""

    summary: str
    nodes: list[PlanNode] = Field(default_factory=list)
    edges: list[PlanEdge] = Field(default_factory=list)


class DatabaseColumn(BaseModel):
    """Column definition for a planned database entity."""

    name: str
    type: str
    nullable: bool = True
    primary_key: bool = False
    unique: bool = False
    note: str = ""


class DatabaseEntity(BaseModel):
    """Planned table or collection."""

    name: str
    purpose: str
    columns: list[DatabaseColumn] = Field(default_factory=list)
    relationships: list[str] = Field(default_factory=list)
    indexes: list[str] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)


class DatabasePlan(BaseModel):
    """Database architecture section of the plan."""

    entities: list[DatabaseEntity] = Field(default_factory=list)
    relationships: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class ApiEndpoint(BaseModel):
    """Planned API endpoint."""

    method: Literal["GET", "POST", "PATCH", "DELETE", "PUT"]
    path: str
    purpose: str
    auth: str = "Required"
    request_model: str | None = None
    response_model: str | None = None


class ApiPlan(BaseModel):
    """API structure section of the plan."""

    style: str = "REST"
    endpoints: list[ApiEndpoint] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class RoadmapPhase(BaseModel):
    """A phase of the implementation roadmap."""

    id: str
    name: str
    objective: str
    tasks: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


class EngineeringTask(BaseModel):
    """An implementable engineering task derived from the plan."""

    id: str
    title: str
    description: str
    category: str
    dependencies: list[str] = Field(default_factory=list)
    priority: Priority = "P1"
    complexity: ComplexityLevel = "medium"
    expected_output: str
    completion_criteria: list[str] = Field(default_factory=list)
    phase_id: str | None = None


class TechDecision(BaseModel):
    """Recorded technical decision and its reasoning."""

    id: str
    title: str
    category: str
    decision: str
    rationale: str
    alternatives_considered: list[str] = Field(default_factory=list)
    status: DecisionStatus = "proposed"


class RiskItem(BaseModel):
    """Technical or product risk with mitigation."""

    id: str
    title: str
    description: str
    severity: Severity = "warning"
    category: str = "technical"
    mitigation: str


class Assumption(BaseModel):
    """Disclosed engineering assumption made when information was missing."""

    text: str
    reason: str = ""


class OpenQuestion(BaseModel):
    """Non-critical follow-up question surfaced to the user."""

    question: str
    why_it_matters: str
    default_assumption: str | None = None


class AmbiguityReport(BaseModel):
    """Summary of ambiguity handling during NLP understanding."""

    missing_information: list[str] = Field(default_factory=list)
    follow_up_questions: list[OpenQuestion] = Field(default_factory=list)
    assumptions: list[Assumption] = Field(default_factory=list)


class WorkspaceSectionDefinition(BaseModel):
    """One content section inside a generated workspace module."""

    id: str
    title: str
    body: str = ""
    items: list[str] = Field(default_factory=list)


class WorkspaceFact(BaseModel):
    """Key/value fact shown in a generated workspace module."""

    key: str
    value: str


class WorkspaceServiceDefinition(BaseModel):
    """Service row shown in a generated workspace module."""

    name: str
    purpose: str
    technology: str


class WorkspaceInitialDataDefinition(BaseModel):
    """Content payload rendered inside a generated workspace module."""

    facts: list[WorkspaceFact] = Field(default_factory=list)
    sections: list[WorkspaceSectionDefinition] = Field(default_factory=list)
    services: list[WorkspaceServiceDefinition] = Field(default_factory=list)
    tasks: list[str] = Field(default_factory=list)


class WorkspaceModuleDefinition(BaseModel):
    """A project-specific workspace module with schema-driven content."""

    id: str
    name: str
    type: str = "custom"
    description: str
    initialData: WorkspaceInitialDataDefinition = Field(
        default_factory=WorkspaceInitialDataDefinition
    )
    requiredComponents: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    relationships: list[str] = Field(default_factory=list)
    configuration: list[WorkspaceFact] = Field(default_factory=list)
    agent_responsibilities: list[str] = Field(default_factory=list)
    relevant_tools: list[str] = Field(default_factory=list)


class ModelDefinition(BaseModel):
    """Model definition referenced by the generated workspace."""

    name: str
    task_type: str
    framework: str
    purpose: str
    status: Literal["recommended", "not_configured", "configured"] = "recommended"
    note: str = ""


class WorkspaceDefinition(BaseModel):
    """Schema-driven, validated workspace definition generated from a plan."""

    name: str
    category: str
    description: str
    navigation: list[str] = Field(default_factory=list)
    modules: list[WorkspaceModuleDefinition] = Field(default_factory=list)
    graph_node_keys: list[str] = Field(default_factory=list)
    documentation_sections: list[str] = Field(default_factory=list)
    model_definitions: list[ModelDefinition] = Field(default_factory=list)
    agent_responsibilities: list[str] = Field(default_factory=list)
    tasks: list[str] = Field(default_factory=list)
    integration_requirements: list[str] = Field(default_factory=list)


class PlanValidationIssue(BaseModel):
    """A validation issue found in the generated plan."""

    code: str
    severity: Severity
    message: str
    field: str | None = None


class PlanValidationReport(BaseModel):
    """Deterministic validation outcome for a plan."""

    valid: bool = True
    issues: list[PlanValidationIssue] = Field(default_factory=list)
    checks_run: list[str] = Field(default_factory=list)


class GenerationMetadata(BaseModel):
    """How the plan was generated, including fallback reasons."""

    engine: Literal["deterministic", "model"] = "deterministic"
    provider: str | None = None
    model: str | None = None
    fallback_reason: str | None = None
    prompt_version: str | None = None
    generated_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())


class ProjectPlan(BaseModel):
    """Complete structured project plan produced from a natural-language idea."""

    id: str
    name: str
    description: str
    category: str
    application_type: str
    intent: str = "build_application"
    overview: PlanOverview
    functional_requirements: list[FunctionalRequirement] = Field(default_factory=list)
    non_functional_requirements: list[NonFunctionalRequirement] = Field(default_factory=list)
    features: list[str] = Field(default_factory=list)
    user_roles: list[UserRole] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    complexity: ComplexityEstimate = Field(default_factory=ComplexityEstimate)
    architecture_requirements: list[str] = Field(default_factory=list)
    architecture: ArchitecturePlan
    database: DatabasePlan = Field(default_factory=DatabasePlan)
    api: ApiPlan = Field(default_factory=ApiPlan)
    tech_stack: TechStackPlan = Field(default_factory=TechStackPlan)
    roadmap: list[RoadmapPhase] = Field(default_factory=list)
    tasks: list[EngineeringTask] = Field(default_factory=list)
    decisions: list[TechDecision] = Field(default_factory=list)
    risks: list[RiskItem] = Field(default_factory=list)
    assumptions: list[Assumption] = Field(default_factory=list)
    open_questions: list[OpenQuestion] = Field(default_factory=list)
    ambiguity: AmbiguityReport = Field(default_factory=AmbiguityReport)
    workspace_definition: WorkspaceDefinition
    validation: PlanValidationReport = Field(default_factory=PlanValidationReport)
    generation_metadata: GenerationMetadata = Field(default_factory=GenerationMetadata)
    classification: dict[str, object] = Field(default_factory=dict)
    repository_references: list[dict[str, object]] = Field(default_factory=list)
    replanning: dict[str, object] = Field(default_factory=dict)


class PlanVersionSummary(BaseModel):
    """Summary of a persisted project plan version."""

    id: str
    project_id: str
    version: int
    change_summary: str = ""
    parent_version: int | None = None
    created_at: str


class PlanVersionResponse(BaseModel):
    """Persisted plan version including full plan and workspace definition."""

    id: str
    project_id: str
    version: int
    source_description: str
    change_summary: str = ""
    parent_version: int | None = None
    plan: ProjectPlan
    workspace_definition: WorkspaceDefinition
    created_at: str


class StackDecisionInput(BaseModel):
    """User decision on one technology recommendation."""

    category: str
    name: str | None = None
    decision: Literal["accept", "reject", "replace"]
    replacement_name: str | None = None
    reason: str = ""


class ReplanImpact(BaseModel):
    """Impact of a replan against the previous persisted plan."""

    added_nodes: list[str] = Field(default_factory=list)
    removed_nodes: list[str] = Field(default_factory=list)
    added_requirements: list[str] = Field(default_factory=list)
    removed_requirements: list[str] = Field(default_factory=list)
    added_entities: list[str] = Field(default_factory=list)
    added_tasks: list[str] = Field(default_factory=list)
    tech_changes: list[str] = Field(default_factory=list)
    added_modules: list[str] = Field(default_factory=list)
    summary: str = ""


class ProjectPlanResponse(BaseModel):
    """REST response wrapping a generated plan and workspace specification."""

    plan: ProjectPlan
    workspace_type: str
    classification: dict[str, object]
    workspace_definition: WorkspaceDefinition
    nodes: list[dict[str, object]]
    dependencies: list[dict[str, str]]
    repository_references: list[dict[str, object]]
    validation: dict[str, object]
    research_provenance: dict[str, object]
    impact: ReplanImpact | None = None


class ReplanResponse(BaseModel):
    """Response for previewing or applying a requirement change."""

    plan: ProjectPlan
    impact: ReplanImpact
    applied: bool
    version: PlanVersionResponse | None = None


class StackDecisionResponse(BaseModel):
    """Response for technology accept/reject/replace decisions."""

    plan: ProjectPlan
    version: PlanVersionResponse | None = None
