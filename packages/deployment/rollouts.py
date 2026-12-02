"""Persisted traffic allocation for authenticated shared inference endpoints."""
import secrets

from fastapi import HTTPException

from packages.core.models.deployment import DeploymentStatus

ROLLOUT_KEY = "_mlite_rollout"


def rollout_config(deployment):
    stored = (deployment.config or {}).get(ROLLOUT_KEY)
    if isinstance(stored, dict):
        return stored
    environment = str((deployment.config or {}).get("environment", "")).strip().lower()
    return {"mode": "staging" if environment == "staging" else "stable", "canary_id": None, "canary_percent": 0}


def choose_target(stable_id: str, config: dict, *, draw: int | None = None) -> tuple[str, str]:
    if config["mode"] == "staging":
        raise HTTPException(409, "Staging-only endpoints do not accept production rollout traffic. Use the deployment test endpoint.")
    weight = config.get("canary_percent", 0) if config["mode"] == "canary" else 0
    if weight and (secrets.randbelow(100) if draw is None else draw) < weight:
        return config["canary_id"], "canary"
    return stable_id, "stable"


def rollout_view(stable, canary=None):
    config = rollout_config(stable)
    from packages.deployment.guardrails import DEFAULT_ANALYSIS
    policy = {**DEFAULT_ANALYSIS, **(config.get("analysis") or {})}
    if policy.get("latency_p95_ms") is None:
        policy["latency_p95_ms"] = DEFAULT_ANALYSIS["latency_p95_ms"]
    measurement = config.get("last_measurement") or {}
    signals = {
        "errors": {"state": config.get("error_state", "pending"), "value": measurement.get("error_rate"),
                   "threshold": policy["error_rate_threshold"], "failures": config.get("error_failures", 0), "limit": policy["failure_limit"]},
        "latency": {"state": config.get("latency_state", "pending"), "value": measurement.get("max_sampled_p95_ms"),
                    "threshold": policy["latency_p95_ms"], "failures": config.get("latency_failures", 0), "limit": policy["failure_limit"]},
        "readiness": {"state": "pending" if config.get("canary_ready") is None else "passed" if config.get("canary_ready") else "failed",
                      "value": config.get("canary_ready"), "failures": config.get("health_failures", 0), "limit": policy["health_failure_limit"]},
    }
    weight = config.get("canary_percent", 0) if config["mode"] == "canary" else 0
    reason = None
    if config["mode"] == "staging":
        reason = "Staging only: production routing is disabled."
    elif config.get("state") == "blocked":
        reason = config.get("reason", "No healthy Stable rollback target is available.")
    elif weight < 100 and (stable.status != DeploymentStatus.RUNNING or config.get("stable_ready") is False):
        reason = "The Stable deployment is not running. Restore it or change the rollout allocation."
    elif config["mode"] == "canary" and (canary is None or canary.status != DeploymentStatus.RUNNING
            or canary.id == stable.id or canary.model_name != stable.model_name
            or canary.project_id != stable.project_id or canary.model_version == stable.model_version):
        reason = "The Canary deployment is unavailable. Restore it or switch to Stable routing."
    return {"id": stable.id, "model_name": stable.model_name, "project_id": stable.project_id,
            "mode": config["mode"], "stable_id": stable.id, "stable_version": stable.model_version,
            "canary_id": config.get("canary_id"), "canary_version": canary.model_version if canary else None,
            "canary_percent": weight, "stable_percent": 100 - weight if config["mode"] != "staging" else 0,
            "stable_status": stable.status.value, "canary_status": canary.status.value if canary else None,
            "available": reason is None, "unavailable_reason": reason,
            "state": config.get("state", "running"), "reason": config.get("reason"),
            "analysis": policy, "signals": signals, "analysis_state": config.get("analysis_state", "pending"),
            "last_measurement": config.get("last_measurement"), "last_window_end": config.get("last_window_end"), "checked_at": config.get("checked_at"),
            "endpoint_path": f"/api/v1/deployments/{stable.id}/rollout/predict",
            "active": stable.status == DeploymentStatus.RUNNING or (canary is not None and canary.status == DeploymentStatus.RUNNING)}
