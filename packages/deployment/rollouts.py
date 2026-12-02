"""Persisted traffic allocation for authenticated shared inference endpoints."""
import secrets
from fastapi import HTTPException
from packages.core.models.deployment import DeploymentStatus

ROLLOUT_KEY = "_mlite_rollout"


def rollout_config(deployment):
    stored = (deployment.config or {}).get(ROLLOUT_KEY)
    if isinstance(stored, dict):
        return stored
    environment = str((deployment.config or {}).get("environment", "")).lower()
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
    weight = config.get("canary_percent", 0) if config["mode"] == "canary" else 0
    return {"id": stable.id, "model_name": stable.model_name, "project_id": stable.project_id,
            "mode": config["mode"], "stable_id": stable.id, "stable_version": stable.model_version,
            "canary_id": config.get("canary_id"), "canary_version": canary.model_version if canary else None,
            "canary_percent": weight, "stable_percent": 100 - weight if config["mode"] != "staging" else 0,
            "stable_status": stable.status.value, "canary_status": canary.status.value if canary else None,
            "endpoint_path": f"/api/v1/deployments/{stable.id}/rollout/predict",
            "active": stable.status == DeploymentStatus.RUNNING or (canary is not None and canary.status == DeploymentStatus.RUNNING)}
