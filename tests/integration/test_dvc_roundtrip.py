"""Opt-in real Git/DVC/MinIO proof; failures are never converted to skips."""

import hashlib
import os
import sys
from pathlib import Path
from uuid import uuid4

import pytest

from packages.core.storage.client import get_storage_client
from packages.data.dvc_snapshots import create_snapshot, verify_snapshot


@pytest.mark.skipif(os.getenv("MLITE_RUN_DVC_INTEGRATION") != "1", reason="Set MLITE_RUN_DVC_INTEGRATION=1 with a real MinIO installation")
def test_real_git_dvc_push_and_independent_pull(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(Path(sys.executable).parent) + os.pathsep + os.environ.get("PATH", ""))
    storage = get_storage_client()
    prefix = f"integration/dvc/{uuid4().hex}"
    source = tmp_path / "data.csv"
    source.write_text("number,category\n1,blue\n2,green\n3,blue\n")
    checksum = hashlib.sha256(source.read_bytes()).hexdigest()
    try:
        storage.upload_file(source, prefix + "/data.csv")
        metadata, bundle = create_snapshot(storage, prefix + "/data.csv", checksum, prefix, 1)
        assert metadata["git_commit"] and metadata["dvc_hash"]
        assert "secret_access_key" not in metadata["pointer"]
        restored = verify_snapshot(storage, bundle, metadata)
        assert restored["restored_sha256"] == checksum
        assert restored["restore_verified_at"]
    finally:
        # Only this test's fresh, unpredictable prefix is disposable.
        for page in storage._s3.get_paginator("list_objects_v2").paginate(Bucket=storage.default_bucket, Prefix=prefix + "/"):
            objects = [{"Key": item["Key"]} for item in page.get("Contents", [])]
            if objects:
                storage._s3.delete_objects(Bucket=storage.default_bucket, Delete={"Objects": objects})
