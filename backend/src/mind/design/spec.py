"""Versioned DesignSpec V2 schema with backward-compatible normalization."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

DESIGN_SPEC_VERSION = "2.0.0"

EvidenceKind = Literal["observed", "inferred", "proposed"]
ConfidenceLevel = Literal["high", "medium", "low"]


class DesignEvidenceItem(BaseModel):
    """Evidence and provenance annotation for any extracted property."""

    model_config = ConfigDict(extra="allow")

    evidence: EvidenceKind = "inferred"
    confidence: ConfidenceLevel = "medium"
    source_ref: str | None = None
    explanation: str | None = None


class DesignSourceProvenance(BaseModel):
    """Part 2A: Source provenance for an imported design."""

    model_config = ConfigDict(extra="allow")

    kind: Literal["image", "markdown", "template", "github", "website", "idea", "reference", "reconciled"] = "idea"
    label: str = "Design reference"
    detail: str = ""
    url: str | None = None
    filename: str | None = None
    owner: str | None = None
    repo: str | None = None
    branch: str | None = None
    commit_sha: str | None = None
    imported_at: str | None = None
    license_spdx: str | None = None
    license_name: str | None = None
    license_state: str | None = None
    source_files: list[str] = Field(default_factory=list)
    engine_name: str = "mind-design-extractor"
    engine_version: str = DESIGN_SPEC_VERSION


class DesignTokenSpec(BaseModel):
    """Part 2B: Design token (color, typography, spacing, border, shadow, motion, z-index)."""

    model_config = ConfigDict(extra="allow")

    id: str
    kind: str  # color, font, font_weight, font_size, line_height, letter_spacing, spacing, container, breakpoint, border_width, radius, shadow, elevation, motion_duration, easing, z_index, size
    name: str
    value: str
    evidence: EvidenceKind = "inferred"
    confidence: ConfidenceLevel = "medium"
    source_ref: str | None = None
    explanation: str | None = None


class DesignPageSpec(BaseModel):
    """Part 2C: Page specification."""

    model_config = ConfigDict(extra="allow")

    id: str
    name: str
    route: str = "/"
    hierarchy: list[str] = Field(default_factory=list)
    sections: list[dict[str, Any]] = Field(default_factory=list)
    layout: str = "responsive"
    container_width: str | None = None
    alignment: str | None = None
    responsive_behavior: str | None = None
    navigation_refs: list[str] = Field(default_factory=list)
    related_pages: list[str] = Field(default_factory=list)
    description: str = ""
    evidence: EvidenceKind = "inferred"
    confidence: ConfidenceLevel = "medium"
    source_ref: str | None = None


class DesignComponentSpec(BaseModel):
    """Part 2D: Component specification."""

    model_config = ConfigDict(extra="allow")

    id: str
    name: str
    kind: str = "component"
    role: str = ""
    purpose: str = ""
    description: str = ""
    page_id: str | None = None
    parent_id: str | None = None
    children_ids: list[str] = Field(default_factory=list)
    props: list[dict[str, Any]] = Field(default_factory=list)
    variants: list[str] = Field(default_factory=list)
    states: list[str] = Field(default_factory=list)
    dimensions: dict[str, Any] = Field(default_factory=dict)
    styling: dict[str, Any] = Field(default_factory=dict)
    token_ids: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    interaction_behavior: str | None = None
    accessibility: list[str] = Field(default_factory=list)
    source_path: str | None = None
    excerpt: str | None = None
    evidence: EvidenceKind = "inferred"
    confidence: ConfidenceLevel = "medium"
    source_ref: str | None = None


class DesignAssetSpec(BaseModel):
    """Part 2E: Asset specification."""

    model_config = ConfigDict(extra="allow")

    id: str
    name: str
    kind: str = "image"  # image, svg, icon, font, video, background, style, file
    source_path: str = ""
    destination_path: str | None = None
    storage_ref: str | None = None
    mime: str = "application/octet-stream"
    bytes: int = 0
    license_spdx: str | None = None
    evidence: EvidenceKind = "observed"


class DesignInteractionSpec(BaseModel):
    """Part 2F: Interaction and animation specification."""

    model_config = ConfigDict(extra="allow")

    name: str
    trigger: str = "click"
    behavior: str = ""
    animation: dict[str, Any] | None = None
    states: list[str] = Field(default_factory=list)
    evidence: EvidenceKind = "inferred"
    confidence: ConfidenceLevel = "medium"
    source_ref: str | None = None


class DesignResponsiveSpec(BaseModel):
    """Part 2G: Responsive breakpoint and layout transformation specification."""

    model_config = ConfigDict(extra="allow")

    name: str
    viewport: str = "desktop"  # desktop, tablet, mobile
    width: str = "1280px"
    behavior: str = ""
    layout_changes: list[str] = Field(default_factory=list)
    navigation_changes: str | None = None
    overflow_behavior: str | None = None
    evidence: EvidenceKind = "inferred"
    confidence: ConfidenceLevel = "medium"


class DesignImplementationRequirements(BaseModel):
    """Part 2H: Implementation requirements and compatibility."""

    model_config = ConfigDict(extra="allow")

    required_framework: str | None = None
    existing_framework: str | None = None
    styling_system: list[str] = Field(default_factory=list)
    packages: list[dict[str, Any]] = Field(default_factory=list)
    fonts: list[str] = Field(default_factory=list)
    required_routes: list[str] = Field(default_factory=list)
    required_assets: list[str] = Field(default_factory=list)
    reusable_components: list[str] = Field(default_factory=list)
    compatibility_findings: list[str] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)


class DesignSpecV2(BaseModel):
    """Canonical versioned DesignSpec (v2.0.0) preserving v1 compatibility."""

    model_config = ConfigDict(extra="allow")

    schema_version: str = DESIGN_SPEC_VERSION
    id: str = ""
    name: str = "Design Specification"
    summary: str = ""
    source: DesignSourceProvenance = Field(default_factory=DesignSourceProvenance)
    tokens: list[DesignTokenSpec] = Field(default_factory=list)
    pages: list[DesignPageSpec] = Field(default_factory=list)
    components: list[DesignComponentSpec] = Field(default_factory=list)
    assets: list[DesignAssetSpec] = Field(default_factory=list)
    navigation: list[dict[str, Any]] = Field(default_factory=list)
    interactions: list[DesignInteractionSpec] = Field(default_factory=list)
    breakpoints: list[DesignResponsiveSpec] = Field(default_factory=list)
    accessibility: list[str] = Field(default_factory=list)
    requirements: DesignImplementationRequirements = Field(
        default_factory=DesignImplementationRequirements
    )
    confidence: dict[str, Any] = Field(
        default_factory=lambda: {"overall": "medium", "observed": 0, "inferred": 0, "proposed": 0, "notes": []}
    )
    assumptions: list[dict[str, Any]] = Field(default_factory=list)
    uncertainty: list[str] = Field(default_factory=list)
    analysis_notes: list[str] = Field(default_factory=list)


def normalize_design_spec(raw: dict[str, Any], *, name: str = "", kind: str = "idea") -> DesignSpecV2:
    """Normalize legacy v1 or custom reference payloads into DesignSpecV2 without data loss."""
    if not isinstance(raw, dict):
        return DesignSpecV2(name=name or "Design Specification")

    # Already v2-shaped
    if raw.get("schema_version") == DESIGN_SPEC_VERSION:
        return DesignSpecV2.model_validate(raw)

    # Convert palette/typography dicts (e.g., Polar.sh custom reference) into tokens
    tokens: list[DesignTokenSpec] = []
    raw_tokens = raw.get("tokens")
    if isinstance(raw_tokens, list):
        for idx, t in enumerate(raw_tokens):
            if isinstance(t, dict) and t.get("name"):
                tokens.append(
                    DesignTokenSpec(
                        id=str(t.get("id") or f"tok-{idx}"),
                        kind=str(t.get("kind") or "color"),
                        name=str(t["name"]),
                        value=str(t.get("value") or ""),
                        evidence=t.get("evidence") if t.get("evidence") in {"observed", "inferred", "proposed"} else "observed",  # type: ignore[arg-type]
                        confidence=t.get("confidence") if t.get("confidence") in {"high", "medium", "low"} else "medium",  # type: ignore[arg-type]
                        source_ref=t.get("source") or t.get("source_ref"),
                    )
                )

    palette = raw.get("palette")
    if isinstance(palette, dict):
        for k, v in palette.items():
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-color-{k}",
                    kind="color",
                    name=str(k),
                    value=str(v),
                    evidence="observed",
                    confidence="high",
                    source_ref=str(raw.get("reference_url") or ""),
                )
            )
    typo = raw.get("typography")
    if isinstance(typo, dict):
        for k, v in typo.items():
            tokens.append(
                DesignTokenSpec(
                    id=f"tok-typo-{k}",
                    kind="font" if k in {"sans", "mono"} else "size",
                    name=str(k),
                    value=str(v),
                    evidence="observed",
                    confidence="high",
                    source_ref=str(raw.get("reference_url") or ""),
                )
            )

    pages: list[DesignPageSpec] = []
    for idx, p in enumerate(raw.get("pages") or []):
        if isinstance(p, dict):
            pages.append(
                DesignPageSpec(
                    id=str(p.get("id") or f"page-{idx+1}"),
                    name=str(p.get("name") or f"Page {idx+1}"),
                    route=str(p.get("route") or "/"),
                    layout=str(p.get("layout") or "responsive"),
                    description=str(p.get("description") or ""),
                    sections=p.get("sections") if isinstance(p.get("sections"), list) else [],
                    evidence=p.get("evidence") if p.get("evidence") in {"observed", "inferred", "proposed"} else "inferred",  # type: ignore[arg-type]
                    source_ref=p.get("sourcePath") or p.get("source_ref"),
                )
            )

    components: list[DesignComponentSpec] = []
    raw_comps = raw.get("components")
    if isinstance(raw_comps, list):
        for idx, c in enumerate(raw_comps):
            if isinstance(c, dict):
                components.append(
                    DesignComponentSpec(
                        id=str(c.get("id") or f"cmp-{idx+1}"),
                        name=str(c.get("name") or f"Component {idx+1}"),
                        kind=str(c.get("kind") or "component"),
                        role=str(c.get("role") or ""),
                        purpose=str(c.get("purpose") or c.get("role") or ""),
                        description=str(c.get("description") or ""),
                        page_id=c.get("pageId") or c.get("page_id"),
                        parent_id=c.get("parentId") or c.get("parent_id"),
                        props=c.get("props") if isinstance(c.get("props"), list) else [],
                        variants=c.get("variants") if isinstance(c.get("variants"), list) else [],
                        token_ids=c.get("tokenIds") or c.get("token_ids") or [],
                        dependencies=c.get("dependencies") if isinstance(c.get("dependencies"), list) else [],
                        source_path=c.get("sourcePath") or c.get("source_path"),
                        excerpt=c.get("excerpt"),
                        evidence=c.get("evidence") if c.get("evidence") in {"observed", "inferred", "proposed"} else "inferred",  # type: ignore[arg-type]
                    )
                )
    elif isinstance(raw_comps, dict):
        for k, v in raw_comps.items():
            components.append(
                DesignComponentSpec(
                    id=f"cmp-{k}",
                    name=str(k).title(),
                    kind=str(k),
                    description=str(v),
                    evidence="observed",
                    confidence="high",
                )
            )

    raw_src = raw.get("source") if isinstance(raw.get("source"), dict) else {}
    lic = raw_src.get("license") if isinstance(raw_src.get("license"), dict) else {}
    valid_kinds = {"image", "markdown", "template", "github", "website", "idea", "reference", "reconciled"}
    src_kind = str(raw_src.get("kind") or kind or "idea")
    if src_kind not in valid_kinds:
        src_kind = "reference"

    source = DesignSourceProvenance(
        kind=src_kind,  # type: ignore[arg-type]
        label=str(raw_src.get("label") or raw.get("reference_url") or name or "Design reference"),
        detail=str(raw_src.get("detail") or ""),
        url=raw_src.get("url") or raw.get("reference_url"),
        filename=raw_src.get("filename"),
        owner=raw_src.get("owner"),
        repo=raw_src.get("repo"),
        branch=raw_src.get("branch"),
        commit_sha=raw_src.get("commitSha") or raw_src.get("commit_sha"),
        imported_at=raw_src.get("importedAt") or raw_src.get("imported_at"),
        license_spdx=lic.get("spdx") or raw_src.get("license_spdx"),
        license_name=lic.get("name") or raw_src.get("license_name"),
        license_state=lic.get("state") or raw_src.get("license_state"),
    )

    raw_req = raw.get("requirements") if isinstance(raw.get("requirements"), dict) else {}
    requirements = DesignImplementationRequirements(
        required_framework=raw_req.get("framework") or raw_req.get("required_framework"),
        styling_system=raw_req.get("styling") or raw_req.get("styling_system") or [],
        packages=raw_req.get("packages") or [],
        fonts=raw_req.get("fonts") or [],
        constraints=raw.get("anti_patterns") if isinstance(raw.get("anti_patterns"), list) else [],
    )

    interactions: list[DesignInteractionSpec] = []
    for item in raw.get("interactions") or []:
        if isinstance(item, dict):
            interactions.append(
                DesignInteractionSpec(
                    name=str(item.get("name") or "Interaction"),
                    trigger=str(item.get("trigger") or "click"),
                    behavior=str(item.get("behavior") or ""),
                    evidence=item.get("evidence") if item.get("evidence") in {"observed", "inferred", "proposed"} else "inferred",  # type: ignore[arg-type]
                )
            )

    breakpoints: list[DesignResponsiveSpec] = []
    for item in raw.get("breakpoints") or []:
        if isinstance(item, dict):
            breakpoints.append(
                DesignResponsiveSpec(
                    name=str(item.get("name") or "Breakpoint"),
                    width=str(item.get("width") or "unknown"),
                    behavior=str(item.get("behavior") or ""),
                    evidence=item.get("evidence") if item.get("evidence") in {"observed", "inferred", "proposed"} else "inferred",  # type: ignore[arg-type]
                )
            )

    assets: list[DesignAssetSpec] = []
    for idx, a in enumerate(raw.get("assets") or []):
        if isinstance(a, dict):
            assets.append(
                DesignAssetSpec(
                    id=str(a.get("id") or f"asset-{idx+1}"),
                    name=str(a.get("name") or f"asset-{idx+1}"),
                    kind=str(a.get("kind") or "file"),
                    source_path=str(a.get("sourcePath") or a.get("source_path") or ""),
                    mime=str(a.get("mime") or "application/octet-stream"),
                    bytes=int(a.get("bytes") or 0),
                )
            )

    return DesignSpecV2(
        id=str(raw.get("id") or ""),
        name=str(raw.get("name") or name or "Design Specification"),
        summary=str(raw.get("summary") or raw.get("theme") or ""),
        source=source,
        tokens=tokens,
        pages=pages,
        components=components,
        assets=assets,
        navigation=raw.get("navigation") if isinstance(raw.get("navigation"), list) else [],
        interactions=interactions,
        breakpoints=breakpoints,
        accessibility=raw.get("accessibility") if isinstance(raw.get("accessibility"), list) else [],
        requirements=requirements,
        confidence=raw.get("confidence") if isinstance(raw.get("confidence"), dict) else {"overall": "medium", "observed": len([t for t in tokens if t.evidence == "observed"]), "inferred": len([t for t in tokens if t.evidence == "inferred"]), "proposed": 0, "notes": []},
        assumptions=raw.get("assumptions") if isinstance(raw.get("assumptions"), list) else [],
        analysis_notes=raw.get("analysisNotes") or raw.get("analysis_notes") or [],
    )
