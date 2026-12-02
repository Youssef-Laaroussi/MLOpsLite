"""Exercise routing decisions and their actual proxy destination."""
import json
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from fastapi.responses import JSONResponse
from starlette.requests import Request
from pydantic import ValidationError
from packages.core.models.deployment import DeploymentStatus
from packages.deployment.rollouts import ROLLOUT_KEY, choose_target
from packages.deployment.server.schemas import PredictionRequest
from apps.api.routers.deployments import RolloutUpdate, configure_rollout, predict_rollout


class RolloutRoutingTests(unittest.IsolatedAsyncioTestCase):
    def test_all_percentage_boundaries(self):
        for weight in (0, 1, 20, 50, 99, 100):
            config = {"mode": "canary", "canary_id": "candidate", "canary_percent": weight}
            targets = [choose_target("baseline", config, draw=draw)[0] for draw in range(100)]
            self.assertEqual(targets.count("candidate"), weight)
            self.assertEqual(targets.count("baseline"), 100 - weight)

    def test_staging_and_invalid_configuration_are_rejected(self):
        with self.assertRaises(HTTPException) as error:
            choose_target("baseline", {"mode": "staging"})
        self.assertEqual(error.exception.status_code, 409)
        for values in ({"mode": "canary", "canary_percent": 20},
                       {"mode": "canary", "canary_id": "candidate", "canary_percent": 101},
                       {"mode": "stable", "canary_percent": 20}):
            with self.assertRaises(ValidationError):
                RolloutUpdate(**values)

    async def test_proxy_sends_requests_to_both_real_selected_roles(self):
        stable = SimpleNamespace(id="baseline", model_name="model", model_version=1, project_id="project",
            config={ROLLOUT_KEY: {"mode": "canary", "canary_id": "candidate", "canary_percent": 20}})
        canary = SimpleNamespace(id="candidate", model_name="model", model_version=2, project_id="project")
        service = SimpleNamespace(get_deployment=AsyncMock(side_effect=lambda key: {"baseline": stable, "candidate": canary}.get(key)))
        async def forward(identifier, _service, path, payload):
            return JSONResponse({"target": identifier, "path": path, "inputs": payload["inputs"]})
        with patch("apps.api.routers.deployments._proxy_inference", side_effect=forward) as proxy:
            for draw, expected, role in ((0, "candidate", "canary"), (19, "candidate", "canary"), (20, "baseline", "stable"), (99, "baseline", "stable")):
                with patch("packages.deployment.rollouts.secrets.randbelow", return_value=draw):
                    result = await predict_rollout("baseline", PredictionRequest(inputs=[[1.0]]), service)
                self.assertEqual(json.loads(result.body)["target"], expected)
                self.assertEqual(result.headers["X-MLite-Traffic-Role"], role)
            self.assertEqual(proxy.call_count, 4)
            canary.project_id = "other-project"
            with patch("packages.deployment.rollouts.secrets.randbelow", return_value=0), self.assertRaises(HTTPException):
                await predict_rollout("baseline", PredictionRequest(inputs=[[1.0]]), service)
            self.assertEqual(proxy.call_count, 4)

    async def test_update_persists_weights_and_audits_the_change(self):
        stable = SimpleNamespace(id="baseline", model_name="model", model_version=1, project_id="project", status=DeploymentStatus.RUNNING, config={"keep": "existing"})
        canary = SimpleNamespace(id="candidate", model_name="model", model_version=2, project_id="project", status=DeploymentStatus.RUNNING, config={})
        session = SimpleNamespace(flush=AsyncMock())
        service = SimpleNamespace(session=session, get_deployment=AsyncMock(side_effect=lambda key: {"baseline": stable, "candidate": canary}.get(key)), list_deployments=AsyncMock(return_value=[stable, canary]))
        audit = AsyncMock()
        with patch("packages.registry.service.ModelRegistryService.get_version", AsyncMock(return_value=SimpleNamespace(mlflow_model_uri="model-uri"))), patch("apps.api.routers.deployments.asyncio.to_thread", AsyncMock(return_value=["same-schema", "same-schema"])), patch("apps.api.routers.deployments._proxy_inference", AsyncMock(return_value=JSONResponse({"status": "ready"}))), patch("apps.api.routers.deployments.AuditService.log", audit):
            result = await configure_rollout("baseline", RolloutUpdate(mode="canary", canary_id="candidate", canary_percent=20), Request({"type": "http", "headers": []}), SimpleNamespace(id="owner", email="owner@example.test"), service)
        self.assertEqual(stable.config[ROLLOUT_KEY]["canary_percent"], 20)
        self.assertEqual(stable.config["keep"], "existing")
        self.assertEqual(result["stable_percent"], 80)
        self.assertEqual(audit.await_args.kwargs["changes"]["current"]["canary_percent"], 20)
        canary.model_name = "other-model"
        with self.assertRaises(HTTPException) as error:
            await configure_rollout("baseline", RolloutUpdate(mode="canary", canary_id="candidate", canary_percent=20), Request({"type": "http", "headers": []}), SimpleNamespace(id="owner", email="owner@example.test"), service)
        self.assertEqual(error.exception.status_code, 422)


if __name__ == "__main__":
    unittest.main()
