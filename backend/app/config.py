from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_file_encoding="utf-8", extra="ignore", case_sensitive=False
    )

    database_url: str = ""
    jwt_secret: str = ""
    jwt_expires_minutes: int = 10080
    jwt_issuer: str | None = None
    jwt_audience: str | None = None
    admin_email: str | None = None
    admin_password: str | None = None
    gemini_api_key: str | None = None
    gemini_model: str | None = None
    groq_api_key: str | None = None
    groq_model: str | None = None
    # Local Ollama provider (dev/local only; not reachable from Railway unless privately hosted).
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str | None = None
    # Organiser-approved OpenAI-compatible inference endpoint (AI_* preferred; LLM_* kept as alias).
    ai_base_url: str | None = None
    ai_api_key: str | None = None
    ai_model: str | None = None
    # Optional server-only OpenAI-compatible endpoint (for example a private llama.cpp server).
    # LLM_BASE_URL is the trusted origin that includes /v1; /chat/completions is appended once.
    llm_base_url: str | None = None
    llm_model: str | None = None
    llm_api_key: str | None = None
    # Web Push (server-only VAPID signing keys).
    vapid_public_key: str | None = None
    vapid_private_key: str | None = None
    vapid_subject: str | None = None
    redis_url: str | None = None
    cors_origins: str = ""
    ball_interval: float = 2.5
    commentary_batch_seconds: float = 12.0
    ai_timeout_seconds: float = 10.0
    ai_provider_cooldown_seconds: float = 15.0
    ai_commentary_max_attempts: int = 3
    simulator_enabled: bool = True
    db_pool_size: int = 5
    db_max_overflow: int = 5
    frontend_dist: str | None = None
    log_level: str = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def normalized_database_url(self) -> str:
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            url = "postgresql+psycopg://" + url[len("postgres://") :]
        elif url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url[len("postgresql://") :]
        return url


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if len(settings.jwt_secret) < 32:
        raise RuntimeError("JWT_SECRET must be set and at least 32 characters long")
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL must be set")
    return settings
