"""Real Git commits, DVC S3 push and independent checksum-verified pull."""

import hashlib
import os
import shutil
import subprocess
import tempfile
from datetime import UTC, datetime
from importlib.metadata import version as package_version
from pathlib import Path
from uuid import uuid4

import yaml

from packages.data.dvc_manager import DVCManager


def tools():
    return {"dvc_installed": shutil.which("dvc") is not None, "git_installed": shutil.which("git") is not None}


def git(directory, *args):
    result = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=directory,
                            env={**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
                                 "GIT_TERMINAL_PROMPT": "0"},
                            capture_output=True, text=True, check=True, timeout=120)
    return result.stdout.strip()


def require(result):
    if not result.get("success"):
        raise RuntimeError("DVC operation failed. Check storage connectivity and server logs.")


def _location(location, storage):
    if location.startswith("s3://"):
        bucket, _, key = location[5:].partition("/")
        return bucket, key
    return storage.default_bucket, location


def create_snapshot(storage, location, expected_sha256, prefix, version_num):
    if not all(tools().values()):
        raise RuntimeError("Git and DVC with S3 support must be installed in the API image.")
    bucket, key = _location(location, storage)
    remote = f"s3://{bucket}/{prefix}/dvc-cache"
    with tempfile.TemporaryDirectory(prefix="mlite-dvc-") as directory:
        root = Path(directory)
        suffix = Path(key).suffix or ".bin"
        filename = "data" + suffix
        source = storage.download_file(key, root / filename, bucket_name=bucket)
        with source.open("rb") as stream:
            source_sha256 = hashlib.file_digest(stream, "sha256").hexdigest()
        if source_sha256 != expected_sha256:
            raise ValueError("Stored dataset bytes do not match the registered SHA-256 checksum.")
        git(root, "init", "--quiet")
        git(root, "config", "user.name", "MLOpsLite dataset snapshots")
        git(root, "config", "user.email", "snapshots@mlite.local")
        dvc = DVCManager(root, remote_url=remote)
        require(dvc.init_project())
        require(dvc.add(filename))
        require(dvc.push([filename + ".dvc"]))
        pointer = (root / (filename + ".dvc")).read_text()
        output = yaml.safe_load(pointer)["outs"][0]
        algorithm = output.get("hash", "md5")
        checksum = output[algorithm]
        git(root, "add", ".dvc/config", ".dvc/.gitignore", ".dvcignore", ".gitignore", filename + ".dvc")
        git(root, "commit", "--quiet", "-m", f"Track dataset version {version_num}")
        commit = git(root, "rev-parse", "HEAD")
        bundle = root / "snapshot.bundle"
        git(root, "bundle", "create", str(bundle), "--all")
        bundle_key = f"{prefix}/dvc-snapshots/{uuid4().hex}.bundle"
        storage.upload_file(bundle, bundle_key, bucket_name=bucket, overwrite=False)
        metadata = {"engine": "dvc", "dvc_version": package_version("dvc"), "git_commit": commit,
                    "dvc_hash": checksum, "hash_algorithm": algorithm, "pointer": pointer,
                    "filename": filename, "sha256": expected_sha256, "remote_url": remote,
                    "pushed_at": datetime.now(UTC).isoformat(), "restore_verified_at": None}
        return metadata, f"s3://{bucket}/{bundle_key}"


def verify_snapshot(storage, bundle_location, metadata):
    """Clone only Git metadata into a fresh directory, then force a real remote pull."""
    if not all(tools().values()):
        raise RuntimeError("Git and DVC with S3 support must be installed in the API image.")
    bucket, key = _location(bundle_location, storage)
    with tempfile.TemporaryDirectory(prefix="mlite-dvc-restore-") as directory:
        root = Path(directory)
        bundle = storage.download_file(key, root / "snapshot.bundle", bucket_name=bucket)
        git(root, "clone", "--quiet", str(bundle), str(root / "restored"))
        restored = root / "restored"
        if git(restored, "rev-parse", "HEAD") != metadata["git_commit"]:
            raise ValueError("Git snapshot commit does not match its recorded commit.")
        # New clone has no dataset and no DVC cache. Success must come from S3.
        dvc = DVCManager(restored, remote_url=metadata["remote_url"])
        dvc._run_cmd(["remote", "modify", "--local", dvc.DEFAULT_REMOTE_NAME, "endpointurl", dvc.minio_endpoint])
        require(dvc.pull([metadata["filename"] + ".dvc"]))
        with (restored / metadata["filename"]).open("rb") as stream:
            checksum = hashlib.file_digest(stream, "sha256").hexdigest()
        if checksum != metadata["sha256"]:
            raise ValueError("DVC-restored bytes do not match the dataset SHA-256 checksum.")
        return {**metadata, "restore_verified_at": datetime.now(UTC).isoformat(), "restored_sha256": checksum}
