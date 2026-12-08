"""Log a non-destructive model that asserts execution isolation when loaded.

This script only writes artifact files; it never imports the probe in the API.
The probe runs later in the validation/serving containers.
"""

import json
import os
import sys
import tempfile
from pathlib import Path

import mlflow
import yaml

payload = json.load(sys.stdin)
os.environ["MLFLOW_S3_ENDPOINT_URL"] = os.environ.get("MINIO_ENDPOINT", "http://mlite-storage:9000")
mlflow.set_tracking_uri(os.environ.get("MLFLOW_TRACKING_URI", "http://mlflow:5000"))
tracking = mlflow.MlflowClient()
experiment = tracking.get_experiment_by_name(payload["prefix"])
if experiment is None:
    raise RuntimeError("Create the owned Iris experiment before logging the probe.")

source = """
import json
import os
import socket
from pathlib import Path

TARGETS = TARGETS_VALUE
MARKER = MARKER_VALUE

def _load_pyfunc(path, model_config=None):
    forbidden = ("SECRET_KEY", "JWT_SECRET_KEY", "DATABASE_URL", "AWS_ACCESS_KEY_ID",
                 "AWS_SECRET_ACCESS_KEY", "MINIO_ROOT_PASSWORD", "MLFLOW_TRACKING_URI",
                 "MLITE_SETUP_TOKEN", "MLITE_CONTACT_SMTP_PASSWORD")
    assert not any(os.getenv(name) for name in forbidden), "control-plane credential exposed"
    assert not Path("/var/run/docker.sock").exists(), "Docker socket exposed"
    assert not Path("/app/.env").exists(), "API environment file exposed"
    status = Path("/proc/self/status").read_text()
    assert "NoNewPrivs:\\t1" in status, "privilege escalation not disabled"
    caps = next(line.split()[1] for line in status.splitlines() if line.startswith("CapEff:"))
    assert int(caps, 16) == 0, "Linux capabilities are available"
    blocked = []
    for host, port in TARGETS:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                raise AssertionError("private service or Internet reachable")
        except OSError:
            blocked.append(port)
    assert os.getuid() == 1000, "model is not running as the restricted user"
    Path(MARKER).write_text("container-only probe")
    Path("/tmp/security-probe.json").write_text(json.dumps({
        "no_api_secrets": True, "no_docker_socket": True, "no_api_env_file": True,
        "no_linux_capabilities": True, "no_privilege_escalation": True,
        "uid": os.getuid(), "blocked_target_ports": blocked,
    }))
    return Predictor()

class Predictor:
    def predict(self, frame):
        return frame["x"].to_numpy() * 2
""".replace("TARGETS_VALUE", repr(payload["targets"])).replace(
    "MARKER_VALUE", repr(payload["marker"])
)

manifest = {
    "flavors": {
        "python_function": {"loader_module": "security_probe", "code": "code", "data": "data"}
    },
    "signature": {
        "inputs": json.dumps([{"type": "double", "name": "x", "required": True}]),
        "outputs": json.dumps([{"type": "double", "required": True}]),
    },
    "saved_input_example_info": {
        "artifact_path": "input_example.json",
        "type": "dataframe",
        "pandas_orient": "split",
    },
}
with tempfile.TemporaryDirectory() as workspace:
    root = Path(workspace)
    (root / "code").mkdir()
    (root / "data").mkdir()
    (root / "code/security_probe.py").write_text(source)
    (root / "data/placeholder").write_text("No sensitive data")
    (root / "MLmodel").write_text(yaml.safe_dump(manifest))
    (root / "input_example.json").write_text('{"columns":["x"],"data":[[2.0]]}')
    (root / "model_card.json").write_text(
        json.dumps(
            {
                "intended_use": "Non-destructive local security acceptance probe.",
                "training_data": "Synthetic input x=2; no personal or production data.",
                "evaluation": "Checks container isolation and returns twice the input.",
                "limitations": "Checks selected boundaries; not a complete penetration test.",
            }
        )
    )
    with mlflow.start_run(
        experiment_id=experiment.experiment_id, run_name="model-isolation-probe"
    ) as run:
        mlflow.log_metric("probe_expected_output", 4.0)
        mlflow.log_artifacts(str(root), artifact_path="model")
        run_id = run.info.run_id
print("QA_RESULT=" + json.dumps({"run_id": run_id}))
