"""Dataset and DatasetVersion SQLAlchemy models."""

import enum

from sqlalchemy import (
    JSON,
    BigInteger,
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


class DatasetFormat(str, enum.Enum):
    """Supported tabular data file formats."""

    CSV = "CSV"
    PARQUET = "PARQUET"
    JSON = "JSON"
    DELTA = "DELTA"
    OTHER = "OTHER"


class Dataset(ResourceOwnerMixin, Base, UUIDMixin, TimestampMixin):
    """Logical dataset container tracking lineage and versions."""

    __tablename__ = "datasets"

    storage_prefix: Mapped[str | None] = mapped_column(String(384), nullable=True, index=True, unique=True)

    project_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(
        String(200), nullable=False, index=True, doc="Unique dataset name within project"
    )
    format: Mapped[DatasetFormat] = mapped_column(
        SAEnum(DatasetFormat, name="dataset_format", create_constraint=True),
        default=DatasetFormat.CSV,
        nullable=False,
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Relationships
    versions: Mapped[list["DatasetVersion"]] = relationship(
        "DatasetVersion",
        back_populates="dataset",
        cascade="all, delete-orphan",
        order_by="desc(DatasetVersion.version_num)",
    )


class DatasetVersion(Base, UUIDMixin, TimestampMixin):
    """Immutable, content-hashed version of a registered dataset."""

    __tablename__ = "dataset_versions"

    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)

    dataset_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version_num: Mapped[int] = mapped_column(
        Integer, nullable=False, doc="Sequential version number (1, 2, ...)"
    )
    hash_sha256: Mapped[str] = mapped_column(
        String(64), nullable=False, index=True, doc="SHA-256 cryptographic hash of raw file"
    )
    row_count: Mapped[int] = mapped_column(
        BigInteger, default=0, nullable=False, doc="Total number of rows"
    )
    column_count: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False, doc="Total number of columns"
    )
    size_bytes: Mapped[int] = mapped_column(
        BigInteger, default=0, nullable=False, doc="File size in bytes"
    )
    schema_json: Mapped[dict | None] = mapped_column(
        JSON, nullable=True, doc="Column names, inferred types, null counts"
    )
    s3_key: Mapped[str | None] = mapped_column(
        String(500), nullable=True, doc="S3/MinIO storage path (e.g. s3://mlite-datasets/...)"
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Relationships
    dataset: Mapped["Dataset"] = relationship("Dataset", back_populates="versions")


class DatasetFreshnessPolicy(Base, TimestampMixin):
    """Expected upload cadence; this does not schedule or fetch external data."""

    __tablename__ = "dataset_freshness_policies"

    dataset_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("datasets.id", ondelete="CASCADE"), primary_key=True,
    )
    expected_interval_seconds: Mapped[int] = mapped_column(Integer, nullable=False)


class DatasetDvcSnapshot(Base, TimestampMixin):
    """A real Git+DVC snapshot; access is checked through its owned dataset version."""

    __tablename__ = "dataset_dvc_snapshots"
    dataset_version_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("dataset_versions.id", ondelete="CASCADE"), primary_key=True,
    )
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    bundle_key: Mapped[str] = mapped_column(String(600), nullable=False)
