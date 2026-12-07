"""Pydantic v2 schemas for Alert management."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, HttpUrl, model_validator

from packages.core.models.alert import AlertSeverity, AlertStatus


class AlertCreate(BaseModel):
    project_id: str | None = None
    model_name: str | None = None
    deployment_id: str | None = None
    event_type: str = Field(
        default="MONITORING_ALERT", description="Event type: DATA_DRIFT, PERFORMANCE_DROP, etc."
    )
    severity: AlertSeverity = Field(default=AlertSeverity.WARNING)
    title: str = Field(..., max_length=300)
    message: str | None = None
    description: str | None = None
    details_json: dict[str, Any] | None = None

    @model_validator(mode="before")
    @classmethod
    def populate_message_and_event_type(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if not data.get("message") and data.get("description"):
                data["message"] = data["description"]
            elif not data.get("description") and data.get("message"):
                data["description"] = data["message"]
            if not data.get("event_type"):
                data["event_type"] = "MONITORING_ALERT"
        return data


class AlertResponse(BaseModel):
    id: str
    project_id: str | None = None
    model_name: str | None = None
    deployment_id: str | None = None
    event_type: str
    severity: AlertSeverity
    title: str
    message: str
    details_json: dict[str, Any] | None = None
    status: AlertStatus
    acknowledged_by: str | None = None
    created_at: datetime
    resolved_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = {"from_attributes": True}


class AlertListResponse(BaseModel):
    alerts: list[AlertResponse]
    total: int


RuleMetric = Literal["drift_share", "latency_p95_ms", "failed_deployments", "error_rate"]
RuleOperator = Literal[">", ">=", "<", "<="]
ChannelKind = Literal["SLACK", "DISCORD", "WEBHOOK"]


class AlertRuleCondition(BaseModel):
    metric: RuleMetric
    operator: RuleOperator = ">"
    threshold: float = Field(ge=0, allow_inf_nan=False)
    model_name: str | None = Field(None, max_length=200)
    deployment_id: str | None = Field(None, max_length=36)
    window_seconds: int | None = Field(None, ge=60, le=86400)
    min_requests: int = Field(20, ge=1, le=100000)

    @model_validator(mode="after")
    def validate_threshold(self):
        if self.metric in ("drift_share", "error_rate") and self.threshold > 1:
            raise ValueError("Drift share and error rate must be between 0 and 1.")
        if self.metric == "failed_deployments" and self.window_seconds is not None:
            raise ValueError("Failed deployments use current state, not a rolling window.")
        if self.metric == "error_rate" and self.window_seconds is None:
            raise ValueError("Select an analysis window for the error rate.")
        if self.metric == "failed_deployments" and not self.threshold.is_integer():
            raise ValueError("Failed deployment thresholds must be whole numbers.")
        if self.model_name is not None:
            self.model_name = self.model_name.strip() or None
        return self


class AlertRuleCreate(AlertRuleCondition):
    name: str = Field(..., min_length=1, max_length=200)
    severity: AlertSeverity = AlertSeverity.WARNING
    enabled: bool = True
    automatic: bool = False
    notification_channel_ids: list[str] | None = Field(None, max_length=20)

    @model_validator(mode="after")
    def validate_name_and_destinations(self):
        self.name = self.name.strip()
        if not self.name:
            raise ValueError("Enter an alert name.")
        if self.notification_channel_ids is not None:
            if any(not identifier or len(identifier) > 36 for identifier in self.notification_channel_ids):
                raise ValueError("Invalid notification channel ID.")
            if len(set(self.notification_channel_ids)) != len(self.notification_channel_ids):
                raise ValueError("Choose each notification channel once.")
        return self


class AlertRulePreviewRequest(BaseModel):
    metric: RuleMetric
    model_name: str | None = Field(None, max_length=200)
    hours: Literal[1, 3, 24] = 3
    automatic: bool = False
    deployment_id: str | None = Field(None, max_length=36)
    window_seconds: int | None = Field(None, ge=60, le=86400)
    min_requests: int = Field(20, ge=1, le=100000)


class AlertMetricPoint(BaseModel):
    model_name: str
    timestamp: datetime
    value: float


class AlertRulePreviewResponse(BaseModel):
    metric: RuleMetric
    observations: dict[str, float]
    points: list[AlertMetricPoint]
    snapshot: bool
    history_truncated: bool
    evaluation_interval_seconds: int


class AlertRuleUpdate(BaseModel):
    enabled: bool


class AlertRuleResponse(BaseModel):
    # Read legacy rules faithfully; stricter validation applies to new requests.
    id: str
    name: str
    metric: RuleMetric
    operator: RuleOperator
    threshold: float
    model_name: str | None = None
    deployment_id: str | None = None
    window_seconds: int | None = None
    min_requests: int = 20
    automatic: bool = False
    severity: AlertSeverity
    enabled: bool
    notification_channel_ids: list[str] | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class RuleEvaluationResponse(BaseModel):
    evaluated: int
    triggered: list[AlertResponse]


class NotificationChannelCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    kind: ChannelKind
    url: HttpUrl
    headers: dict[str, str] = Field(default_factory=dict, max_length=20)
    payload_fields: list[str] | None = None
    custom_fields: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_webhook_options(self):
        import json
        import re
        from packages.alerting.dispatchers.webhook import WEBHOOK_FIELDS
        if self.kind != "WEBHOOK" and (self.headers or self.payload_fields is not None or self.custom_fields):
            raise ValueError("Custom headers and fields are available for HTTP webhooks only.")
        for name, value in self.headers.items():
            if not re.fullmatch(r"[!#$%&'*+.^_`|~0-9A-Za-z-]+", name) or name.lower() in ("host", "content-length", "connection", "transfer-encoding", "content-type") or name.lower().startswith("x-mlite-") or len(value)>4096 or '\r' in value or '\n' in value:
                raise ValueError("Invalid or reserved webhook header.")
        if len({name.lower() for name in self.headers}) != len(self.headers):
            raise ValueError("Duplicate webhook headers.")
        if self.payload_fields is not None and (len(set(self.payload_fields)) != len(self.payload_fields) or any(key not in WEBHOOK_FIELDS for key in self.payload_fields)):
            raise ValueError("Unknown or duplicate webhook payload field.")
        if len(json.dumps(self.custom_fields,allow_nan=False).encode()) > 8192:
            raise ValueError("Custom fields must fit within 8 KB.")
        return self


class NotificationChannelResponse(BaseModel):
    id: str
    name: str
    kind: ChannelKind
    url: str
    enabled: bool
    last_test_at: datetime | None = None
    last_test_ok: bool | None = None
    created_at: datetime
    has_headers: bool = False
    payload_fields: list[str] | None = None
    custom_fields: dict[str, Any] | None = None

    model_config = {"from_attributes": True}


class AlertSummaryResponse(BaseModel):
    open_critical: int
    open_warning: int
    resolved_7d: int
    mttr_minutes: float | None = Field(None, description="None when no alert was ever resolved")
