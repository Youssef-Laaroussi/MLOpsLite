"""Real API + MLflow + S3 + Docker acceptance; never prints credentials.

Creates a labelled demo project under the operator account. Leaves the Iris demo
running, stops the synthetic security probe, and writes a private JSON report.
"""

import argparse
import json
import secrets
import subprocess
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

import httpx

import docker

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--credentials-file", type=Path, default=ROOT / "secrets/admin.local.json")
    parser.add_argument("--api", default="http://localhost:8000")
    parser.add_argument("--create-test-account", action="store_true")
    args = parser.parse_args()
    prefix = "security-iris-" + uuid.uuid4().hex[:10]
    work = ROOT / "secrets/qa" / prefix
    work.mkdir(parents=True, mode=0o700)
    report = {
        "started_at": datetime.now(UTC).isoformat(),
        "project_slug": prefix,
        "checks": {},
        "resources": {},
    }
    path = work / "report.json"
    engine = docker.from_env()
    probe_deployment = None

    def save():
        path.write_text(json.dumps(report, indent=2))
        path.chmod(0o600)

    def passed(name, detail=True):
        report["checks"][name] = {"status": "PASS", "detail": detail}
        save()
        print("PASS", name, flush=True)

    with httpx.Client(base_url=args.api.rstrip("/") + "/api/v1", timeout=180) as api:

        def request(method, endpoint, expected=200, **kwargs):
            response = api.request(method, endpoint, **kwargs)
            if response.status_code != expected:
                raise AssertionError(
                    f"{method} {endpoint}: expected {expected}, got {response.status_code}"
                )
            return response.json() if response.content else None

        def train(script, payload):
            result = subprocess.run(
                [
                    "docker",
                    "compose",
                    "exec",
                    "-T",
                    "mlite-api",
                    "python",
                    "-c",
                    (ROOT / script).read_text(),
                ],
                input=json.dumps(payload),
                text=True,
                capture_output=True,
                timeout=180,
                cwd=ROOT,
            )
            if result.returncode:
                log = work / (Path(script).stem + "-error.log")
                log.write_text(result.stdout + "\n" + result.stderr)
                log.chmod(0o600)
                raise RuntimeError(f"Training helper {script} failed (output withheld)")
            line = next(
                line for line in result.stdout.splitlines() if line.startswith("QA_RESULT=")
            )
            return json.loads(line.removeprefix("QA_RESULT="))

        def register_and_validate(name, run):
            model = request(
                "POST",
                "/models/register",
                201,
                json={
                    "name": name,
                    "run_id": run["run_id"],
                    "project_slug": prefix,
                },
            )
            validation = request("POST", f"/models/{name}/versions/{model['version']}/validation")
            assert validation["ready"] is True, validation["checks"]
            passed(name + ".isolated_validation", validation["checks"])
            promotion = request(
                "POST",
                f"/models/{name}/versions/{model['version']}/promote",
                json={"stage": "PRODUCTION"},
            )
            assert promotion["promoted"] is True
            return model

        def deploy(name, model):
            deployment = request(
                "POST",
                "/deployments/",
                201,
                json={"model_name": name, "model_version": model["version"]},
            )
            report["resources"].setdefault("deployments", []).append(
                {"id": deployment["id"], "model_name": name}
            )
            save()
            assert deployment["status"] == "RUNNING", "Model container did not become ready"
            return deployment

        def inspect_model(deployment):
            container = engine.containers.get(deployment["container_id"])
            config = container.attrs
            env = dict(item.split("=", 1) for item in config["Config"]["Env"])
            forbidden = {
                "SECRET_KEY",
                "DATABASE_URL",
                "AWS_ACCESS_KEY_ID",
                "AWS_SECRET_ACCESS_KEY",
                "MINIO_ROOT_PASSWORD",
                "MLFLOW_TRACKING_URI",
            }
            assert not forbidden.intersection(env)
            assert not config["Mounts"]
            assert config["HostConfig"]["CapDrop"] == ["ALL"]
            assert config["HostConfig"]["PidsLimit"] == 128
            assert config["HostConfig"]["Memory"] == 1024**3
            assert "no-new-privileges:true" in config["HostConfig"]["SecurityOpt"]
            assert set(config["NetworkSettings"]["Networks"]) == {"mlite-serving-network"}
            assert engine.networks.get("mlite-serving-network").attrs["Internal"] is True
            passed(deployment["model_name"] + ".container_protections")
            return container

        try:
            for _ in range(90):
                try:
                    if api.get(args.api.rstrip("/") + "/health").is_success:
                        break
                except httpx.RequestError:
                    pass
                time.sleep(1)
            else:
                raise RuntimeError("API did not become healthy")
            if args.create_test_account:
                credentials = {
                    "username": prefix,
                    "password": secrets.token_urlsafe(32),
                    "email": prefix + "@example.test",
                    "full_name": "Model Security Acceptance",
                }
                account_file = work / "account.json"
                account_file.write_text(json.dumps(credentials))
                account_file.chmod(0o600)
                auth = request("POST", "/auth/register", 201, json=credentials)
                report["resources"]["test_account_file"] = str(account_file)
                passed("api.standard_user_registration")
                auth = request(
                    "POST",
                    "/auth/login",
                    json={key: credentials[key] for key in ("username", "password")},
                )
            else:
                credentials = json.loads(args.credentials_file.read_text())
                auth = request(
                    "POST",
                    "/auth/login",
                    json={key: credentials[key] for key in ("username", "password")},
                )
            api.headers["Authorization"] = "Bearer " + auth["access_token"]
            passed("api.login")
            unavailable = subprocess.run(
                [
                    "docker",
                    "compose",
                    "exec",
                    "-T",
                    "mlite-api",
                    "python",
                    "-c",
                    "import os; from pathlib import Path; "
                    'assert not any(Path(p).exists() for p in ("/app/.env", "/app/secrets", "/app/.aws", "/app/.codex", "/app/.agents", "/app/examples/iris/.venv")); '
                    'os.environ["DOCKER_HOST"]="unix:///tmp/mlite-unavailable-for-test.sock"; '
                    "from packages.registry.validation import _execute; "
                    'r=_execute({"uri":"runs:/not-executed/model"}); '
                    'assert r["status"]=="failed" and r["ready"] is False; '
                    'assert not any(r["checks"].values()); print("FAIL_CLOSED_OK")',
                ],
                capture_output=True,
                text=True,
                timeout=30,
                cwd=ROOT,
            )
            assert unavailable.returncode == 0 and "FAIL_CLOSED_OK" in unavailable.stdout
            passed("api.image_excludes_private_local_files")
            passed("validation.no_local_fallback_when_docker_unavailable")
            project = request(
                "POST",
                "/projects/",
                201,
                json={
                    "name": "Iris — validation sécurité",
                    "slug": prefix,
                    "description": "Real Iris ML training and model isolation acceptance. Public benchmark data only.",
                },
            )
            report["resources"]["project_id"] = project["id"]
            assert request("GET", "/projects/" + project["id"])["slug"] == prefix
            passed("project.create_and_read")
            from sklearn.datasets import load_iris

            frame = load_iris(as_frame=True).frame
            frame.columns = [
                "sepal_length",
                "sepal_width",
                "petal_length",
                "petal_width",
                "species",
            ]
            csv_path = work / "iris.csv"
            frame.to_csv(csv_path, index=False)
            dataset = request(
                "POST",
                "/datasets/",
                201,
                json={"name": prefix + "-iris", "project_id": project["id"], "format": "CSV"},
            )
            with csv_path.open("rb") as file:
                version = request(
                    "POST",
                    f"/datasets/{dataset['id']}/upload",
                    201,
                    files={"file": ("iris.csv", file, "text/csv")},
                )
            assert version["row_count"] == 150
            report["resources"]["dataset_id"] = dataset["id"]
            passed("dataset.upload_150_rows")
            iris = train(
                "scripts/qa/train_iris.py",
                {"prefix": prefix, "csv": csv_path.read_text(), "version": 1},
            )
            assert iris["metrics"]["accuracy"] >= 0.9
            passed("iris.real_training", iris["metrics"])
            iris_model = register_and_validate(prefix, iris)
            refused = api.post(
                "/models/register",
                json={
                    "name": prefix + "-unsafe",
                    "artifact_path": "/etc/passwd",
                    "project_slug": prefix,
                },
            )
            assert refused.status_code == 422
            passed("model.raw_host_path_rejected")
            live = deploy(prefix, iris_model)
            container = inspect_model(live)
            prediction = request(
                "POST",
                f"/deployments/{live['id']}/predict",
                json={"inputs": [[5.1, 3.5, 1.4, 0.2]]},
            )
            assert prediction["predictions"] == [0]
            report["resources"]["iris_deployment_id"] = live["id"]
            passed("iris.api_prediction", {"prediction": 0, "expected": 0})
            container.restart(timeout=5)
            for _ in range(30):
                restarted = api.post(
                    f"/deployments/{live['id']}/predict",
                    json={"inputs": [[5.1, 3.5, 1.4, 0.2]]},
                )
                if restarted.status_code == 200:
                    assert restarted.json()["predictions"] == [0]
                    break
                time.sleep(1)
            else:
                raise AssertionError("Snapshot model did not recover after restart")
            passed("iris.restart_without_storage_credentials")
            invalid = api.post(f"/deployments/{live['id']}/predict", json={"inputs": [[1.0]]})
            assert invalid.status_code in (400, 422)
            passed("iris.invalid_input_rejected")
            with httpx.Client(timeout=3) as anonymous:
                denied = anonymous.post(
                    args.api + f"/api/v1/deployments/{live['id']}/predict",
                    json={"inputs": [[5.1, 3.5, 1.4, 0.2]]},
                )
            assert denied.status_code == 401
            passed("iris.anonymous_prediction_rejected")
            direct = container.exec_run(
                [
                    "python",
                    "-c",
                    'import urllib.request,urllib.error;\ntry: urllib.request.urlopen("http://127.0.0.1:8000/metadata")\nexcept urllib.error.HTTPError as e: print(e.code)',
                ]
            )
            assert direct.exit_code == 0 and direct.output.strip() == b"401"
            passed("iris.direct_access_without_token_rejected")
            drift = request(
                "POST",
                "/monitoring/drift/check",
                201,
                json={
                    "model_name": prefix,
                    "reference_dataset_id": dataset["id"],
                    "current_dataset_id": dataset["id"],
                },
            )
            assert drift["drift_share"] == 0
            passed("iris.drift_same_dataset", {"drift_share": 0})
            targets = []
            for service, port in (("mlite-db", 5432), ("mlite-storage", 9000), ("mlflow", 5000)):
                info = engine.containers.get(service).attrs["NetworkSettings"]["Networks"][
                    "mlite-network"
                ]
                targets.append([info["IPAddress"], port])
            targets.append(["1.1.1.1", 443])
            marker = "/tmp/mlite-live-security-" + uuid.uuid4().hex
            probe = train(
                "scripts/qa/train_security_probe.py",
                {"prefix": prefix, "targets": targets, "marker": marker},
            )
            probe_name = prefix + "-probe"
            probe_model = register_and_validate(probe_name, probe)
            assert not Path(marker).exists()
            api_marker = subprocess.run(
                [
                    "docker",
                    "compose",
                    "exec",
                    "-T",
                    "mlite-api",
                    "python",
                    "-c",
                    f"from pathlib import Path; assert not Path({marker!r}).exists()",
                ],
                capture_output=True,
                text=True,
                timeout=20,
                cwd=ROOT,
            )
            assert api_marker.returncode == 0
            passed("probe.validation_did_not_execute_in_api_or_host")
            probe_deployment = deploy(probe_name, probe_model)
            probe_container = inspect_model(probe_deployment)
            proof = probe_container.exec_run(["cat", "/tmp/security-probe.json"])
            assert proof.exit_code == 0
            proof = json.loads(proof.output)
            assert sorted(proof["blocked_target_ports"]) == [443, 5000, 5432, 9000]
            assert not Path(marker).exists()
            passed("probe.real_secrets_socket_privileges_and_network_checks", proof)
            doubled = request(
                "POST",
                f"/deployments/{probe_deployment['id']}/predict",
                json={"dataframe_split": {"columns": ["x"], "data": [[3.0]]}},
            )
            assert doubled["predictions"] == [6.0]
            passed("probe.api_prediction", {"input": 3, "prediction": 6})
            report["status"] = "PASS"
        except Exception as exc:
            report["status"] = "FAIL"
            report["error"] = {"type": type(exc).__name__, "detail": str(exc)[:300]}
            raise
        finally:
            if probe_deployment:
                stopped = request("POST", f"/deployments/{probe_deployment['id']}/stop")
                assert stopped["status"] == "STOPPED"
                passed("probe.stopped_and_removed")
            report["finished_at"] = datetime.now(UTC).isoformat()
            save()
            engine.close()
            print("Report:", path, flush=True)


if __name__ == "__main__":
    main()
