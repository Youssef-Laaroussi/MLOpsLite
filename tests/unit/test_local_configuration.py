"""Fresh installations get private unique secrets; existing installs are preserved."""
import importlib.util
import stat
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "configure_local.py"
spec = importlib.util.spec_from_file_location("configure_local", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


@pytest.fixture
def installation(tmp_path):
    template = Path(__file__).resolve().parents[2] / ".env.example"
    (tmp_path / ".env.example").write_text(template.read_text())
    return tmp_path


def values(directory):
    return dict(line.split("=", 1) for line in (directory / ".env").read_text().splitlines()
                if "=" in line and not line.startswith("#"))


def test_generated_secrets_are_consistent_unique_and_private(installation, tmp_path):
    assert module.configure(installation)
    config = values(installation)
    assert len(config["POSTGRES_PASSWORD"]) == 64
    assert len(config["MINIO_ROOT_PASSWORD"]) == 64
    assert len(config["SECRET_KEY"]) == 64
    assert len({config[key] for key in ["POSTGRES_PASSWORD", "MINIO_ROOT_PASSWORD", "SECRET_KEY"]}) == 3
    assert config["AWS_SECRET_ACCESS_KEY"] == config["MINIO_ROOT_PASSWORD"]
    assert config["POSTGRES_PASSWORD"] in config["DATABASE_URL"]
    assert config["POSTGRES_PASSWORD"] in config["MLFLOW_DATABASE_URL"]
    assert stat.S_IMODE((installation / ".env").stat().st_mode) == 0o600
    other = tmp_path / "another"
    other.mkdir()
    (other / ".env.example").write_text((installation / ".env.example").read_text())
    assert module.configure(other)
    assert values(other)["SECRET_KEY"] != config["SECRET_KEY"]


def test_existing_environment_is_never_rotated(installation):
    target = installation / ".env"
    content = "SECRET_KEY=keep-existing-integration-key\nPOSTGRES_PASSWORD=existing\n"
    target.write_text(content)
    assert module.configure(installation) is False
    assert target.read_text() == content


def test_existing_symlink_is_never_replaced(installation):
    target = installation / "private.env"
    target.write_text("unchanged")
    (installation / ".env").symlink_to(target)
    assert module.configure(installation) is False
    assert target.read_text() == "unchanged"


def test_missing_template_field_does_not_create_partial_environment(installation):
    (installation / ".env.example").write_text("POSTGRES_PASSWORD=\n")
    with pytest.raises(ValueError):
        module.configure(installation)
    assert not (installation / ".env").exists()
