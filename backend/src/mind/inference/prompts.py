"""Versioned prompt templates for Phase 4 planning intelligence modules."""

from __future__ import annotations

from mind.inference.port import TaskType

PROMPT_VERSION = "v1"

_MODULE_GUIDANCE: dict[TaskType, str] = {
    TaskType.REQUIREMENTS: (
        "Extract clear, testable requirements (type='requirement') with priority and "
        "acceptance criteria, linking them only to existing or newly created nodes."
    ),
    TaskType.SYSTEM_ARCHITECTURE: (
        "Propose components (type='component') and satisfies/depends_on edges without "
        "duplicating existing keys."
    ),
    TaskType.DATABASE: (
        "Propose data entities (type='data_entity') with explicit fields and depends_on "
        "edges to consuming components or APIs."
    ),
    TaskType.API: (
        "Propose REST/API contracts (type='api_contract') with method and path, linked "
        "to underlying data entities."
    ),
    TaskType.SECURITY: (
        "Propose auth rules (type='auth_rule') and security controls (type='security_control') "
        "with secures edges targeting APIs or components."
    ),
    TaskType.FRONTEND_UX: (
        "Propose UI views (type='ui_view') with route metadata and depends_on edges to APIs."
    ),
    TaskType.INFRASTRUCTURE: (
        "Propose infrastructure nodes (type='infrastructure') with provider/runtime details."
    ),
    TaskType.TASK_PLANNING: (
        "Break approved architecture into concrete tasks (type='task') with implements and "
        "task-to-task depends_on edges; never set task status to 'done'."
    ),
    TaskType.VALIDATION: (
        "Review the current graph for missing links, security gaps, or inconsistencies and "
        "propose corrective nodes/edges or ADR decision nodes (type='decision' requires "
        "data={'context': str, 'choice': str, 'consequences': str})."
    ),
}


def get_module_prompt(task_type: TaskType) -> str:
    """Return the versioned system guidance for a Phase 4 module."""
    guidance = _MODULE_GUIDANCE.get(
        task_type,
        "Produce structured JSON matching the requested schema.",
    )
    return (
        f"You are Mind's {task_type.value} planning assistant (prompt {PROMPT_VERSION}). "
        f"{guidance} Proposals only: never assume direct approval."
    )
