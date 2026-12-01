"""Model Registry SQLAlchemy models — RegisteredModel and ModelVersion."""

import enum

from sqlalchemy import (
    JSON,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy import (
    Enum as SAEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from packages.core.db.base import Base, TimestampMixin, UUIDMixin
from packages.core.models.workspace import ResourceOwnerMixin


class ModelStage(str, enum.Enum):
    """Model version lifecycle stage."""

    DEVELOPMENT = "DEVELOPMENT"
    CANDIDATE = "CANDIDATE"
    STAGING = "STAGING"
    PRODUCTION = "PRODUCTION"
    ARCHIVED = "ARCHIVED"


class RegisteredModel(ResourceOwnerMixin, Base, UUIDMixin, TimestampMixin):
    """A registered ML model with multiple versions."""

    __tablename__ = "registered_models"

    storage_prefix: Mapped[str | None] = mapped_column(String(384), nullable=True, index=True, unique=True)

    name: Mapped[str] = mapped_column(
        String(200), unique=True, index=True, nullable=False, doc="Unique model name"
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    project_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    tags: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    # Relationships
    versions: Mapped[list["ModelVersion"]] = relationship(
        "ModelVersion", back_populates="model", cascade="all, delete-orphan"
    )


class ModelVersion(Base, UUIDMixin, TimestampMixin):
    """A specific version of a registered model."""

    __tablename__ = "model_versions"

    model_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("registered_models.id", ondelete="CASCADE"), nullable=False
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, doc="Sequential version number")
    stage: Mapped[ModelStage] = mapped_column(
        SAEnum(ModelStage, name="model_stage", create_constraint=True),
        default=ModelStage.DEVELOPMENT,
        nullable=False,
    )
    mlflow_run_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, doc="MLflow run ID that produced this model"
    )
    mlflow_model_uri: Mapped[str | None] = mapped_column(
        String(500), nullable=True, doc="MLflow model artifact URI"
    )
    artifact_path: Mapped[str | None] = mapped_column(
        String(500), nullable=True, doc="S3/MinIO artifact path"
    )
    metrics: Mapped[dict | None] = mapped_column(
        JSON, nullable=True, doc="Evaluation metrics snapshot"
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Relationships
    model: Mapped["RegisteredModel"] = relationship("RegisteredModel", back_populates="versions")


class ModelValidationReport(Base, UUIDMixin, TimestampMixin):
    """Persisted runtime checks; validation never changes a model's stage."""

    __tablename__ = "model_validation_reports"

    version_id: Mapped[str] = mapped_column(String(36), ForeignKey("model_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    report: Mapped[dict] = mapped_column(JSON, nullable=False)
