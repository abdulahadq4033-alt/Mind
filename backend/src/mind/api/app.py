"""FastAPI application entrypoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session, sessionmaker

from mind.api.actions import router as actions_router
from mind.api.auth import router as auth_router
from mind.api.context_registry import router as context_registry_router
from mind.api.designs import router as designs_router
from mind.api.documentation import router as documentation_router
from mind.api.errors import register_exception_handlers
from mind.api.flows import router as flows_router
from mind.api.graph import router as graph_router
from mind.api.harness import router as harness_router
from mind.api.infrastructure import router as infrastructure_router
from mind.api.intelligence import router as intelligence_router
from mind.api.mcp import router as mcp_router
from mind.api.opensource import router as opensource_router
from mind.api.planning import router as planning_router
from mind.api.project_planning import router as project_planning_router
from mind.api.projects import router as projects_router
from mind.api.proposals import router as proposals_router
from mind.api.verification import analysis_router
from mind.api.verification import router as verification_router
from mind.api.workspace_planning import router as workspace_planning_router
from mind.api.workspaces import router as workspaces_router
from mind.config import Settings, get_settings
from mind.inference.adapters import build_configured_providers
from mind.inference.routing import StaticRouter
from mind.repositories.db import create_db_engine, create_session_factory


class HealthResponse(BaseModel):
    """Response payload for the liveness health check."""

    status: str
    environment: str


class InferenceStatusResponse(BaseModel):
    """Non-secret inference provider status for the frontend UI."""

    mode: str
    label: str
    note: str
    research: str
    model: str | None = None


def create_app(
    settings: Settings | None = None,
    session_factory: sessionmaker[Session] | None = None,
    inference_router: StaticRouter | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    app = FastAPI(title="Mind API", version="0.1.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origin_list(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    if session_factory is not None:
        app.state.session_factory = session_factory
    else:
        engine = create_db_engine(resolved_settings.database_url)
        app.state.session_factory = create_session_factory(engine)

    app.state.inference_router = inference_router or StaticRouter(
        settings=resolved_settings,
        providers=build_configured_providers(resolved_settings),
    )

    register_exception_handlers(app)
    app.include_router(auth_router)
    app.include_router(workspaces_router)
    app.include_router(projects_router)
    app.include_router(graph_router)
    app.include_router(proposals_router)
    app.include_router(planning_router)
    app.include_router(verification_router)
    app.include_router(analysis_router)
    app.include_router(opensource_router)
    app.include_router(designs_router)
    app.include_router(flows_router)
    app.include_router(actions_router)
    app.include_router(context_registry_router)
    app.include_router(workspace_planning_router)
    app.include_router(project_planning_router)
    app.include_router(intelligence_router)
    app.include_router(infrastructure_router)
    app.include_router(harness_router)
    app.include_router(documentation_router)
    app.include_router(mcp_router)

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            environment=resolved_settings.environment,
        )

    @app.get("/api/v1/inference/status", response_model=InferenceStatusResponse, tags=["system"])
    def inference_status() -> InferenceStatusResponse:
        if resolved_settings.groq_api_key:
            return InferenceStatusResponse(
                mode="model",
                label="Groq AI Planner (FastAPI)",
                note="Provider-independent inference active via Groq.",
                research="FastAPI LangGraph Orchestrator + GitHub REST API",
                model=resolved_settings.groq_model,
            )
        if resolved_settings.local_model_url:
            return InferenceStatusResponse(
                mode="model",
                label="Local OpenAI-Compatible Planner (FastAPI)",
                note="Provider-independent inference active via local model endpoint.",
                research="FastAPI LangGraph Orchestrator + GitHub REST API",
                model=resolved_settings.local_model_name,
            )
        return InferenceStatusResponse(
            mode="local",
            label="Deterministic Planner (FastAPI)",
            note="No AI provider key configured; deterministic fallback active.",
            research="FastAPI Planning Harness + GitHub REST API",
            model=None,
        )

    return app


app = create_app()
