"""Additional real API checks. Use only the dedicated live_acceptance QA account."""
import argparse
import json
import secrets
import time

import httpx

import live_acceptance as qa


def dashboard():
    catalogue = qa.request("GET", "/copilot/sections")
    project = qa.STATE["resources"]["project"]["id"]
    def experiment_projects():
        result = qa.request("GET", "/experiments/", params={"project": qa.STATE["prefix"]})
        qa.ensure(bool(result["experiments"]), "No real QA experiments available")
        qa.ensure(all(item.get("project_id") == project for item in result["experiments"]), "Canonical project association is missing or incorrect")
        return {"experiments": len(result["experiments"])}
    qa.check("experiments.canonical_project_association", experiment_projects)
    for section in catalogue["sections"]:
        def read(section=section):
            result = qa.request("GET", f"/copilot/sections/{section}", params={"project_id": project})
            qa.ensure(result["section"] == section and result["project_id"] == project, "Scope changed")
            qa.ensure(len(result["sources"]) <= 8, "Unbounded read")
            qa.ensure(isinstance(result["has_more"], bool), "Pagination unavailable")
            return {"records": len(result["sources"]), "has_more": result["has_more"]}
        qa.check("copilot.read_" + section, read)
    for path in ("/settings/connections", "/settings/ai", "/settings/account", "/settings/api-access",
                 "/settings/notifications/inbox", "/settings/notifications/deliveries", "/auth/security", "/auth/security/activity"):
        qa.check("settings.read_" + path.rsplit("/", 1)[-1], lambda path=path: {"type": type(qa.request("GET", path)).__name__})

    def profile_roundtrip():
        original = qa.request("GET", "/settings/account")["profile"]["jobTitle"]
        try:
            qa.request("PATCH", "/settings/account/profile", json={"jobTitle": "QA review only"})
            qa.ensure(qa.request("GET", "/settings/account")["profile"]["jobTitle"] == "QA review only", "Save did not persist")
        finally:
            qa.request("PATCH", "/settings/account/profile", json={"jobTitle": original})
        qa.ensure(qa.request("GET", "/settings/account")["profile"]["jobTitle"] == original, "Restore failed")
        return {"saved_and_restored": True}
    qa.check("settings.profile_save_reload_restore", profile_roundtrip)
    for section, payload in (("preferences", {"timezone": "Invalid/QA"}), ("profile", {"role": "ADMIN"}),
                             ("notifications", {"invented_setting": True})):
        qa.check("settings.reject_invalid_" + section, lambda section=section, payload=payload: qa.request("PATCH", "/settings/account/" + section, expected=422, json=payload))
    qa.check("copilot.reject_without_consent", lambda: qa.request("POST", "/copilot/analyze", expected=422,
        json={"snapshot_token": "invalid", "question": "hello", "consent": False}))


def dvc():
    dataset = qa.STATE["resources"]["datasets"]["reference"]
    version = dataset["version"]
    path = f"/datasets/{dataset['id']}/versions/{version['id']}/dvc"
    qa.check("dvc.tools_available", lambda: qa.ensure(all(qa.request("GET", path)[key] for key in ("git_installed", "dvc_installed")), "Missing DVC/Git"))
    def push():
        result = qa.request("POST", path)
        qa.ensure(result["sha256"] == version["hash_sha256"], "Snapshot is for different content")
        qa.ensure(bool(result["git_commit"]) and bool(result["dvc_hash"]), "Missing real Git/DVC hashes")
        return {"engine": result["engine"], "dvc_version": result["dvc_version"]}
    qa.check("dvc.real_push", push)
    def restore():
        result = qa.request("POST", path + "/verify")
        qa.ensure(result.get("restored_sha256") == version["hash_sha256"], "Restored bytes differ")
        qa.ensure(bool(result["restore_verified_at"]), "Restore not verified")
        return {"checksum_verified": True}
    qa.check("dvc.real_restore_checksum", restore)


def isolation():
    """A second real USER must not access the first account's resources."""
    path = qa.WORK / "isolation-account.json"
    account = json.loads(path.read_text()) if path.exists() else {
        "username": qa.STATE["prefix"] + "-b", "email": qa.STATE["prefix"] + "-b@example.test",
        "password": secrets.token_urlsafe(30), "full_name": "QA isolation account B"}
    with httpx.Client(base_url=qa.BASE, timeout=45) as other:
        if not path.exists():
            response = other.post("/auth/register", json=account)
            response.raise_for_status()
            path.write_text(json.dumps(account)); path.chmod(0o600)
        auth = other.post("/auth/login", json={key: account[key] for key in ("username", "password")})
        auth.raise_for_status()
        other.headers["Authorization"] = "Bearer " + auth.json()["access_token"]
        resource = qa.STATE["resources"]
        attacks = {
            "project": "/projects/" + resource["project"]["id"],
            "dataset": "/datasets/" + resource["datasets"]["reference"]["id"],
            "model": "/models/" + resource["model_name"] + "/versions/1",
            "deployment": "/deployments/" + resource["demo_deployment"]["id"],
            "prediction_ids": "/monitoring/online/" + resource["demo_deployment"]["id"] + "/predictions",
            "experiment_runs": "/experiments/" + str(resource["experiment_id"]) + "/runs",
            "copilot_project": "/copilot/sections/models?project_id=" + resource["project"]["id"],
            "alert": "/alerts/" + resource["alert_id"],
        }
        for name, endpoint in attacks.items():
            qa.check("isolation.real_b_denied_a_" + name, lambda endpoint=endpoint:
                     qa.ensure(other.get(endpoint).status_code in (403, 404), "Foreign resource was accessible"))
        def empty():
            result = other.get("/copilot/sections/overview"); result.raise_for_status()
            facts = result.json()["sources"][0]["facts"]
            qa.ensure(all(facts[key] == 0 for key in ("projects", "datasets", "models", "deployments", "open_alerts")), "Foreign counts leaked")
            return {"counts": 0}
        qa.check("isolation.real_b_inventory_excludes_a", empty)


def rollout():
    resource = qa.STATE["resources"]
    stable = resource["demo_deployment"]
    candidate = qa.request("POST", "/deployments/", expected=201,
        json={"model_name": resource["model_name"], "model_version": 2, "project_id": resource["project"]["id"]})
    resource["rollout_candidate"] = candidate
    qa.save()
    path = f"/deployments/{stable['id']}/rollout"
    sample = {"inputs": [[5.1, 3.5, 1.4, 0.2]]}
    try:
        def configure():
            qa.ensure(candidate["status"] == "RUNNING", "Canary did not start")
            result = qa.request("PUT", path, json={"mode": "canary", "canary_id": candidate["id"], "canary_percent": 100})
            qa.ensure(result["canary_id"] == candidate["id"], "Canary configuration was not applied")
            return {"canary_percent": 100}
        qa.check("rollout.real_canary_configuration", configure)
        def predict(expected_id, role):
            response = qa.client.post(path + "/predict", json=sample)
            response.raise_for_status()
            qa.ensure(response.headers.get("X-MLite-Deployment-Id") == expected_id, "Wrong traffic target")
            qa.ensure(response.headers.get("X-MLite-Traffic-Role") == role, "Wrong traffic role")
            qa.ensure(response.json()["predictions"] == [0], "Wrong model output")
            return {"role": role, "predictions": [0]}
        qa.check("rollout.real_canary_prediction", lambda: predict(candidate["id"], "canary"))
        qa.request("POST", f"/deployments/{candidate['id']}/stop")
        qa.check("rollout.stopped_canary_falls_back_to_stable", lambda: predict(stable["id"], "stable"))
    finally:
        qa.request("PUT", path, json={"mode": "stable"})
        current = qa.request("GET", f"/deployments/{candidate['id']}")
        if current["status"] == "RUNNING":
            qa.request("POST", f"/deployments/{candidate['id']}/stop")


def online():
    import pandas as pd
    deployment = qa.STATE["resources"]["demo_deployment"]
    identifier = deployment["id"]
    dataset = qa.STATE["resources"]["datasets"]["reference"]
    frame = pd.read_csv(qa.WORK / "iris-reference.csv")
    config = {"enabled": True, "reference_version_id": dataset["version"]["id"], "task_type": "classification",
              "feature_columns": list(frame.columns[:-1]), "input_columns": list(frame.columns[:-1]),
              "window_seconds": 60, "min_samples": 50, "max_samples": 500, "min_labels": 20,
              "drift_threshold": .2, "degradation_pct": 10}
    path = "/monitoring/online/" + identifier
    qa.check("online.configure_pinned_reference", lambda: qa.request("PUT", path, json=config))
    def predictions_and_labels():
        result = qa.request("POST", f"/deployments/{identifier}/predict", json={"inputs": frame.iloc[:, :-1].values.tolist()})
        ids = result["prediction_ids"]
        qa.ensure(len(ids) == len(frame), "Missing captured IDs")
        labels = [{"prediction_id": key, "ground_truth": int(truth)} for key, truth in zip(ids, frame.iloc[:, -1])]
        saved = qa.request("POST", path + "/labels", json={"labels": labels})
        qa.ensure(saved["matched_labels"] == len(frame), "Some labels did not match actual observations")
        return {"captured": len(ids), "matched_labels": saved["matched_labels"]}
    qa.check("online.real_capture_and_labels", predictions_and_labels)
    def window():
        deadline = time.monotonic() + 110
        while time.monotonic() < deadline:
            result = qa.request("GET", path)
            evaluated = [item for item in result["windows"] if item["state"] == "evaluated" and item["row_count"] >= 50]
            if evaluated:
                item = evaluated[0]
                qa.ensure(item["drift"] is not None and item["quality"] is not None, "Window missing evaluations")
                qa.ensure(item["quality"]["sample_count"] >= 20, "Insufficient labels")
                return {"captured": item["row_count"], "labels": item["label_count"],
                        "drift_share": item["drift"]["drift_share"], "quality": item["quality"]["metrics"]}
            time.sleep(5)
        raise AssertionError("No evaluated window within 110 seconds")
    try:
        qa.check("online.real_closed_window_drift_and_quality", window)
    finally:
        qa.request("PUT", path, json={**config, "enabled": False})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["dashboard", "dvc", "online", "isolation", "rollout"])
    args = parser.parse_args()
    qa.login()
    globals()[args.phase]()
    print(json.dumps({name: sum(item["status"] == name for item in qa.STATE["checks"].values()) for name in ("PASS", "FAIL", "BLOCKED")}))
    raise SystemExit(any(item["status"] == "FAIL" for item in qa.STATE["checks"].values()))
