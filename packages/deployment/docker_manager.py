"""Docker container lifecycle and resource metrics manager.

Interacts with the local Docker daemon to orchestrate model serving containers
and collect live resource utilization metrics (CPU, Memory, I/O).
"""

import io
import json
import logging
import tarfile
from typing import Any

from packages.deployment.artifact_bundle import MODEL_PATH, artifact_bundle

logger = logging.getLogger(__name__)

try:
    from docker.errors import APIError, DockerException, NotFound

    import docker

    _DOCKER_AVAILABLE = True
except ImportError:
    docker = None  # type: ignore
    DockerException = Exception  # type: ignore
    NotFound = Exception  # type: ignore
    APIError = Exception  # type: ignore
    _DOCKER_AVAILABLE = False


def serving_environment(model_version, token: str | None = None) -> dict[str, str]:
    """Describe the source artifact; the manager replaces it with a local snapshot."""
    uri = model_version.mlflow_model_uri or model_version.artifact_path
    if not uri:
        raise ValueError("The registered version has no model artifact.")
    env = {"MODEL_ARTIFACT_PATH": uri}
    if token:
        env["MLITE_SERVING_TOKEN"] = token
    return env


class DockerManager:
    """Manages Docker inference containers via the Docker SDK."""

    DEFAULT_IMAGE = "mlite/serving:latest"

    @staticmethod
    def isolation_options() -> dict[str, Any]:
        """No host mounts, inherited credentials, privileges, or unlimited forks."""
        from docker.types import LogConfig, Ulimit

        return {
            "user": "1000:1000",
            "cap_drop": ["ALL"],
            "security_opt": ["no-new-privileges:true"],
            "pids_limit": 128,
            "ulimits": [Ulimit(name="fsize", soft=536870912, hard=536870912)],
            "log_config": LogConfig(type="json-file", config={"max-size": "1m", "max-file": "1"}),
            "environment": {"AWS_EC2_METADATA_DISABLED": "true", "HOME": "/tmp"},
            "use_config_proxy": False,
        }

    def _require_isolated_image(self, image: str) -> None:
        if not self.is_available:
            raise RuntimeError("Docker is required for isolated model execution.")
        labels = self.client.images.get(image).labels
        if (
            labels.get("org.mlite.artifact-snapshot") != "1"
            or labels.get("org.mlite.serving-auth") != "1"
        ):
            raise RuntimeError("Rebuild mlite-serving: isolated artifact snapshots are required.")

    def validate_model(self, payload: dict) -> dict:
        """Execute validation offline, with no API environment or Docker socket."""
        self._require_isolated_image(self.DEFAULT_IMAGE)
        container = None
        try:
            with artifact_bundle(payload.get("uri"), payload) as bundle:
                container = self.client.containers.create(
                    self.DEFAULT_IMAGE,
                    command=[
                        "python",
                        "-m",
                        "packages.registry.validation_worker",
                        "/app/bundle/job.json",
                        "/tmp/report.json",
                    ],
                    network_mode="none",
                    mem_limit="1g",
                    nano_cpus=1_000_000_000,
                    **self.isolation_options(),
                )
                if not container.put_archive("/app", bundle):
                    raise RuntimeError("Could not copy the validation snapshot.")
            container.start()
            if container.wait(timeout=90).get("StatusCode") != 0:
                raise RuntimeError("Isolated validation worker failed.")
            chunks, stat = container.get_archive("/tmp/report.json")
            if stat.get("size", 0) > 65536:
                raise ValueError("Validation report is too large.")
            data = bytearray()
            for chunk in chunks:
                data.extend(chunk)
                if len(data) > 131072:
                    raise ValueError("Validation report archive is too large.")
            with tarfile.open(fileobj=io.BytesIO(data)) as archive:
                member = archive.next()
                if member is None or not member.isfile() or member.size > 65536:
                    raise ValueError("Invalid validation report.")
                report = json.load(archive.extractfile(member))
            from packages.registry.validation import CHECKS

            if not isinstance(report, dict) or set(report.get("checks", {})) != set(CHECKS):
                raise ValueError("Invalid validation checks.")
            if any(type(value) is not bool for value in report["checks"].values()):
                raise ValueError("Invalid validation result.")
            report.update(
                passed=sum(report["checks"].values()),
                total=len(CHECKS),
                ready=all(report["checks"].values()),
            )
            return report
        finally:
            if container is not None:
                container.remove(force=True, v=True)

    def __init__(self, client: Any = None) -> None:
        self._client = client
        self._initialized = False

    @property
    def client(self) -> Any:
        """Lazily initialize the Docker client."""
        if self._client is None and _DOCKER_AVAILABLE:
            try:
                self._client = docker.from_env()  # type: ignore[attr-defined,union-attr]
                self._initialized = True
            except DockerException as e:
                logger.warning("Docker daemon is not reachable: %s", e)
                self._client = None
        return self._client

    @property
    def is_available(self) -> bool:
        """Check whether the Docker engine is installed and responsive."""
        if not _DOCKER_AVAILABLE:
            return False
        try:
            return self.client is not None and self.client.ping()
        except Exception:
            return False

    def run_inference_container(
        self,
        model_name: str,
        model_version: int,
        host_port: int,
        image: str = DEFAULT_IMAGE,
        environment: dict[str, str] | None = None,
        memory_limit: str = "1g",
        cpu_limit: float = 1.0,
    ) -> dict[str, Any]:
        """Launch an inference container bound to host_port."""
        container_name = f"mlite-{model_name}-v{model_version}-{host_port}"
        source = (environment or {}).get("MODEL_ARTIFACT_PATH")
        options = self.isolation_options()
        env = options.pop("environment")
        if (environment or {}).get("MLITE_SERVING_TOKEN"):
            env["MLITE_SERVING_TOKEN"] = environment["MLITE_SERVING_TOKEN"]
        env.update(
            {
                "MODEL_NAME": model_name,
                "MODEL_VERSION": str(model_version),
                "PORT": "8000",
                "MODEL_ARTIFACT_PATH": MODEL_PATH,
            }
        )

        if not self.is_available:
            logger.error(
                "Docker daemon is not available or reachable; cannot run container %s",
                container_name,
            )
            raise RuntimeError(
                f"Docker daemon is not available or reachable. Cannot launch inference container for {model_name} v{model_version}."
            )

        container = None
        try:
            self._require_isolated_image(image)
            # Clean up existing container with same name if any
            try:
                old_c = self.client.containers.get(container_name)
                old_c.stop(timeout=2)
                old_c.remove()
            except Exception:
                pass

            # Model code must not share the database/storage/tracking network.
            network_name = None
            try:
                for net in self.client.networks.list():
                    if net.name == "mlite-serving-network" and net.attrs.get("Internal") is True:
                        network_name = net.name
                        break
            except Exception:
                pass
            if network_name is None:
                raise RuntimeError(
                    "The isolated mlite-serving-network is required. Update Docker Compose first."
                )

            container = self.client.containers.create(
                image=image,
                name=container_name,
                detach=True,
                ports={"8000/tcp": ("127.0.0.1", host_port)},
                environment=env,
                mem_limit=memory_limit,
                nano_cpus=int(cpu_limit * 1e9),
                restart_policy={"Name": "on-failure", "MaximumRetryCount": 3},
                network=network_name,
                **options,
            )
            with artifact_bundle(source) as bundle:
                if not container.put_archive("/app", bundle):
                    raise RuntimeError("Could not copy the model snapshot.")
            container.start()
            return {
                "container_id": container.id,
                "name": container.name,
                "status": "RUNNING",
                "port": host_port,
                "simulated": False,
            }
        except Exception as e:
            if container is not None:
                container.remove(force=True, v=True)
            logger.error("Failed to run container %s: %s", container_name, e)
            raise RuntimeError(f"Docker container launch failed: {e}") from e

    def stop_container(self, container_id: str) -> bool:
        """Stop and remove a running container."""
        if not self.is_available:
            logger.error("Docker daemon unavailable; cannot stop container %s", container_id)
            return False

        try:
            container = self.client.containers.get(container_id)
            container.stop(timeout=5)
            container.remove()
            return True
        except NotFound:
            return True
        except Exception as e:
            logger.warning("Error stopping container %s: %s", container_id, e)
            return False

    def get_container_status(self, container_id: str) -> dict[str, Any]:
        """Inspect container state and exit code."""
        if not self.is_available:
            return {
                "container_id": container_id,
                "status": "STOPPED",
                "exit_code": -1,
                "error": "Docker daemon is not available",
                "simulated": False,
            }

        try:
            container = self.client.containers.get(container_id)
            state = container.attrs.get("State", {})
            return {
                "container_id": container.id,
                "status": "RUNNING"
                if state.get("Running")
                else ("STOPPED" if state.get("ExitCode") == 0 else "FAILED"),
                "exit_code": state.get("ExitCode"),
                "error": state.get("Error"),
                "started_at": state.get("StartedAt"),
                "simulated": False,
            }
        except Exception as e:
            return {
                "container_id": container_id,
                "status": "STOPPED",
                "exit_code": -1,
                "error": str(e),
                "simulated": False,
            }

    def get_container_stats(self, container_id: str) -> dict[str, float]:
        """Collect live CPU % and Memory MB usage from Docker stats."""
        if not self.is_available:
            return {
                "cpu_percent": 0.0,
                "memory_mb": 0.0,
                "memory_limit_mb": 0.0,
                "simulated": False,
            }

        try:
            container = self.client.containers.get(container_id)
            stats = container.stats(stream=False)

            # CPU percentage calculation
            cpu_stats = stats.get("cpu_stats", {})
            precpu_stats = stats.get("precpu_stats", {})

            cpu_delta = cpu_stats.get("cpu_usage", {}).get("total_usage", 0) - precpu_stats.get(
                "cpu_usage", {}
            ).get("total_usage", 0)
            system_delta = cpu_stats.get("system_cpu_usage", 0) - precpu_stats.get(
                "system_cpu_usage", 0
            )
            num_cpus = cpu_stats.get("online_cpus", 1) or 1

            cpu_percent = 0.0
            if system_delta > 0 and cpu_delta > 0:
                cpu_percent = (cpu_delta / system_delta) * num_cpus * 100.0

            # Memory calculation
            mem_stats = stats.get("memory_stats", {})
            usage_bytes = mem_stats.get("usage", 0)
            limit_bytes = mem_stats.get("limit", 1)

            return {
                "cpu_percent": round(cpu_percent, 2),
                "memory_mb": round(usage_bytes / (1024 * 1024), 2),
                "memory_limit_mb": round(limit_bytes / (1024 * 1024), 2),
                "simulated": False,
            }
        except Exception as e:
            logger.warning("Failed to get stats for container %s: %s", container_id, e)
            return {
                "cpu_percent": 0.0,
                "memory_mb": 0.0,
                "memory_limit_mb": 0.0,
                "simulated": False,
            }

    def is_container_healthy(self, container_id: str) -> bool:
        """Check whether a container is in RUNNING state and responsive."""
        status = self.get_container_status(container_id)
        return status.get("status") == "RUNNING"

    def list_managed_containers(self) -> list[dict[str, Any]]:
        """List active inference containers managed by MLOpsLite."""
        if not self.is_available:
            return []
        try:
            containers = self.client.containers.list(filters={"name": "mlite-"})
            return [
                {
                    "container_id": c.id,
                    "name": c.name,
                    "status": c.status.upper(),
                }
                for c in containers
            ]
        except Exception as e:
            logger.warning("Error listing managed containers: %s", e)
            return []
