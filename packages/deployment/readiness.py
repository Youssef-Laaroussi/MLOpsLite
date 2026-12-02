"""Real deployment checks, kept separate from rollback-target eligibility."""

import json
from datetime import UTC, datetime, timedelta

import httpx

from packages.core.models.deployment import DeploymentStatus
from packages.deployment.guardrails import ready
from packages.deployment.serving_auth import serving_headers
from packages.registry.service import ModelRegistryService
from packages.registry.validation import ModelValidationService

VALIDATION_TTL = timedelta(minutes=15)


def contract(signature):
    if (
        not isinstance(signature, dict)
        or not signature.get("inputs")
        or not signature.get("outputs")
    ):
        return None
    try:
        normalized = {
            key: json.loads(value) if isinstance(value, str) else value
            for key, value in signature.items()
        }
        return json.dumps(normalized, sort_keys=True)
    except (ValueError, TypeError):
        return None


class DeploymentReadinessService:
    def __init__(self, session):
        self.session = session
        self.registry = ModelRegistryService(session)
        self.validation = ModelValidationService(session)

    async def report(self, version, *, refresh=False, force=False):
        report = await self.validation.check(version)
        checked = report.get("checked_at")
        try:
            timestamp = datetime.fromisoformat(checked) if checked else None
            if timestamp is not None and timestamp.tzinfo is None:
                timestamp = timestamp.replace(tzinfo=UTC)
            stale = timestamp is None or datetime.now(UTC) - timestamp > VALIDATION_TTL
        except (ValueError, TypeError):
            stale = True
        if force or (refresh and stale):
            report = await self.validation.check(version, force=True)
        elif stale:
            report = {
                **report,
                "checks": dict.fromkeys(report.get("checks", {})),
                "check_details": dict.fromkeys(report.get("checks", {}), "Validation is missing or expired; run checks."),
            }
        return report

    async def target(
        self, deployment, target_version=None, *, refresh=False, force=False, current_report=None
    ):
        versions = await self.registry.get_versions(deployment.model_name)
        previous = [item for item in versions if item.version < deployment.model_version]
        selected = (
            next((item for item in versions if item.version == target_version), None)
            if target_version is not None
            else max(previous, key=lambda item: item.version, default=None)
        )
        if selected is None or selected.version >= deployment.model_version:
            return {
                "version": None,
                "available": False,
                "reasons": ["No earlier registered version is available for rollback."],
            }
        current = await self.registry.get_version(deployment.model_name, deployment.model_version)
        if current is None:
            return {
                "version": selected.version,
                "available": False,
                "reasons": [
                    "The current registered version is missing; its serving contract cannot be checked."
                ],
            }
        if current_report is None:
            current_report = await self.report(current, refresh=refresh, force=force)
        target_report = (
            await self.validation.check(selected, force=True)
            if force
            else await self.report(selected, refresh=refresh)
        )
        reasons = []
        details = target_report.get("check_details", {})
        for key in ("schema_valid", "signature_valid", "artifact_available", "model_card_complete"):
            if target_report.get("checks", {}).get(key) is not True:
                reasons.append(
                    f"Rollback v{selected.version}: {details.get(key) or key.replace('_', ' ')}"
                )
        source_contract, target_contract = (
            contract(current_report.get("signature")),
            contract(target_report.get("signature")),
        )
        if source_contract is None or target_contract is None or source_contract != target_contract:
            reasons.append(
                "Current and rollback input/output/parameter contracts are missing or incompatible."
            )
        return {
            "version": selected.version,
            "available": not reasons,
            "reasons": reasons,
            "checked_at": target_report.get("checked_at"),
        }

    async def live_health(self, deployment):
        if not await ready(deployment):
            return False
        name = f"mlite-{deployment.model_name}-v{deployment.model_version}-{deployment.port}"
        try:
            async with httpx.AsyncClient(timeout=3) as client:
                response = await client.get(
                    f"http://{name}:8000/metadata", headers=serving_headers(deployment.config)
                )
            metadata = response.json()
            return (
                response.status_code == 200
                and isinstance(metadata, dict)
                and metadata.get("model") == deployment.model_name
                and str(metadata.get("version")) == str(deployment.model_version)
            )
        except (httpx.HTTPError, ValueError):
            return False

    async def check(self, deployment, *, refresh=False, target_version=None, force=False):
        now = datetime.now(UTC)
        result = {
            "deployment_id": deployment.id,
            "model_version": deployment.model_version,
            "status": "Not Applicable",
            "checked_at": now.isoformat(),
            "expires_at": (now + timedelta(seconds=60)).isoformat(),
            "checks": dict.fromkeys(("health", "schema", "signature", "artifact"), None),
            "details": {},
            "rollback": {"version": None, "available": False, "reasons": []},
        }
        if deployment.status != DeploymentStatus.RUNNING:
            result["details"] = dict.fromkeys(result["checks"], "Deployment is not running.")
            return result
        health = await self.live_health(deployment)
        result["checks"]["health"] = health
        result["details"]["health"] = (
            "Live readiness probe passed; model is loaded."
            if health
            else "Endpoint is not ready, unreachable, or serving a different model/version."
        )
        version = await self.registry.get_version(deployment.model_name, deployment.model_version)
        if version is None:
            result["status"] = "Warning"
            result["details"].update(
                dict.fromkeys(("schema", "signature", "artifact"), "Registered model version is missing.")
            )
            return result
        report = await self.report(version, refresh=refresh, force=force)
        for field, key in (
            ("schema", "schema_valid"),
            ("signature", "signature_valid"),
            ("artifact", "artifact_available"),
        ):
            result["checks"][field] = report.get("checks", {}).get(key)
            result["details"][field] = report.get("check_details", {}).get(key, "Not checked yet.")
        result["validation_checked_at"] = report.get("checked_at")
        result["rollback"] = await self.target(
            deployment, target_version, refresh=refresh, force=force, current_report=report
        )
        result["checks"]["health"] = await self.live_health(deployment)
        result["details"]["health"] = (
            "Live readiness and model/version identity checks passed."
            if result["checks"]["health"]
            else "Endpoint is not ready, unreachable, or serving a different model/version."
        )
        completed = datetime.now(UTC)
        result["checked_at"] = completed.isoformat()
        result["expires_at"] = (completed + timedelta(seconds=60)).isoformat()
        values = list(result["checks"].values())
        result["status"] = (
            "Warning"
            if False in values
            else "Pending Checks"
            if None in values
            else "Ready"
            if result["rollback"]["available"]
            else "Warning"
        )
        return result
