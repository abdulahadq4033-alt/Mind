"""Application configuration loaded from environment variables."""

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings validated at application startup."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = Field(default="development")
    database_url: str = Field(
        default="postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind"
    )
    test_database_url: str = Field(
        default="postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind_test"
    )
    mcp_allowed_project_ids: str = Field(default="")
    groq_api_key: str | None = Field(default=None)
    groq_base_url: str = Field(default="https://api.groq.com/openai/v1")
    groq_model: str = Field(default="llama-3.3-70b-versatile")
    local_model_url: str | None = Field(default=None)
    local_model_name: str = Field(default="llama3.2")
    inference_timeout_seconds: float = Field(default=30.0)
    inference_max_retries: int = Field(default=2)
    github_token: str | None = Field(default=None)
    cors_origins: str = Field(default="http://localhost:3000,http://127.0.0.1:3000")

    def allowed_project_id_set(self) -> set[str]:
        """Return configured MCP project allow-list as normalized UUID strings."""
        return {item.strip() for item in self.mcp_allowed_project_ids.split(",") if item.strip()}

    def cors_origin_list(self) -> list[str]:
        """Return configured CORS allowed origins."""
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]


def get_settings() -> Settings:
    """Return validated application settings."""
    return Settings()
