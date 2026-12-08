"""Security boundaries for executing model-supplied Python code."""

import io
import json
import tarfile
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
import yaml

from packages.deployment import artifact_bundle as bundles
from packages.deployment.docker_manager import DockerManager, serving_environment
from packages.registry.validation import CHECKS, _execute


@pytest.fixture
def storage(monkeypatch):
    client = MagicMock()
    objects = {"run/model/MLmodel": b"flavors: {}", "run/model/weights": b"model-data"}

    def pages(**kwargs):
        return [
            {
                "Contents": [
                    {"Key": key, "Size": len(data)}
                    for key, data in objects.items()
                    if key.startswith(kwargs["Prefix"])
                ]
            }
        ]

    client.get_paginator.return_value.paginate.side_effect = pages
    client.get_object.side_effect = lambda **kw: {
        "Body": io.BytesIO(objects[kw["Key"]]),
        "ContentLength": len(objects[kw["Key"]]),
    }
    monkeypatch.setattr("boto3.client", lambda *a, **kw: client)
    monkeypatch.setenv("MINIO_MLFLOW_BUCKET", "mlflow-artifacts")
    return client, objects


def test_snapshot_contains_only_model_data_and_safe_job(storage):
    with bundles.artifact_bundle(
        "s3://mlflow-artifacts/run/model", {"metrics": {"accuracy": 1}}
    ) as stream:
        with tarfile.open(fileobj=stream) as archive:
            assert archive.extractfile("bundle/model/weights").read() == b"model-data"
            job = json.load(archive.extractfile("bundle/job.json"))
            assert job == {"uri": bundles.MODEL_PATH, "metrics": {"accuracy": 1}}
            assert all(member.isfile() or member.isdir() for member in archive)


@pytest.mark.parametrize(
    "uri",
    [
        "/etc/passwd",
        "file:///etc",
        "https://external/model",
        "s3://another-bucket/model",
        "s3://mlflow-artifacts/../private",
    ],
)
def test_snapshot_rejects_unmanaged_sources(uri, storage):
    with pytest.raises(ValueError):
        with bundles.artifact_bundle(uri):
            pytest.fail("Unsafe source accepted")
    storage[0].get_object.assert_not_called()


def test_snapshot_rejects_path_traversal(storage):
    storage[1]["run/model/../../job.json"] = b"bad"
    with pytest.raises(ValueError, match="Unsafe"):
        with bundles.artifact_bundle("s3://mlflow-artifacts/run/model"):
            pytest.fail("Traversal accepted")


def test_snapshot_size_limit_before_download(storage, monkeypatch):
    monkeypatch.setattr(bundles, "MAX_BYTES", 1)
    with pytest.raises(ValueError, match="limit"):
        with bundles.artifact_bundle("s3://mlflow-artifacts/run/model"):
            pytest.fail("Oversized model accepted")
    storage[0].get_object.assert_not_called()


@pytest.fixture
def manager(monkeypatch):
    client = MagicMock()
    client.images.get.return_value.labels = {
        "org.mlite.serving-auth": "1",
        "org.mlite.artifact-snapshot": "1",
    }
    client.networks.list.return_value = [
        SimpleNamespace(name="mlite-serving-network", attrs={"Internal": True})
    ]
    client.containers.get.side_effect = RuntimeError("No previous container")

    @contextmanager
    def bundle(*args):
        yield io.BytesIO(b"snapshot")

    monkeypatch.setattr("packages.deployment.docker_manager.artifact_bundle", bundle)
    return DockerManager(client), client


def test_serving_never_receives_control_plane_credentials(manager, monkeypatch):
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "private-storage-secret")
    version = SimpleNamespace(mlflow_model_uri="runs:/run/model", artifact_path=None)
    env = serving_environment(version, "inference-token")
    assert set(env) == {"MODEL_ARTIFACT_PATH", "MLITE_SERVING_TOKEN"}
    # Even a caller-supplied secret is stripped at the container boundary.
    env["SECRET_KEY"] = "api-secret"
    mgr, client = manager
    mgr.run_inference_container("example", 1, 8100, environment=env)
    options = client.containers.create.call_args.kwargs
    assert options["environment"] == {
        "HOME": "/tmp",
        "AWS_EC2_METADATA_DISABLED": "true",
        "MODEL_NAME": "example",
        "MODEL_VERSION": "1",
        "PORT": "8000",
        "MODEL_ARTIFACT_PATH": bundles.MODEL_PATH,
        "MLITE_SERVING_TOKEN": "inference-token",
    }
    assert options["network"] == "mlite-serving-network"
    assert options["cap_drop"] == ["ALL"]
    assert options["security_opt"] == ["no-new-privileges:true"]
    assert options["pids_limit"] == 128
    assert options["user"] == "1000:1000"
    assert "volumes" not in options
    assert options["use_config_proxy"] is False
    client.containers.create.return_value.put_archive.assert_called_once()
    client.containers.create.return_value.start.assert_called_once()


def test_serving_refuses_shared_management_network(manager):
    mgr, client = manager
    client.networks.list.return_value = [SimpleNamespace(name="mlite-network")]
    with pytest.raises(RuntimeError, match="isolated mlite-serving-network"):
        mgr.run_inference_container("example", 1, 8100)
    client.containers.create.assert_not_called()


def test_validation_offline_and_cleanup_after_timeout(manager):
    mgr, client = manager
    container = client.containers.create.return_value
    container.wait.side_effect = TimeoutError("worker timeout")
    with pytest.raises(TimeoutError):
        mgr.validate_model({"uri": "runs:/run/model"})
    options = client.containers.create.call_args.kwargs
    assert options["network_mode"] == "none"
    assert set(options["environment"]) == {"HOME", "AWS_EC2_METADATA_DISABLED"}
    assert "volumes" not in options
    assert options["mem_limit"] == "1g"
    container.remove.assert_called_once_with(force=True, v=True)


def test_validation_report_is_bounded_and_recomputed(manager):
    mgr, client = manager
    container = client.containers.create.return_value
    container.wait.return_value = {"StatusCode": 0}
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as archive:
        report = json.dumps({"checks": dict.fromkeys(CHECKS, False), "ready": True}).encode()
        entry = tarfile.TarInfo("report.json")
        entry.size = len(report)
        archive.addfile(entry, io.BytesIO(report))
    container.get_archive.return_value = ([data.getvalue()], {"size": len(report)})
    assert mgr.validate_model({"uri": "runs:/run/model"})["ready"] is False
    container.remove.assert_called_once_with(force=True, v=True)


def test_validation_never_falls_back_to_api_execution(monkeypatch):
    monkeypatch.setattr(
        DockerManager, "validate_model", MagicMock(side_effect=RuntimeError("Docker unavailable"))
    )
    report = _execute({"uri": "runs:/run/model"})
    assert report["status"] == "failed"
    assert report["ready"] is False
    assert not any(report["checks"].values())


def test_compose_models_do_not_share_storage_network():
    from pathlib import Path

    compose = yaml.safe_load(Path("docker-compose.yml").read_text())
    assert compose["networks"]["mlite-serving-network"]["internal"] is True
    assert "mlite-serving-network" in compose["services"]["mlite-api"]["networks"]
    for name in ("mlite-db", "mlite-storage", "mlflow"):
        assert "mlite-serving-network" not in compose["services"][name]["networks"]
