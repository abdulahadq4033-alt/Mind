"""Typed planning capability contracts and deterministic capability selection."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from pydantic import BaseModel, Field

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import NodeType
from mind.domain.proposals import ProposalOperation
from mind.inference.port import TaskType
from mind.inference.prompts import PROMPT_VERSION


class CapabilityName(StrEnum):
    """Registered Planning Agent capabilities in canonical execution order."""

    REQUIREMENTS_ANALYSIS = "requirements_analysis"
    FEATURE_DECOMPOSITION = "feature_decomposition"
    ARCHITECTURE_DESIGN = "architecture_design"
    DATABASE_DESIGN = "database_design"
    API_DESIGN = "api_design"
    AUTH_SECURITY_PLANNING = "auth_security_planning"
    IMPLEMENTATION_PLANNING = "implementation_planning"
    RISK_ANALYSIS = "risk_analysis"


class CapabilityOutput(BaseModel):
    """Structured output contract returned by every planning capability."""

    summary: str = Field(min_length=1, max_length=2000)
    operations: list[ProposalOperation] = Field(min_length=1, max_length=25)
    assumptions: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


@dataclass(frozen=True)
class CapabilitySpec:
    """Declarative specification for a single planning capability."""

    name: CapabilityName
    version: str
    task_type: TaskType
    prompt_version: str
    required_node_types: tuple[NodeType, ...]
    allowed_output_types: tuple[NodeType, ...]
    depends_on: tuple[CapabilityName, ...]
    keywords: tuple[str, ...]


CAPABILITY_REGISTRY: dict[CapabilityName, CapabilitySpec] = {
    CapabilityName.REQUIREMENTS_ANALYSIS: CapabilitySpec(
        name=CapabilityName.REQUIREMENTS_ANALYSIS,
        version="1.0",
        task_type=TaskType.REQUIREMENTS,
        prompt_version=PROMPT_VERSION,
        required_node_types=(NodeType.REQUIREMENT, NodeType.DECISION),
        allowed_output_types=(NodeType.REQUIREMENT, NodeType.DECISION),
        depends_on=(),
        keywords=("requirement", "idea", "blueprint", "scope", "goal", "app", "system"),
    ),
    CapabilityName.FEATURE_DECOMPOSITION: CapabilitySpec(
        name=CapabilityName.FEATURE_DECOMPOSITION,
        version="1.0",
        task_type=TaskType.REQUIREMENTS,
        prompt_version=PROMPT_VERSION,
        required_node_types=(NodeType.REQUIREMENT, NodeType.COMPONENT, NodeType.DECISION),
        allowed_output_types=(NodeType.REQUIREMENT, NodeType.COMPONENT, NodeType.UI_VIEW),
        depends_on=(CapabilityName.REQUIREMENTS_ANALYSIS,),
        keywords=("feature", "decompose", "module", "ui", "frontend", "ux", "blueprint"),
    ),
    CapabilityName.ARCHITECTURE_DESIGN: CapabilitySpec(
        name=CapabilityName.ARCHITECTURE_DESIGN,
        version="1.0",
        task_type=TaskType.SYSTEM_ARCHITECTURE,
        prompt_version=PROMPT_VERSION,
        required_node_types=(NodeType.REQUIREMENT, NodeType.COMPONENT, NodeType.DECISION),
        allowed_output_types=(
            NodeType.COMPONENT,
            NodeType.INFRASTRUCTURE,
            NodeType.DECISION,
        ),
        depends_on=(CapabilityName.FEATURE_DECOMPOSITION,),
        keywords=("architecture", "component", "service", "infra", "blueprint", "system"),
    ),
    CapabilityName.DATABASE_DESIGN: CapabilitySpec(
        name=CapabilityName.DATABASE_DESIGN,
        version="1.0",
        task_type=TaskType.DATABASE,
        prompt_version=PROMPT_VERSION,
        required_node_types=(
            NodeType.COMPONENT,
            NodeType.DATA_ENTITY,
            NodeType.DECISION,
        ),
        allowed_output_types=(NodeType.DATA_ENTITY, NodeType.DECISION),
        depends_on=(CapabilityName.ARCHITECTURE_DESIGN,),
        keywords=("database", "data", "schema", "model", "entity", "table", "blueprint"),
    ),
    CapabilityName.API_DESIGN: CapabilitySpec(
        name=CapabilityName.API_DESIGN,
        version="1.0",
        task_type=TaskType.API,
        prompt_version=PROMPT_VERSION,
        required_node_types=(
            NodeType.COMPONENT,
            NodeType.DATA_ENTITY,
            NodeType.API_CONTRACT,
            NodeType.DECISION,
        ),
        allowed_output_types=(NodeType.API_CONTRACT, NodeType.DECISION),
        depends_on=(CapabilityName.DATABASE_DESIGN,),
        keywords=("api", "endpoint", "rest", "contract", "service", "blueprint"),
    ),
    CapabilityName.AUTH_SECURITY_PLANNING: CapabilitySpec(
        name=CapabilityName.AUTH_SECURITY_PLANNING,
        version="1.0",
        task_type=TaskType.SECURITY,
        prompt_version=PROMPT_VERSION,
        required_node_types=(
            NodeType.API_CONTRACT,
            NodeType.AUTH_RULE,
            NodeType.SECURITY_CONTROL,
            NodeType.DECISION,
        ),
        allowed_output_types=(
            NodeType.AUTH_RULE,
            NodeType.SECURITY_CONTROL,
            NodeType.DECISION,
        ),
        depends_on=(CapabilityName.API_DESIGN,),
        keywords=("auth", "security", "rbac", "permission", "login", "token", "blueprint"),
    ),
    CapabilityName.IMPLEMENTATION_PLANNING: CapabilitySpec(
        name=CapabilityName.IMPLEMENTATION_PLANNING,
        version="1.0",
        task_type=TaskType.TASK_PLANNING,
        prompt_version=PROMPT_VERSION,
        required_node_types=(
            NodeType.REQUIREMENT,
            NodeType.COMPONENT,
            NodeType.API_CONTRACT,
            NodeType.TASK,
        ),
        allowed_output_types=(NodeType.TASK,),
        depends_on=(CapabilityName.API_DESIGN, CapabilityName.AUTH_SECURITY_PLANNING),
        keywords=("task", "plan", "sequence", "implement", "roadmap", "blueprint"),
    ),
    CapabilityName.RISK_ANALYSIS: CapabilitySpec(
        name=CapabilityName.RISK_ANALYSIS,
        version="1.0",
        task_type=TaskType.VALIDATION,
        prompt_version=PROMPT_VERSION,
        required_node_types=(
            NodeType.REQUIREMENT,
            NodeType.COMPONENT,
            NodeType.SECURITY_CONTROL,
            NodeType.TASK,
            NodeType.DECISION,
        ),
        allowed_output_types=(NodeType.DECISION, NodeType.REQUIREMENT),
        depends_on=(CapabilityName.IMPLEMENTATION_PLANNING,),
        keywords=("risk", "tradeoff", "constraint", "validate", "audit", "blueprint"),
    ),
}

_CANONICAL_ORDER: list[CapabilityName] = list(CapabilityName)


def select_capabilities(
    *,
    objective: str,
    requested: list[CapabilityName] | None = None,
) -> list[CapabilityName]:
    """Deterministically select capabilities and expand dependencies in canonical order."""
    cleaned = objective.strip().lower()
    if not cleaned:
        raise ValidationFailedError("Planning objective must not be blank.")

    chosen: set[CapabilityName] = set()
    if requested is not None:
        if not requested:
            raise ValidationFailedError("requested_capabilities must not be empty when provided.")
        chosen.update(requested)
    else:
        for cap_name, spec in CAPABILITY_REGISTRY.items():
            if any(kw in cleaned for kw in spec.keywords):
                chosen.add(cap_name)
        # Always include core backbone so any objective produces a coherent plan.
        chosen.add(CapabilityName.REQUIREMENTS_ANALYSIS)
        chosen.add(CapabilityName.ARCHITECTURE_DESIGN)
        chosen.add(CapabilityName.IMPLEMENTATION_PLANNING)

    # Expand transitive capability dependencies deterministically.
    expanded = set(chosen)
    changed = True
    while changed:
        changed = False
        for cap in list(expanded):
            for dep in CAPABILITY_REGISTRY[cap].depends_on:
                if dep not in expanded:
                    expanded.add(dep)
                    changed = True

    return [cap for cap in _CANONICAL_ORDER if cap in expanded]
