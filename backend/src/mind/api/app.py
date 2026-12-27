"""FastAPI application entrypoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session, sessionmaker

from mind.api.auth import router as auth_router
from mind.api.designs import router as designs_router
from mind.api.errors import register_exception_handlers
from mind.api.flows import router as flows_router
from mind.api.graph import router as graph_router
from mind.api.opensource import router as opensource_router
from mind.api.planning import router as planning_router
from mind.api.projects import router as projects_router
from mind.api.proposals import router as proposals_router
from mind.api.verification import analysis_router
from mind.api.verification import router as verification_router
from mind.api.workspaces import router as workspaces_router
from mind.config import Settings, get_settings
from mind.inference.adapters import build_configured_providers
from mind.inference.routing import StaticRouter
from mind.repositories.db import create_db_engine, create_session_factory


class HealthResponse(BaseModel):
    """Response payload for the liveness health check."""

    status: str
    environment: str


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

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            environment=resolved_settings.environment,
        )

    return app


app = create_app()
