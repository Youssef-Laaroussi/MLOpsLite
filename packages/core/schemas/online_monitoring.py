"""Explicit monitoring contracts: pinned reference, bounded samples, known task."""
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from packages.core.schemas.deployment import DeploymentFeedbackCreate


class OnlineMonitorConfig(BaseModel):
    enabled: bool = True
    reference_version_id: str = Field(min_length=1, max_length=36)
    task_type: Literal["classification", "regression"]
    feature_columns: list[str] | None = Field(None, min_length=1, max_length=500)
    input_columns: list[str] | None = Field(None, min_length=1, max_length=500)
    window_seconds: int = Field(3600, ge=60, le=604800)
    min_samples: int = Field(100, ge=50, le=10000)
    max_samples: int = Field(5000, ge=50, le=10000)
    min_labels: int = Field(30, ge=20, le=10000)
    drift_threshold: float = Field(.2, ge=.01, le=1, allow_inf_nan=False)
    degradation_pct: float = Field(10, ge=0, le=100, allow_inf_nan=False)
    model_config = {"extra": "forbid"}

    @model_validator(mode="after")
    def valid_limits(self):
        if max(self.min_samples, self.min_labels) > self.max_samples:
            raise ValueError("Minimum samples and labels must not exceed max_samples.")
        for names in (self.feature_columns, self.input_columns):
            if names and (len(set(names)) != len(names) or any(not name.strip() for name in names)):
                raise ValueError("Column names must be non-empty and unique.")
        return self


class LabelBatch(BaseModel):
    labels: list[DeploymentFeedbackCreate] = Field(min_length=1, max_length=1000)
