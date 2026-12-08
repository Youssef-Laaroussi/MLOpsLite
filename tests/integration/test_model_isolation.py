"""Opt-in real Docker checks. No production models or storage are used.

Run with MLITE_TEST_DOCKER=1 pytest tests/integration/test_model_isolation.py.
"""

import io
import json
import os
import tarfile
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

import pytest
import yaml

from packages.deployment.docker_manager import DockerManager

pytestmark = pytest.mark.skipif(os.getenv("MLITE_TEST_DOCKER") != "1", reason="Opt-in Docker test")


@pytest.fixture
def sandbox(monkeypatch, tmp_path):
    import docker

    client = docker.from_env()
    client.ping()
    marker = f"/tmp/mlite-model-probe-{uuid.uuid4().hex}"
    manifest = {
        "flavors": {
            "python_function": {"loader_module": "isolation_probe", "code": "code", "data": "data"}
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
    # Model-supplied code executes inside the container. Assertions make a
    # credential leak or a mounted host socket fail real model loading.
    probe = f"""
import os
from pathlib import Path
import pandas as pd

def _load_pyfunc(path, model_config=None):
    for key in ("SECRET_KEY", "DATABASE_URL", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "MINIO_ROOT_PASSWORD", "MLFLOW_TRACKING_URI"):
        assert not os.getenv(key), key
    assert not Path("/var/run/docker.sock").exists()
    assert not Path("/app/.env").exists()
    Path({marker!r}).write_text("executed in container only")
    return Predictor()

class Predictor:
    def predict(self, frame):
        return frame["x"].to_numpy() * 2
"""
    cards = "\n".join(
        f"## {title}\nThis section documents the isolation test model in detail.\n"
        for title in ("Intended use", "Training data", "Evaluation", "Limitations")
    )
    files = {
        "bundle/model/MLmodel": yaml.safe_dump(manifest).encode(),
        "bundle/model/code/isolation_probe.py": probe.encode(),
        "bundle/model/data/placeholder": b"test",
        "bundle/model/input_example.json": b'{"columns":["x"],"data":[[2.0]]}',
        "bundle/model/README.md": cards.encode(),
        "bundle/job.json": b'{"uri":"/app/bundle/model","metrics":{"accuracy":1}}',
    }

    @contextmanager
    def bundle(*args):
        output = io.BytesIO()
        with tarfile.open(fileobj=output, mode="w") as archive:
            for name, data in files.items():
                info = tarfile.TarInfo(name)
                info.size = len(data)
                info.mode = 0o444
                archive.addfile(info, io.BytesIO(data))
        output.seek(0)
        yield output

    monkeypatch.setattr("packages.deployment.docker_manager.artifact_bundle", bundle)
    for key in (
        "SECRET_KEY",
        "DATABASE_URL",
        "AWS_ACCESS_KEY_ID",
        "AWS_SECRET_ACCESS_KEY",
        "MINIO_ROOT_PASSWORD",
    ):
        monkeypatch.setenv(key, "must-stay-in-the-api")
    try:
        yield DockerManager(client), client, marker
    finally:
        client.close()
    assert not Path(marker).exists(), "Model code escaped into the host process"


def test_real_validation_runs_without_network_or_secrets(sandbox):
    manager, _, _ = sandbox
    report = manager.validate_model({"uri": "runs:/probe/model", "metrics": {"accuracy": 1}})
    assert report["ready"] is True, report
    assert report["passed"] == 4


def test_real_snapshot_serves_predictions_without_storage_credentials(sandbox):
    manager, client, _ = sandbox
    network = None
    container = None
    try:
        if not client.networks.list(names=["mlite-serving-network"]):
            network = client.networks.create("mlite-serving-network", internal=True)
        result = manager.run_inference_container(
            "isolation-probe-" + uuid.uuid4().hex[:8],
            1,
            18991,
            environment={
                "MODEL_ARTIFACT_PATH": "runs:/probe/model",
                "MLITE_SERVING_TOKEN": "probe-token",
                "AWS_SECRET_ACCESS_KEY": "must-not-arrive",
            },
        )
        container = client.containers.get(result["container_id"])
        container.reload()
        config = container.attrs
        assert config["HostConfig"]["CapDrop"] == ["ALL"]
        assert set(config["NetworkSettings"]["Networks"]) == {"mlite-serving-network"}
        request = """import json, urllib.request
r = urllib.request.Request("http://127.0.0.1:8000/predict", data=b'{"dataframe_split":{"columns":["x"],"data":[[3.0]]}}', headers={"Content-Type":"application/json","X-MLite-Serving-Token":"probe-token"})
print(urllib.request.urlopen(r,timeout=2).read().decode())
"""
        for _ in range(30):
            response = container.exec_run(["python", "-c", request])
            if response.exit_code == 0:
                break
            time.sleep(1)
        else:
            pytest.fail("Snapshot prediction did not become ready")
        assert json.loads(response.output)["predictions"] == [6.0]
    finally:
        if container is not None:
            container.remove(force=True, v=True)
        if network is not None:
            network.remove()
