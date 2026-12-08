"""One production-readiness policy shared by API reads and stage transitions."""

import asyncio
import hashlib
import json
import logging
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.core.models.model_registry import ModelValidationReport, ModelVersion
from packages.registry.validation_report import CHECKS, pending_report

_slots = asyncio.Semaphore(2)
logger = logging.getLogger(__name__)


class PromotionBlocked(Exception):
    def __init__(self, report: dict):
        self.report = report
        super().__init__("Production requires all four validation checks to pass.")


def _execute(payload: dict) -> dict:
    from packages.deployment.docker_manager import DockerManager

    try:
        return DockerManager().validate_model(payload)
    except Exception as exc:
        # Fail closed. Never fall back to loading a model in the API process.
        logger.warning("Isolated model validation failed: %s", type(exc).__name__)
        report = pending_report()
        report.update(
            status="failed",
            checked_at=datetime.now(UTC).isoformat(),
            model_card={"complete": False, "missing": ["Isolated validation did not complete"]},
            checks=dict.fromkeys(CHECKS, False),
            check_details=dict.fromkeys(
                CHECKS, "Isolated validation failed; check Docker, rebuild mlite-serving, and retry"
            ),
        )
        return report


class ModelValidationService:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def check(self, version: ModelVersion, *, force: bool = False) -> dict:
        payload = {
            "uri": version.mlflow_model_uri or version.artifact_path,
            "run_id": version.mlflow_run_id,
            "metrics": version.metrics or {},
        }
        fingerprint = hashlib.sha256(
            json.dumps({"policy": "isolated-v1", **payload}, sort_keys=True).encode()
        ).hexdigest()
        if not force:
            saved = await self.session.scalar(
                select(ModelValidationReport)
                .where(
                    ModelValidationReport.version_id == version.id,
                    ModelValidationReport.fingerprint == fingerprint,
                )
                .order_by(ModelValidationReport.created_at.desc())
                .limit(1)
            )
            return saved.report if saved else pending_report()
        async with _slots:
            report = await asyncio.to_thread(_execute, payload)
        self.session.add(
            ModelValidationReport(version_id=version.id, fingerprint=fingerprint, report=report)
        )
        await self.session.flush()
        return report
