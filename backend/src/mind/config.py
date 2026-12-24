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

    def allowed_project_id_set(self) -> set[str]:
        """Return configured MCP project allow-list as normalized UUID strings."""
        return {item.strip() for item in self.mcp_allowed_project_ids.split(",") if item.strip()}


def get_settings() -> Settings:
    """Return validated application settings."""
    return Settings()
