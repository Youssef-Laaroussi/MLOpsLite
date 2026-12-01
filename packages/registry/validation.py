"""One production-readiness policy shared by API reads and stage transitions."""
import asyncio
from datetime import UTC, datetime
import hashlib
import json
import logging
from pathlib import Path
import subprocess
import sys
import tempfile

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from packages.core.models.model_registry import ModelValidationReport, ModelVersion

CHECKS = ("schema_valid", "signature_valid", "artifact_available", "model_card_complete")
_slots = asyncio.Semaphore(2)
logger = logging.getLogger(__name__)


class PromotionBlocked(Exception):
    def __init__(self, report: dict):
        self.report = report
        super().__init__("Production requires all four validation checks to pass.")


def pending_report() -> dict:
    return {"status": "not_checked", "checked_at": None, "artifact_available": False, "signature": None,
            "model_card": {"complete": False, "missing": ["Run validation first"]},
            "checks": dict.fromkeys(CHECKS, None), "check_details": dict.fromkeys(CHECKS, "Run validation first"),
            "passed": 0, "total": 4, "ready": False}


def _execute(payload: dict) -> dict:
    with tempfile.TemporaryDirectory(prefix="mlite-validation-") as workspace:
        output = Path(workspace) / "report.json"
        try:
            result = subprocess.run(
                [sys.executable, "-m", "packages.registry.validation_worker", str(output)],
                input=json.dumps(payload), text=True, capture_output=True, timeout=90,
                env=None,
            )
            if result.returncode != 0 or not output.exists():
                raise RuntimeError("Validation worker failed")
            return json.loads(output.read_text())
        except (subprocess.TimeoutExpired, RuntimeError, ValueError, OSError) as exc:
            logger.warning("Model validation worker did not complete: %s", type(exc).__name__)
            report = pending_report()
            report.update(status="failed", checked_at=datetime.now(UTC).isoformat(),
                          model_card={"complete": False, "missing": ["Runtime validation did not complete"]},
                          checks=dict.fromkeys(CHECKS, False),
                          check_details=dict.fromkeys(CHECKS, "Validation exceeded 90 seconds" if isinstance(exc, subprocess.TimeoutExpired) else "Validation worker failed; retry or inspect API logs"))
            return report


class ModelValidationService:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def check(self, version: ModelVersion, *, force: bool = False) -> dict:
        payload = {"uri": version.mlflow_model_uri, "run_id": version.mlflow_run_id, "metrics": version.metrics or {}}
        fingerprint = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        if not force:
            saved = await self.session.scalar(select(ModelValidationReport).where(
                ModelValidationReport.version_id == version.id,
                ModelValidationReport.fingerprint == fingerprint,
            ).order_by(ModelValidationReport.created_at.desc()).limit(1))
            return saved.report if saved else pending_report()
        async with _slots:
            report = await asyncio.to_thread(_execute, payload)
        self.session.add(ModelValidationReport(version_id=version.id, fingerprint=fingerprint, report=report))
        await self.session.flush()
        return report
