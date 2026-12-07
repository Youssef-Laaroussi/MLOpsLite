export type UserRole = "ADMIN" | "USER" | "DEVELOPER" | "MAINTAINER" | "VIEWER";

export interface User {
  id: string;
  email: string;
  username: string;
  full_name?: string;
  avatar_url?: string;
  role: UserRole;
  is_active?: boolean;
  permissions?: string[];
  created_at?: string;
  updated_at?: string;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  full_key?: string;
  key?: string;
  scopes?: Record<string, unknown> | null;
  created_at: string;
  expires_at?: string | null;
  last_used_at?: string | null;
  is_revoked: boolean;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  action: string;
  resource_type: string;
  resource_id?: string | null;
  resource_name?: string | null;
  user_id?: string | null;
  user_email?: string | null;
  ip_address?: string | null;
  status?: string;
  changes_json?: Record<string, unknown> | null;
  details?: Record<string, any>;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  owner_id?: string | null;
  description?: string;
  git_url?: string;
  default_branch?: string;
  status: "active" | "archived" | "ACTIVE" | "ARCHIVED";
  models_count?: number;
  datasets_count?: number;
  deployments_count?: number;
  created_at: string;
  updated_at: string;
}


export interface ModelVersion {
  version: number;
  stage: "DEVELOPMENT" | "CANDIDATE" | "STAGING" | "PRODUCTION" | "ARCHIVED";
  metrics?: Record<string, number>;
  mlflow_run_id?: string;
  artifact_path?: string;
  created_at: string;
}

export interface RegisteredModel {
  primary_metric?: string | null;
  framework?: string;
  description?: string;
  owner?: string;
  updated_at?: string;
  name: string;
  version: number;
  stage: string;
  metrics?: Record<string, number>;
  mlflow_run_id?: string;
  created_at: string;
}

export interface Deployment {
  id: string;
  project_id?: string | null;
  model_name: string;
  model_version: number;
  container_id?: string;
  port: number;
  endpoint_url: string;
  status: "PENDING" | "RUNNING" | "STOPPED" | "FAILED";
  error_message?: string;
  created_at: string;
  updated_at?: string;
  config?: Record<string, unknown> | null;
  rollout?: {
    strategy: "direct";
    traffic_scope: "deployment_endpoint";
    model_version: number;
    active: boolean;
    traffic_percent: number;
    supports_canary: boolean;
  };
}

export interface DeploymentRollout {
  id: string; model_name: string; project_id: string | null;
  mode: "stable" | "staging" | "canary";
  stable_id: string; stable_version: number; stable_percent: number; stable_status: string;
  canary_id: string | null; canary_version: number | null; canary_percent: number; canary_status: string | null;
  endpoint_path: string; active: boolean; available?: boolean; unavailable_reason?: string | null;
  state?: "running" | "aborted" | "blocked" | "degraded";
  reason?: string | null; analysis_state?: string; checked_at?: string; last_window_end?: string;
  last_measurement?: { window_start: string; window_end: string; requests: number; errors: number; error_rate: number | null; max_sampled_p95_ms: number | null } | null;
  signals?: {
    errors: { state: string; value: number | null; threshold: number; failures: number; limit: number };
    latency: { state: string; value: number | null; threshold: number; failures: number; limit: number };
    readiness: { state: string; value: boolean | null; failures: number; limit: number };
  };
  analysis?: { window_seconds: number; min_requests: number; error_rate_threshold: number; latency_p95_ms: number; failure_limit: number; health_failure_limit: number } | null;
}

export interface DeploymentMetric {
  timestamp: string;
  requests_count: number;
  error_count: number;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
}

export interface DatasetColumn {
  name: string;
  dtype: string;
  null_count: number;
  null_pct?: number;
  unique_count?: number;
  min_val?: string | number;
  max_val?: string | number;
  sample_values?: (string | number)[];
}

export interface DatasetPreview {
  version_num: number;
  total_rows: number;
  offset: number;
  limit: number;
  columns: { name: string; dtype: string }[];
  rows: Record<string, unknown>[];
}

export interface DatasetVersion {
  id: string;
  dataset_id: string;
  version_num: number;
  hash_sha256: string;
  row_count: number;
  column_count: number;
  size_bytes: number;
  schema_json?: Record<string, any>;
  s3_key?: string;
  description?: string;
  created_at: string;
}

export interface Dataset {
  id: string;
  project_id?: string;
  name: string;
  format: string;
  description?: string;
  created_at: string;
  updated_at?: string;
  version_num?: number;
  versions_count?: number;
  row_count?: number;
  column_count?: number;
  size_bytes?: number;
  hash_sha256?: string;
  s3_key?: string;
  has_storage_reference?: boolean;
  quality_score?: number;
  quality_report?: DataQualitySummary | null;
  downstream_models?: string[] | null;
  columns?: DatasetColumn[];
  sample_records?: Record<string, any>[];
  latest_version?: DatasetVersion;
  dvc?: DvcSnapshot | null;
}

export type DvcSnapshot = {
  engine: "dvc"; dvc_version: string; git_commit: string; dvc_hash: string;
  hash_algorithm: string; pointer: string; filename: string; sha256: string;
  remote_url: string; pushed_at: string; restore_verified_at: string | null; restored_sha256?: string;
};

export interface SystemStats {
  error?: string;
  projects_count: number;
  models_count: number;
  datasets_count?: number;
  experiments_count?: number;
  active_deployments: number;
  alerts_count: number;
  system_healthy: boolean;
  infrastructure?: Record<"cpu" | "memory" | "storage", number | null>;
  stages?: {
    production: number;
    candidate?: number;
    staging: number;
    development: number;
    archived: number;
  };
  funnel?: { name: string; value: number }[];
  benchmarks?: {
    model: string;
    full_name: string;
    project_id?: string | null;
    project_name?: string | null;
    stage: string;
    auc: number | null;
    f1: number | null;
    accuracy?: number | null;
    has_metrics: boolean;
    metrics?: Record<string, number>;
  }[];
  latency_telemetry?: {
    time: string;
    p50: number | null;
    p95: number | null;
    p99?: number | null;
    reqs: number;
  }[];
  drift_trajectory?: {
    id?: string;
    date: string;
    model_name: string;
    drift_share: number;
    drift_status: string;
  }[];
}

export interface SubsystemService {
  name: string;
  status: "online" | "offline" | "degraded" | "unavailable";
  latency: string;
  uptime: string;
  p95_response_time_ms?: number | null;
  sample_count?: number;
  window_seconds?: number;
}

export interface ServiceRuntime {
  uptime_seconds?: number;
  uptime_text?: string;
  uptime_note?: string;
  cpu_percent?: number | null;
  memory_mb?: number | null;
  resources_text?: string;
}

export interface ExperimentRun {
  run_id: string;
  run_name?: string;
  status: string;
  start_time?: number;
  end_time?: number;
  metrics: Record<string, number>;
  params: Record<string, string>;
  tags?: Record<string, string>;
}

export interface ExperimentArtifact {
  path: string;
  is_dir: boolean;
  size: number | null;
}

export interface Experiment {
  experiment_id: string;
  name: string;
  project_id?: string | null;
  artifact_location?: string;
  lifecycle_stage?: string;
  tags?: Record<string, string>;
  created_at?: string | null;
  runs_count?: number | null;
  runs?: ExperimentRun[];
}

export interface DriftEvaluationItem {
  id: string;
  model_name: string;
  deployment_id?: string | null;
  drift_share: number;
  drift_status: "LOW" | "MEDIUM" | "HIGH";
  drifted_features?: string[] | null;
  metrics?: Record<string, any> | null;
  html_report_path?: string | null;
  created_at: string;
}

export interface TelemetryPoint {
  time: string;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  requests: number;
  errors: number;
}

export interface DataQualitySummary {
  id: string;
  dataset_id: string;
  score: number;
  status: "PASS" | "WARN" | "FAIL";
  rows_count: number;
  cols_count: number;
  null_percentage: number;
  duplicate_percentage: number;
  created_at: string;
}

export interface DataHealth {
  series: { date: string; freshness_minutes: number | null }[];
  datasets: { dataset_id: string; name: string; version_id: string | null; validation_pass_rate: number | null;
    validation_status: "PASS" | "WARN" | "FAIL" | null; evaluated_rows: number | null; passed_rows: number | null; validated_at: string | null }[];
  freshness_definition: string;
  validation_definition: string;
}

export interface MonitoringSummary {
  model_name: string;
  models_available: string[];
  latest_drift?: DriftEvaluationItem | null;
  drift_history: DriftEvaluationItem[];
  drift_history_truncated?: boolean;
  telemetry: TelemetryPoint[];
  active_deployments: number;
  total_predictions: number;
  latest_quality?: DataQualitySummary | null;
}

export type AlertSeverity = "INFO" | "WARNING" | "HIGH" | "CRITICAL";
export type AlertStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";

export interface Alert {
  id: string;
  project_id?: string | null;
  model_name?: string | null;
  deployment_id?: string | null;
  event_type: string;
  severity: AlertSeverity;
  title: string;
  message: string;
  details_json?: Record<string, any> | null;
  status: AlertStatus;
  acknowledged_by?: string | null;
  created_at: string;
  resolved_at?: string | null;
  updated_at?: string | null;
}

export interface AlertRule {
  id: string;
  name: string;
  metric: "drift_share" | "latency_p95_ms" | "failed_deployments" | "error_rate";
  deployment_id?: string | null;
  window_seconds?: number | null;
  min_requests?: number;
  automatic?: boolean;
  operator: ">" | ">=" | "<" | "<=";
  threshold: number;
  model_name?: string | null;
  severity: AlertSeverity;
  enabled: boolean;
  notification_channel_ids?: string[] | null;
  created_at: string;
}

export interface AlertFeed {
  items: Alert[]; total: number; page: number; page_size: number;
}

export interface AlertRulePreview {
  metric: AlertRule["metric"];
  observations: Record<string, number>;
  points: { model_name: string; timestamp: string; value: number }[];
  snapshot: boolean;
  history_truncated: boolean;
  evaluation_interval_seconds: number;
}

export interface NotificationChannel {
  id: string;
  name: string;
  kind: "SLACK" | "DISCORD" | "WEBHOOK";
  url: string;
  enabled: boolean;
  last_test_at?: string | null;
  last_test_ok?: boolean | null;
  created_at: string;
  has_headers?: boolean;
  payload_fields?: string[] | null;
  custom_fields?: Record<string, unknown> | null;
}

export interface AlertSummary {
  open_critical: number;
  open_warning: number;
  resolved_7d: number;
  mttr_minutes: number | null;
}


export interface DatasetFreshnessSummary {
  generated_at: string;
  total: number;
  on_time: number;
  late: number;
  no_rule: number;
  no_data: number;
  average_age_seconds: number | null;
  next_due_at: string | null;
  validation: { healthy: number; warning: number; failed: number; not_validated: number };
  datasets: { dataset_id: string; name: string; status: "on_time" | "late" | "no_rule" | "no_data";
    last_refresh_at: string | null; age_seconds: number | null; expected_interval_seconds: number | null;
    next_due_at: string | null; validation_status: string }[];
}

export interface DeploymentReadiness {
  deployment_id: string; model_version: number;
  status: "Ready" | "Warning" | "Pending Checks" | "Not Applicable";
  checked_at: string; expires_at: string; validation_checked_at?: string | null;
  checks: { health: boolean | null; schema: boolean | null; signature: boolean | null; artifact: boolean | null };
  details: Record<string, string>;
  rollback: { version: number | null; available: boolean; reasons: string[]; checked_at?: string | null };
}

export interface TrafficHistory {
  series: { date: string; requests: number | null; errors: number | null; p95: number | null; rate: number | null }[];
  average_p95: number | null; error_rate: number | null;
  timezone: string; latency_aggregation: "mean_reported_p95"; invalid_samples: number; checked_at: string;
}
export type PredictionPayload =
  | { inputs: unknown[][] }
  | { dataframe_records: Record<string, unknown>[] }
  | { dataframe_split: { columns: string[]; data: unknown[][] } };

export type DeploymentInputContract = {
  model: string;
  version: string;
  framework: string;
  task: string | null;
  features: { name: string; dtype: string; required: boolean }[];
  input_schema: { name?: string; type: unknown; required?: boolean }[];
  output_schema: Record<string, unknown>[];
  input_example: PredictionPayload | null;
  example_message: string;
};

export type PredictionResult = {
  prediction_ids?: string[];
  deployment_id?: string;
  predictions: unknown[];
  model: string;
  version: string;
  latency_ms: number;
};
