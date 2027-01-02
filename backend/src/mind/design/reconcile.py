"""Reconcile multiple design sources with explicit precedence and conflict detection."""

from __future__ import annotations

from typing import Any

from mind.design.spec import DesignSpecV2, DesignTokenSpec, normalize_design_spec


def reconcile_design_specs(
    specs: list[dict[str, Any]],
    *,
    controls: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Combine multiple DesignSpecs, detect conflicts, and preserve provenance.

    Precedence:
    1. Explicit user controls (`controls` map: concern -> design_id or source name)
    2. Explicit markdown/user-defined tokens (evidence='observed' from markdown)
    3. Approved DesignSpecs
    4. Observed website/codebase tokens
    5. Inferred/proposed tokens
    """
    if not specs:
        return {
            "reconciled": DesignSpecV2(name="Empty Reconciled Spec").model_dump(mode="json"),
            "conflicts": [],
            "unresolved_questions": ["No design sources provided."],
        }

    normalized: list[tuple[str, DesignSpecV2]] = []
    for idx, raw in enumerate(specs):
        sid = str(raw.get("id") or f"source-{idx+1}")
        spec = normalize_design_spec(
            raw.get("spec") if isinstance(raw.get("spec"), dict) else raw,
            name=str(raw.get("name") or sid),
            kind=str(raw.get("kind") or "reference"),
        )
        normalized.append((sid, spec))

    controls = controls or {}
    merged_tokens: dict[tuple[str, str], tuple[str, DesignTokenSpec]] = {}
    conflicts: list[dict[str, Any]] = []

    def _priority(sid: str, spec: DesignSpecV2, tok: DesignTokenSpec, concern: str) -> int:
        if controls.get(concern) == sid:
            return 100
        if spec.source.kind == "markdown" and tok.evidence == "observed":
            return 80
        if tok.evidence == "observed":
            return 60
        if tok.evidence == "inferred":
            return 30
        return 10

    for sid, spec in normalized:
        for tok in spec.tokens:
            key = (tok.kind, tok.name.lower())
            concern = "typography" if tok.kind in {"font", "font_size", "font_weight"} else "visual_appearance"
            prio = _priority(sid, spec, tok, concern)
            if key not in merged_tokens:
                merged_tokens[key] = (sid, tok)
            else:
                prev_sid, prev_tok = merged_tokens[key]
                if prev_tok.value.lower() != tok.value.lower():
                    prev_spec = next(s for i, s in normalized if i == prev_sid)
                    prev_prio = _priority(prev_sid, prev_spec, prev_tok, concern)
                    conflicts.append(
                        {
                            "kind": "token_conflict",
                            "token_kind": tok.kind,
                            "token_name": tok.name,
                            "existing": {"source_id": prev_sid, "value": prev_tok.value},
                            "incoming": {"source_id": sid, "value": tok.value},
                            "resolved_to": sid if prio > prev_prio else prev_sid,
                            "needs_clarification": prio == prev_prio,
                        }
                    )
                    if prio > prev_prio:
                        merged_tokens[key] = (sid, tok)

    # Merge pages, components, interactions, breakpoints by name preserving provenance
    pages_by_route: dict[str, Any] = {}
    comps_by_name: dict[str, Any] = {}
    interactions_by_name: dict[str, Any] = {}
    breakpoints_by_name: dict[str, Any] = {}

    for sid, spec in normalized:
        for p in spec.pages:
            pages_by_route.setdefault(p.route, p)
        for c in spec.components:
            cname = c.name.lower()
            if cname in comps_by_name and comps_by_name[cname].description != c.description:
                conflicts.append(
                    {
                        "kind": "component_conflict",
                        "component": c.name,
                        "sources": [comps_by_name[cname].source_ref or "prior", sid],
                        "needs_clarification": controls.get("component_implementation") is None,
                    }
                )
                if controls.get("component_implementation") == sid:
                    comps_by_name[cname] = c
            else:
                comps_by_name.setdefault(cname, c)
        for i in spec.interactions:
            interactions_by_name.setdefault(i.name.lower(), i)
        for b in spec.breakpoints:
            breakpoints_by_name.setdefault(b.name.lower(), b)

    unresolved = [
        f"Clarify conflict on {c.get('token_name') or c.get('component')} between sources."
        for c in conflicts
        if c.get("needs_clarification")
    ]

    reconciled = DesignSpecV2(
        name=" + ".join(s.name for _, s in normalized[:3]),
        summary=f"Reconciled design specification from {len(normalized)} sources.",
        tokens=[tok for _, tok in merged_tokens.values()],
        pages=list(pages_by_route.values()),
        components=list(comps_by_name.values()),
        interactions=list(interactions_by_name.values()),
        breakpoints=list(breakpoints_by_name.values()),
        uncertainty=unresolved,
    )
    reconciled.source.kind = "reconciled"
    reconciled.source.label = f"{len(normalized)} reconciled sources"
    return {
        "reconciled": reconciled.model_dump(mode="json"),
        "conflicts": conflicts,
        "unresolved_questions": unresolved,
    }
