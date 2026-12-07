import os
from functools import lru_cache

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central configuration for the MLOpsLite API.

    All values fall back to sensible defaults suitable for local
    docker-compose development.
    """

    model_config = SettingsConfigDict(
        env_prefix="MLITE_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────
    app_name: str = "MLOpsLite API"
    app_version: str = "0.1.0"
    ai_allowed_hosts: str = "api.openai.com:443,ollama:11434,localhost:11434,127.0.0.1:11434,host.docker.internal:11434"
    debug: bool = os.getenv("DEBUG", "false").lower() in ("true", "1", "yes")
    log_level: str = os.getenv("LOG_LEVEL", "INFO")
    environment: str = os.getenv("ENVIRONMENT", "development")

    # ── Server ───────────────────────────────────────────────
    host: str = os.getenv("API_HOST", "0.0.0.0")  # nosec
    port: int = int(os.getenv("API_PORT", "8000"))
    allowed_origins: list[str] = (
        [origin.strip() for origin in os.getenv("ALLOWED_ORIGINS", "").split(",") if origin.strip()]
        if os.getenv("ALLOWED_ORIGINS")
        else [
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ]
    )

    # ── Database ─────────────────────────────────────────────
    database_url: str = os.getenv(
        "DATABASE_URL",
        "sqlite+aiosqlite:///./mlite.db",
    )
    db_pool_size: int = 20
    db_max_overflow: int = 10

    # ── MinIO / S3 ───────────────────────────────────────────
    minio_endpoint: str = os.getenv("MINIO_ENDPOINT", "http://localhost:9000")
    minio_root_user: str = os.getenv("MINIO_ROOT_USER", "mlite_minio_admin")
    minio_root_password: str = os.getenv("MINIO_ROOT_PASSWORD", "PRIVATE_STORAGE_PASSWORD")
    minio_datasets_bucket: str = os.getenv("MINIO_DATASETS_BUCKET", "mlite-datasets")

    # ── MLflow ───────────────────────────────────────────────
    mlflow_tracking_uri: str = os.getenv("MLFLOW_TRACKING_URI", "http://localhost:5000")

    # ── Security & Authentication (Issues #25, #26) ───────────
    jwt_secret_key: str = os.getenv(
        "SECRET_KEY",
        os.getenv(
            "JWT_SECRET_KEY",
            os.getenv("MLITE_JWT_SECRET_KEY", "mlite-dev-secret-key-change-in-production"),
        ),
    )
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "HS256")
    jwt_access_token_expire_minutes: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
    jwt_refresh_token_expire_days: int = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))
    admin_user: str = os.getenv("ADMIN_USER", os.getenv("MLITE_ADMIN_USER", ""))
    admin_email: str = os.getenv("ADMIN_EMAIL", os.getenv("MLITE_ADMIN_EMAIL", ""))
    admin_password: str = os.getenv(
        "ADMIN_PASSWORD", os.getenv("MLITE_ADMIN_PASSWORD", "")
    )
    # Legacy ADMIN_* values are accepted for compatibility but never create or reset accounts.
    setup_token: SecretStr | None = None
    allow_registration: bool = True

    evaluation_interval_seconds: int = 0
    alert_interval_seconds: int = Field(30, ge=0, le=3600)
    endpoint_health_interval_seconds: int = Field(30, ge=5, le=300)
    endpoint_health_timeout_seconds: float = Field(3, ge=.1, le=30)
    endpoint_health_stale_seconds: int = Field(120, ge=30)
    endpoint_health_failure_threshold: int = Field(3, ge=1, le=10)
    endpoint_health_success_threshold: int = Field(2, ge=1, le=10)
    endpoint_health_latency_ms: float = Field(500, gt=0)
    endpoint_health_error_rate: float = Field(.05, ge=0, le=1)
    endpoint_health_min_requests: int = Field(20, ge=1)

    contact_smtp_host: str = ""
    contact_smtp_port: int = 587
    contact_smtp_user: str = ""
    contact_smtp_password: SecretStr | None = None
    contact_smtp_starttls: bool = True
    contact_from_email: str = ""
    contact_to_email: str = ""

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        """Fail-safe check: refuse to start in production with insecure settings."""
        if self.environment.lower() not in ("production", "prod"):
            return self
        problems = []
        if len(self.jwt_secret_key) < 32 or "dev" in self.jwt_secret_key.lower():
            problems.append("SECRET_KEY must be a random value >= 32 chars (openssl rand -hex 32)")
        if self.database_url.startswith("sqlite"):
            problems.append("DATABASE_URL must point to PostgreSQL (SQLite is not production-safe)")
        if "*" in self.allowed_origins:
            problems.append("ALLOWED_ORIGINS must list explicit origins, not '*'")
        if self.debug:
            problems.append("DEBUG must be false")
        if problems:
            raise ValueError("Insecure production configuration:\n - " + "\n - ".join(problems))
        return self

    @model_validator(mode="after")
    def validate_setup_token(self) -> "Settings":
        if self.setup_token and self.setup_token.get_secret_value() and len(self.setup_token.get_secret_value()) < 32:
            raise ValueError("MLITE_SETUP_TOKEN must contain at least 32 characters or be left empty.")
        return self


@lru_cache
def get_settings() -> Settings:
    """Singleton factory – cached for the lifetime of the process."""
    return Settings()
