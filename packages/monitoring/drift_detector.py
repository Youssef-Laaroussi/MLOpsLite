"""Feature data drift detector comparing reference datasets against production inference payloads."""

import asyncio
import logging
from uuid import uuid4

import pandas as pd
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.core.models.deployment import Deployment
from packages.core.models.model_registry import RegisteredModel
from packages.core.models.monitoring import DriftEvaluation, DriftSeverity
from packages.core.storage.layout import evaluation_key, resource_prefix
from packages.monitoring.evidently_engine import EvidentlyEngine

logger = logging.getLogger(__name__)


class DataDriftDetector:
    """Calculates statistical drift scores between reference and production distributions."""

    def __init__(
        self,
        session: AsyncSession,
        evidently_engine: EvidentlyEngine | None = None,
        default_drift_threshold: float = 0.20,
    ) -> None:
        self.session = session
        self.evidently = evidently_engine or EvidentlyEngine()
        self.default_drift_threshold = default_drift_threshold

    @staticmethod
    def classify_severity(drift_share: float) -> DriftSeverity:
        """Classify drift ratio into LOW (<10%), MEDIUM (10-25%), or HIGH (>25%)."""
        if drift_share < 0.10:
            return DriftSeverity.LOW
        elif drift_share <= 0.25:
            return DriftSeverity.MEDIUM
        return DriftSeverity.HIGH

    async def evaluate_drift(
        self,
        model_name: str,
        reference_df: pd.DataFrame,
        current_df: pd.DataFrame,
        deployment_id: str | None = None,
        run_id: str = "drift-eval",
        evaluation_context: dict | None = None,
    ) -> DriftEvaluation:
        """Execute drift analysis, classify severity, and persist record."""
        model = await self.session.scalar(select(RegisteredModel).where(RegisteredModel.name == model_name))
        if model is None:
            raise ValueError("Register the model before evaluating drift.")
        prefix = await resource_prefix(self.session, model, "models")
        if deployment_id:
            deployment = await self.session.get(Deployment, deployment_id)
            if deployment is None or deployment.model_name != model_name:
                raise ValueError("Choose a deployment of this model.")
            prefix += f"/versions/v{deployment.model_version:06d}"
        evaluation_id = str(uuid4())
        # A unique evaluation key prevents repeated run labels overwriting history.
        res = await asyncio.to_thread(self.evidently.run_drift_report,
            reference_data=reference_df,
            current_data=current_df,
            project_name=model_name,
            model_version=str(deployment.model_version) if deployment_id else "unspecified",
            run_id=run_id,
            storage_prefix=evaluation_key(prefix, "drift", evaluation_id),
            drift_threshold=self.default_drift_threshold,
        )

        if res.get("success") is not True:
            raise ValueError("Drift evaluation failed; no result was recorded.")
        drift_share = float(res["drift_share"])
        drifted_features = res.get("drifted_features", [])
        severity = self.classify_severity(drift_share)

        evaluation = DriftEvaluation(
            id=evaluation_id,
            model_name=model_name,
            deployment_id=deployment_id,
            drift_share=drift_share,
            drift_status=severity,
            drifted_features=drifted_features,
            metrics_json={**res.get("metrics", {}), "mlite_context": evaluation_context or {}},
            html_report_path=res.get("html_report_path"),
        )
        self.session.add(evaluation)
        await self.session.flush()
        await self.session.refresh(evaluation)
        return evaluation

    async def get_latest_evaluations(
        self,
        model_name: str,
        limit: int = 10,
    ) -> list[DriftEvaluation]:
        """Fetch historical drift evaluations for a model."""
        query = (
            select(DriftEvaluation)
            .where(DriftEvaluation.model_name == model_name)
            .order_by(DriftEvaluation.created_at.desc())
            .limit(limit)
        )
        result = await self.session.execute(query)
        return list(result.scalars().all())
