"""Copy managed model artifacts as data; never load model code in the API.

Only the control plane talks to storage. Model containers receive a snapshot,
not storage credentials, tracking access, or host bind mounts.
"""

import io
import json
import os
import re
import tarfile
import tempfile
from contextlib import contextmanager
from pathlib import PurePosixPath
from urllib.parse import urlsplit

MODEL_PATH = "/app/bundle/model"
MAX_BYTES = 512 * 1024 * 1024
MAX_FILES = 10_000
CARD_NAMES = {"readme.md", "model_card.md", "model-card.md", "model_card.json"}


def _location(uri: str):
    if not isinstance(uri, str) or not uri:
        raise ValueError("A managed model artifact is required.")
    run_id = None
    if uri.startswith("runs:/"):
        match = re.fullmatch(r"runs:/([A-Za-z0-9_-]+)/model", uri)
        if not match:
            raise ValueError("Only a registered run's model directory can be copied.")
        run_id = match[1]
        from packages.tracking.mlflow_client import MLiteMLflowManager

        root = MLiteMLflowManager().client.get_run(run_id).info.artifact_uri.rstrip("/")
        uri = root + "/model"
    parsed = urlsplit(uri)
    bucket = os.getenv("MINIO_MLFLOW_BUCKET", "mlflow-artifacts")
    path = PurePosixPath(parsed.path.lstrip("/"))
    if (
        parsed.scheme != "s3"
        or parsed.netloc != bucket
        or parsed.query
        or parsed.fragment
        or ".." in path.parts
        or not path.parts
    ):
        raise ValueError("Model artifacts must be in this installation's managed S3 bucket.")
    return bucket, str(path).rstrip("/"), run_id


def _add_bytes(archive, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o444
    archive.addfile(info, io.BytesIO(data))


@contextmanager
def artifact_bundle(uri: str, payload: dict | None = None):
    """Yield a bounded tar snapshot for Docker's copy API, without executing it."""
    import boto3
    from botocore.config import Config

    bucket, prefix, run_id = _location(uri)
    client = boto3.client(
        "s3",
        endpoint_url=os.getenv("MLFLOW_S3_ENDPOINT_URL") or os.getenv("MINIO_ENDPOINT"),
        aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID") or os.getenv("MINIO_ROOT_USER"),
        aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY")
        or os.getenv("MINIO_ROOT_PASSWORD"),
        config=Config(connect_timeout=5, read_timeout=30, retries={"max_attempts": 1}),
    )
    total = count = 0
    manifest_found = False
    with tempfile.TemporaryFile() as output:
        with tarfile.open(fileobj=output, mode="w") as archive:
            for name in ("bundle", "bundle/model", "bundle/cards"):
                info = tarfile.TarInfo(name)
                info.type = tarfile.DIRTYPE
                info.mode = 0o555
                archive.addfile(info)
            prefixes = [(prefix + "/", "bundle/model", False)]
            if payload is not None and run_id:
                prefixes.append((prefix.rsplit("/", 1)[0] + "/", "bundle/cards", True))
            for source, destination, cards_only in prefixes:
                for page in client.get_paginator("list_objects_v2").paginate(
                    Bucket=bucket, Prefix=source
                ):
                    for item in page.get("Contents", []):
                        key = item["Key"]
                        if not key.startswith(source):
                            raise ValueError("Storage returned an unexpected artifact path.")
                        relative = key[len(source) :]
                        if not relative or relative.endswith("/"):
                            continue
                        path = PurePosixPath(relative)
                        if path.is_absolute() or ".." in path.parts or "\\" in relative:
                            raise ValueError("Unsafe model artifact path.")
                        if cards_only and (
                            path.name.lower() not in CARD_NAMES or item["Size"] > 1_000_000
                        ):
                            continue
                        count += 1
                        total += item["Size"]
                        if count > MAX_FILES or total > MAX_BYTES:
                            raise ValueError(
                                "Model artifacts exceed the 512 MiB / 10000 file limit."
                            )
                        manifest_found |= not cards_only and relative == "MLmodel"
                        response = client.get_object(Bucket=bucket, Key=key)
                        body = response["Body"]
                        try:
                            if response["ContentLength"] != item["Size"]:
                                raise ValueError("Artifact changed while copying; retry.")
                            info = tarfile.TarInfo(f"{destination}/{relative}")
                            info.size = item["Size"]
                            info.mode = 0o444
                            archive.addfile(info, body)
                        finally:
                            body.close()
            if not manifest_found:
                raise ValueError("The managed model has no MLmodel manifest.")
            if payload is not None:
                job = {"uri": MODEL_PATH, "metrics": payload.get("metrics") or {}}
                _add_bytes(archive, "bundle/job.json", json.dumps(job).encode())
        output.seek(0)
        yield output
