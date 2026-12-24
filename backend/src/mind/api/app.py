"""FastAPI application entrypoint."""

from fastapi import FastAPI
from pydantic import BaseModel

from mind.config import Settings, get_settings


class HealthResponse(BaseModel):
    """Response payload for the liveness health check."""

    status: str
    environment: str


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    app = FastAPI(title="Mind API", version="0.1.0")

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            environment=resolved_settings.environment,
        )

    return app


app = create_app()
