"""DVC integration wrapper for reproducible data versioning with MinIO S3 backend."""

import logging
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


class DVCManager:
    """Automates DVC repo initialization and remote storage synchronization."""

    DEFAULT_REMOTE_NAME = "minio"
    DEFAULT_BUCKET = os.getenv("MINIO_DATASETS_BUCKET", "mlite-datasets")
    DEFAULT_PREFIX = "dvc-cache"

    def __init__(
        self,
        project_dir: str | Path = ".",
        minio_endpoint: str | None = None,
        access_key: str | None = None,
        secret_key: str | None = None,
        remote_url: str | None = None,
    ) -> None:
        self.project_dir = Path(project_dir).resolve()
        self.remote_url = remote_url or f"s3://{self.DEFAULT_BUCKET}/{self.DEFAULT_PREFIX}"
        self.minio_endpoint = minio_endpoint or os.getenv("MINIO_ENDPOINT", "http://localhost:9000")
        self.access_key = access_key or os.getenv("AWS_ACCESS_KEY_ID", "mlite_minio_admin")
        self.secret_key = secret_key or os.getenv("AWS_SECRET_ACCESS_KEY", "PRIVATE_STORAGE_PASSWORD")

    @property
    def is_dvc_installed(self) -> bool:
        """Check if dvc CLI executable is available in PATH."""
        return shutil.which("dvc") is not None

    def _run_cmd(self, args: list[str], check: bool = True) -> subprocess.CompletedProcess:
        """Execute a DVC subprocess command inside the project directory."""
        if not self.is_dvc_installed:
            raise RuntimeError(
                "DVC is not installed or not in PATH. Install with: pip install dvc dvc-s3"
            )

        cmd = ["dvc"] + args
        logger.debug("Executing DVC operation: %s", args[0])
        environment = {**os.environ, "AWS_ACCESS_KEY_ID": self.access_key,
                       "AWS_SECRET_ACCESS_KEY": self.secret_key, "DVC_NO_ANALYTICS": "true"}
        return subprocess.run(
            cmd,
            cwd=str(self.project_dir),
            capture_output=True,
            text=True,
            check=check,
            env=environment,
            timeout=120,
        )

    def init_project(self, no_scm: bool = False) -> dict[str, Any]:
        """Initialize DVC in the current project and configure MinIO remote."""
        if not self.is_dvc_installed:
            return {
                "success": False,
                "error": "DVC is not installed. Run 'pip install dvc dvc-s3' first.",
            }

        try:
            if not (self.project_dir / ".dvc").exists():
                self._run_cmd(["init", *(["--no-scm"] if no_scm else [])])
            s3_url = self.remote_url
            self._run_cmd(["remote", "add", "-d", "-f", self.DEFAULT_REMOTE_NAME, s3_url])
            self._run_cmd(["remote", "modify", self.DEFAULT_REMOTE_NAME, "endpointurl", str(self.minio_endpoint)])
            # Credentials are provided through the subprocess environment, never Git config.
            return {
                "success": True,
                "remote_name": self.DEFAULT_REMOTE_NAME,
                "remote_url": s3_url,
                "endpoint": self.minio_endpoint,
            }
        except Exception as exc:
            return {"success": False, "error": str(exc)}

    def add(self, target: str | Path) -> dict[str, Any]:
        """Track a data file or directory with DVC (`dvc add <target>`)."""
        if not self.is_dvc_installed:
            return {"success": False, "error": "DVC not installed"}

        target_path = Path(target)
        target_path = (self.project_dir / target_path).resolve() if not target_path.is_absolute() else target_path.resolve()
        try:
            relative = target_path.relative_to(self.project_dir)
        except ValueError:
            return {"success": False, "error": "Target must be inside the DVC project."}
        if not target_path.exists():
            return {"success": False, "error": f"Target does not exist: {target}"}
        proc = self._run_cmd(["add", "--", str(relative)], check=False)
        dvc_file = Path(f"{target_path}.dvc")
        return {
            "success": proc.returncode == 0,
            "dvc_file": str(dvc_file) if dvc_file.exists() else None,
            "stdout": proc.stdout.strip(),
            "stderr": proc.stderr.strip(),
        }

    def push(self, targets: list[str] | None = None) -> dict[str, Any]:
        """Upload tracked data artifacts to MinIO remote storage (`dvc push`)."""
        if not self.is_dvc_installed:
            return {"success": False, "error": "DVC not installed"}

        args = ["push"]
        if targets:
            args.extend(targets)
        proc = self._run_cmd(args, check=False)
        return {
            "success": proc.returncode == 0,
            "stdout": proc.stdout.strip(),
            "stderr": proc.stderr.strip(),
        }

    def pull(self, targets: list[str] | None = None) -> dict[str, Any]:
        """Download tracked data artifacts from MinIO remote storage (`dvc pull`)."""
        if not self.is_dvc_installed:
            return {"success": False, "error": "DVC not installed"}

        args = ["pull"]
        if targets:
            args.extend(targets)
        proc = self._run_cmd(args, check=False)
        return {
            "success": proc.returncode == 0,
            "stdout": proc.stdout.strip(),
            "stderr": proc.stderr.strip(),
        }

    def checkout(self) -> dict[str, Any]:
        """Update data files in the working directory to match .dvc pointer files (`dvc checkout`)."""
        if not self.is_dvc_installed:
            return {"success": False, "error": "DVC not installed"}

        proc = self._run_cmd(["checkout"], check=False)
        return {
            "success": proc.returncode == 0,
            "stdout": proc.stdout.strip(),
            "stderr": proc.stderr.strip(),
        }
