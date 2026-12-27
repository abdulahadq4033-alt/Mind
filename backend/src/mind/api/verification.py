"""Phase 5 REST endpoints for traceability, drift detection, and context packs."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query

from mind.api.deps import DbSession, require_owned_workspace
from mind.api.schemas import (
    CodebaseDriftRequest,
    ContextPackRequest,
    ContextPackResponse,
    CriticalNodeResponse,
    DriftCheckRequest,
    DriftCheckResponse,
    DriftItemResponse,
    GraphQueryEngineInfo,
    GraphQueryRequest,
    GraphQueryResponse,
    GraphSummaryResponse,
    NodeImpactAnalysisResponse,
    TraceabilityItemResponse,
    TraceabilityResponse,
)
from mind.services.graph import GraphReadService
from mind.services.graph_analysis import GraphAnalysisService
from mind.services.verification import VerificationService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/verification",
    tags=["verification"],
    dependencies=[Depends(require_owned_workspace)],
)

analysis_router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/analysis",
    tags=["analysis"],
    dependencies=[Depends(require_owned_workspace)],
)


@router.get("/traceability/{requirement_id}", response_model=TraceabilityResponse)
def get_requirement_traceability(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    requirement_id: uuid.UUID,
    session: DbSession,
) -> TraceabilityResponse:
    """Trace a requirement node to linked implementation tasks."""
    req_key, items = VerificationService(session).trace_requirement(
        workspace_id=workspace_id,
        project_id=project_id,
        requirement_id=requirement_id,
    )
    return TraceabilityResponse(
        requirement_key=req_key,
        tasks=[
            TraceabilityItemResponse(
                task_key=i.task_key,
                task_title=i.task_title,
                task_status=i.task_status,
                distance=i.distance,
                path=i.path,
            )
            for i in items
        ],
    )


@router.post("/drift", response_model=DriftCheckResponse)
def check_drift(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: DriftCheckRequest,
    session: DbSession,
) -> DriftCheckResponse:
    """Detect seeded or live OpenAPI and PostgreSQL schema deviations."""
    items = VerificationService(session).check_drift(
        workspace_id=workspace_id,
        project_id=project_id,
        openapi_paths=payload.openapi_paths,
        check_db_schema=payload.check_db_schema,
    )
    return DriftCheckResponse(
        items=[
            DriftItemResponse(
                kind=i.kind,
                node_key=i.node_key,
                target=i.target,
                detail=i.detail,
            )
            for i in items
        ]
    )


@router.post("/codebase-drift", response_model=DriftCheckResponse)
def check_codebase_drift(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: CodebaseDriftRequest,
    session: DbSession,
) -> DriftCheckResponse:
    """Detect Python module/import drift against approved component nodes via Grimp."""
    items = VerificationService(session).check_codebase_drift(
        workspace_id=workspace_id,
        project_id=project_id,
        package_name=payload.package_name,
    )
    return DriftCheckResponse(
        items=[
            DriftItemResponse(
                kind=i.kind,
                node_key=i.node_key,
                target=i.target,
                detail=i.detail,
            )
            for i in items
        ]
    )


@router.post("/context-pack", response_model=ContextPackResponse)
def build_context_pack(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ContextPackRequest,
    session: DbSession,
) -> ContextPackResponse:
    """Package a bounded context subgraph respecting max_nodes and max_chars."""
    pack = VerificationService(session).package_context(
        workspace_id=workspace_id,
        project_id=project_id,
        seed_keys=payload.seed_keys,
        max_nodes=payload.max_nodes,
        max_chars=payload.max_chars,
    )
    return ContextPackResponse(
        nodes=pack.nodes,
        edges=pack.edges,
        total_chars=pack.total_chars,
        truncated=pack.truncated,
    )


@analysis_router.get("/summary", response_model=GraphSummaryResponse)
def get_analysis_summary(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> GraphSummaryResponse:
    """Run NetworkX structural analysis (cycles, task DAG, components, centrality)."""
    summary = GraphAnalysisService(session).get_summary(
        workspace_id=workspace_id,
        project_id=project_id,
    )
    return GraphSummaryResponse(
        node_count=summary.node_count,
        edge_count=summary.edge_count,
        cycles=summary.cycles,
        task_dag_valid=summary.task_dag_valid,
        task_cycles=summary.task_cycles,
        disconnected_components=summary.disconnected_components,
        critical_nodes=[
            CriticalNodeResponse(
                key=c.key,
                node_type=c.node_type,
                title=c.title,
                in_degree=c.in_degree,
                out_degree=c.out_degree,
                centrality=c.centrality,
            )
            for c in summary.critical_nodes
        ],
    )


@analysis_router.get("/impact/{node_id}", response_model=NodeImpactAnalysisResponse)
def get_node_impact_analysis(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    node_id: uuid.UUID,
    session: DbSession,
    max_depth: int = Query(default=5, ge=1, le=5),
) -> NodeImpactAnalysisResponse:
    """Analyze direct vs. transitive impact, upstream/downstream, and shortest paths."""
    res = GraphAnalysisService(session).get_node_impact(
        workspace_id=workspace_id,
        project_id=project_id,
        node_id=node_id,
        max_depth=max_depth,
    )
    return NodeImpactAnalysisResponse(
        seed_key=res.seed_key,
        direct_affected=res.direct_affected,
        transitive_affected=res.transitive_affected,
        upstream_dependencies=res.upstream_dependencies,
        downstream_dependents=res.downstream_dependents,
        shortest_paths=res.shortest_paths,
    )


@analysis_router.post("/query", response_model=GraphQueryResponse)
def query_project_graph(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: GraphQueryRequest,
    session: DbSession,
) -> GraphQueryResponse:
    """Answer a grounded question over persisted and/or snapshot Project Context Graph data."""
    graph_svc = GraphReadService(session)
    db_nodes, _ = graph_svc.list_nodes(workspace_id=workspace_id, project_id=project_id, limit=200)
    db_edges, _ = graph_svc.list_edges(workspace_id=workspace_id, project_id=project_id, limit=200)

    combined_nodes: list[dict[str, str]] = [
        {
            "id": str(n.id),
            "name": n.title,
            "type": n.type,
            "description": str(n.data.get("description", "")) if isinstance(n.data, dict) else "",
        }
        for n in db_nodes
    ]
    seen_ids = {n["id"] for n in combined_nodes}
    for raw in payload.nodes:
        nid = str(raw.get("id", "")).strip()
        if nid and nid not in seen_ids:
            seen_ids.add(nid)
            combined_nodes.append(
                {
                    "id": nid,
                    "name": str(raw.get("name", nid)),
                    "type": str(raw.get("type", "custom")),
                    "description": str(raw.get("description", "")),
                }
            )

    combined_edges: list[dict[str, str]] = [
        {
            "id": str(e.id),
            "source": str(e.source_id),
            "target": str(e.target_id),
            "type": e.type,
        }
        for e in db_edges
    ]
    seen_edge_ids = {e["id"] for e in combined_edges}
    for raw_e in payload.edges:
        eid = str(raw_e.get("id", "")).strip()
        if eid and eid not in seen_edge_ids:
            seen_edge_ids.add(eid)
            combined_edges.append(
                {
                    "id": eid,
                    "source": str(raw_e.get("sourceNodeId", raw_e.get("source", ""))),
                    "target": str(raw_e.get("targetNodeId", raw_e.get("target", ""))),
                    "type": str(raw_e.get("relationshipType", raw_e.get("type", "depends-on"))),
                }
            )

    tokens = [t.lower() for t in payload.prompt.split() if len(t.strip()) >= 3]
    matched_nodes = [
        n
        for n in combined_nodes
        if any(
            tok in n["name"].lower()
            or tok in n["type"].lower()
            or tok in n["description"].lower()
            for tok in tokens
        )
    ][:10]
    matched_ids = {n["id"] for n in matched_nodes}
    matched_edges = [
        e["id"]
        for e in combined_edges
        if e["source"] in matched_ids or e["target"] in matched_ids
    ][:20]

    if matched_nodes:
        names = ", ".join(n["name"] for n in matched_nodes[:5])
        answer = (
            f"Found {len(matched_nodes)} matching entities in the Project Context Graph "
            f"({names}) with {len(matched_edges)} connected relationships "
            f"out of {len(combined_nodes)} total nodes."
        )
    else:
        answer = (
            f"The Project Context Graph currently contains {len(combined_nodes)} nodes and "
            f"{len(combined_edges)} edges. No specific entities matched your query terms."
        )

    return GraphQueryResponse(
        answer=answer,
        node_ids=[n["id"] for n in matched_nodes],
        edge_ids=matched_edges,
        proposal=None,
        engine=GraphQueryEngineInfo(
            mode="local",
            label="Backend Graph Analyzer",
            note="Grounded against PostgreSQL and workspace graph entities.",
        ),
    )
