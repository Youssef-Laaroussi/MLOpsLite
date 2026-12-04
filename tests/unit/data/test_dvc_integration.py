"""Unit tests for DVCManager integration and MinIO remote configuration (Issue #16)."""

import subprocess
from unittest.mock import MagicMock, patch

from packages.data.dvc_manager import DVCManager


class TestDVCManager:
    """Test DVC project initialization, remote configuration, and commands."""

    def test_failed_init_is_not_reported_as_success(self, tmp_path):
        with patch("shutil.which", return_value="/usr/bin/dvc"), patch("subprocess.run", side_effect=subprocess.CalledProcessError(1, ["dvc", "init"])):
            result = DVCManager(tmp_path).init_project()
        assert result["success"] is False

    def test_credentials_are_passed_in_environment_not_git_config(self, tmp_path):
        with patch("shutil.which", return_value="/usr/bin/dvc"), patch("subprocess.run") as run:
            run.return_value = MagicMock(returncode=0, stdout="", stderr="")
            assert DVCManager(tmp_path, access_key="private-key", secret_key="private-secret").init_project()["success"]
            for call in run.call_args_list:
                assert "private-key" not in call.args[0]
                assert "private-secret" not in call.args[0]
                assert call.kwargs["env"]["AWS_SECRET_ACCESS_KEY"] == "private-secret"

    def test_relative_target_is_resolved_inside_the_selected_project(self, tmp_path):
        (tmp_path / "data.csv").write_text("a\n1\n")
        with patch("shutil.which", return_value="/usr/bin/dvc"), patch("subprocess.run") as run:
            run.return_value = MagicMock(returncode=0, stdout="", stderr="")
            assert DVCManager(tmp_path).add("data.csv")["success"]
            assert run.call_args.args[0] == ["dvc", "add", "--", "data.csv"]

    def test_dvc_not_installed_handling(self):
        with patch("shutil.which", return_value=None):
            dvc = DVCManager()
            assert dvc.is_dvc_installed is False

            res = dvc.init_project()
            assert res["success"] is False
            assert "DVC is not installed" in res["error"]

    def test_dvc_init_project_success(self, tmp_path):
        with patch("shutil.which", return_value="/usr/local/bin/dvc"):
            with patch("subprocess.run") as mock_run:
                mock_run.return_value = MagicMock(returncode=0, stdout="", stderr="")

                dvc = DVCManager(
                    project_dir=tmp_path,
                    minio_endpoint="http://localhost:9000",
                    access_key="admin",
                    secret_key="password",
                )
                assert dvc.is_dvc_installed is True

                res = dvc.init_project()
                assert res["success"] is True
                assert res["remote_name"] == "minio"
                assert "s3://mlite-datasets/dvc-cache" in res["remote_url"]
                assert res["endpoint"] == "http://localhost:9000"

    def test_dvc_add_file_not_found(self, tmp_path):
        with patch("shutil.which", return_value="/usr/local/bin/dvc"):
            dvc = DVCManager(project_dir=tmp_path)
            res = dvc.add(tmp_path / "non_existent.csv")
            assert res["success"] is False
            assert "Target does not exist" in res["error"]

    def test_dvc_push_and_pull(self, tmp_path):
        with patch("shutil.which", return_value="/usr/local/bin/dvc"):
            with patch("subprocess.run") as mock_run:
                mock_run.return_value = MagicMock(returncode=0, stdout="Pushing...", stderr="")
                dvc = DVCManager(project_dir=tmp_path)

                push_res = dvc.push()
                assert push_res["success"] is True

                mock_run.return_value = MagicMock(returncode=0, stdout="Pulling...", stderr="")
                pull_res = dvc.pull()
                assert pull_res["success"] is True
