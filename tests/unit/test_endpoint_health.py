"""Health includes model readiness, not just an HTTP response."""
import pytest
from apps.api.routers.deployments import endpoint_health_status


@pytest.mark.parametrize("code,payload,expected", [
    (200, {"status": "healthy", "model_loaded": True}, "healthy"),
    (200, {"status": "degraded", "model_loaded": True}, "degraded"),
    (503, {"detail": {"status": "unhealthy", "model_loaded": False}}, "unhealthy"),
    (200, {"model_loaded": False}, "unhealthy"),
    (200, "Unexpected HTML", "unknown"),
    (401, {"detail": "Unauthorized"}, "unknown"),
    (429, {}, "degraded"),
])
def test_endpoint_health_status(code, payload, expected):
    assert endpoint_health_status(code, payload) == expected
