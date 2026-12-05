"""Durable, deployment-scoped observations and reproducible monitoring windows."""
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from packages.core.db.base import Base, TimestampMixin, UUIDMixin


class InferenceObservation(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "inference_observations"
    deployment_id: Mapped[str] = mapped_column(String(36), ForeignKey("deployments.id", ondelete="CASCADE"), nullable=False)
    inputs: Mapped[dict | None] = mapped_column(JSON)
    prediction: Mapped[Any] = mapped_column(JSON, nullable=False)
    ground_truth: Mapped[Any | None] = mapped_column(JSON)
    labelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (Index("ix_observations_deployment_time", "deployment_id", "created_at"),)


class OnlineMonitor(Base, TimestampMixin):
    __tablename__ = "online_monitors"
    deployment_id: Mapped[str] = mapped_column(String(36), ForeignKey("deployments.id", ondelete="CASCADE"), primary_key=True)
    revision: Mapped[str] = mapped_column(String(36), nullable=False)
    settings: Mapped[dict] = mapped_column(JSON, nullable=False)
    next_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(String(500))


class MonitoringWindow(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "monitoring_windows"
    deployment_id: Mapped[str] = mapped_column(String(36), ForeignKey("deployments.id", ondelete="CASCADE"), nullable=False)
    revision: Mapped[str] = mapped_column(String(36), nullable=False)
    start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    settings: Mapped[dict] = mapped_column(JSON, nullable=False)
    state: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sample_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    label_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    drift_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("drift_evaluations.id", ondelete="SET NULL"))
    performance_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("model_performance_history.id", ondelete="SET NULL"))
    error: Mapped[str | None] = mapped_column(String(500))
    quality_error: Mapped[str | None] = mapped_column(String(500))
    __table_args__ = (
        UniqueConstraint("deployment_id", "revision", "start", name="uq_monitoring_window"),
        Index("ix_windows_deployment_end", "deployment_id", "end"),
    )
