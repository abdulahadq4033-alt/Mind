"""Application configuration loaded from environment variables."""

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings validated at application startup."""

    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = Field(default="development")
    app_env: str | None = Field(default=None)
    enable_demo_auth: bool = Field(default=True)
    database_url: str = Field(
        default="postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind"
    )
    test_database_url: str = Field(
        default="postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind_test"
    )
    mcp_allowed_project_ids: str = Field(default="")

    # AI inference configuration (optional at startup; required when invoking model inference)
    groq_api_key: str | None = Field(default=None)
    groq_base_url: str = Field(default="https://api.groq.com/openai/v1")
    groq_model: str = Field(default="llama-3.3-70b-versatile")
    local_model_url: str | None = Field(default=None)
    local_model_name: str = Field(default="llama3.2")
    inference_timeout_seconds: float = Field(default=30.0)
    inference_max_retries: int = Field(default=2)
    inference_max_input_tokens: int = Field(default=5500)
    inference_reserved_output_tokens: int = Field(default=1200)
    inference_max_payload_bytes: int = Field(default=22000)

    # Optional external integrations (validated if configured, never block startup when unset)
    github_token: str | None = Field(default=None)
    supabase_url: str | None = Field(default=None)
    supabase_anon_key: str | None = Field(default=None)
    supabase_service_role_key: str | None = Field(default=None)
    supabase_db_url: str | None = Field(default=None)
    supabase_jwt_secret: str | None = Field(default=None)

    cors_origins: str = Field(default="http://localhost:3000,http://127.0.0.1:3000")

    # Project Intelligence Engine (PIE) configuration
    mind_intelligence_enabled: bool = Field(default=True)
    mind_embedding_model: str = Field(default="sentence-transformers/all-MiniLM-L6-v2")
    mind_reranker_enabled: bool = Field(default=True)
    mind_reranker_model: str = Field(default="cross-encoder/ms-marco-MiniLM-L6-v2")
    mind_risk_prediction_enabled: bool = Field(default=False)
    mind_inference_device: str = Field(default="auto")
    mind_model_cache_dir: str | None = Field(default=None)
    mind_indexing_batch_size: int = Field(default=16)
    mind_retrieval_top_k: int = Field(default=30)
    mind_rerank_top_k: int = Field(default=10)
    mind_retrieval_rerank_enabled: bool = Field(default=False)
    mind_retrieval_max_nodes: int = Field(default=20)
    mind_retrieval_max_edges: int = Field(default=40)
    mind_retrieval_expand_depth: int = Field(default=1)
    mind_retrieval_max_context_chars: int = Field(default=8000)

    @model_validator(mode="after")
    def _validate_startup_config(self) -> "Settings":
        if not self.database_url.strip():
            raise ValueError("DATABASE_URL must not be empty.")
        if not self.database_url.startswith(("postgresql://", "postgresql+psycopg://")):
            raise ValueError(
                "DATABASE_URL must be a PostgreSQL connection string "
                "(postgresql:// or postgresql+psycopg://)."
            )
        origins = self.cors_origin_list()
        if not origins:
            raise ValueError("CORS_ORIGINS must contain at least one allowed origin.")
        for origin in origins:
            if not origin.startswith(("http://", "https://")):
                raise ValueError(
                    f"CORS_ORIGINS entry '{origin}' must start with http:// or https://."
                )
        if self.supabase_url and not self.supabase_url.strip().startswith(
            ("http://", "https://")
        ):
            raise ValueError("SUPABASE_URL must start with http:// or https:// when set.")
        return self

    def allowed_project_id_set(self) -> set[str]:
        """Return configured MCP project allow-list as normalized UUID strings."""
        return {item.strip() for item in self.mcp_allowed_project_ids.split(",") if item.strip()}

    def cors_origin_list(self) -> list[str]:
        """Return configured CORS allowed origins."""
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def is_production(self) -> bool:
        """Return True when running in production via APP_ENV or ENVIRONMENT."""
        effective = (self.app_env or self.environment).strip().lower()
        return effective == "production"

    @property
    def demo_auth_enabled(self) -> bool:
        """Demo authentication is only permitted outside production when explicitly enabled."""
        return bool(self.enable_demo_auth) and not self.is_production


def get_settings() -> Settings:
    """Return validated application settings."""
    return Settings()
